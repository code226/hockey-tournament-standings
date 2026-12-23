# Design

## Context

See `proposal.md` for motivation. This change builds directly on the server-side Spordle API scraper (`openspec/changes/spordle-api-scraper/`) and replaces the synchronous local-file / `/tmp` / in-memory store in `src/lib/store/tournament-store.ts` with an async, serverless-safe persistence and sync architecture designed for **Vercel (Fluid Compute Node.js runtime)** backed by **Upstash Redis** via the Vercel Marketplace.

## Goals / Non-Goals

**Goals:**
- Provide durable, multi-instance tournament snapshot persistence across Vercel deployments and cold starts using **Upstash Redis** (`@upstash/redis`).
- Guarantee single-flight upstream Spordle refreshes across concurrent serverless instances via atomic Redis locks (`SET NX EX`).
- Keep tournament standings fresh every **5 minutes (`300s`)** during active rink viewing on **both** Vercel Hobby and Pro plans using Next.js 15 `after()` background refresh combined with a private **Vercel Schedules** periodic sync function.
- Preserve zero-config local development and deterministic unit tests via a transparent local filesystem adapter when Upstash env vars are not configured.
- Absorb concurrent arena spectator reads at Vercel's CDN using `s-maxage` + `stale-while-revalidate` cache headers.

**Non-Goals:**
- Adopting `@vercel/kv` (sunset) or relational SQL migrations (Neon/Supabase Postgres can be layered later if a multi-tenant admin portal is added).
- Using the deprecated Next.js Edge runtime (`export const runtime = 'edge'`) — all routes remain on the default Node.js runtime on Fluid Compute.
- Using legacy `vercel.json` `crons` or public `CRON_SECRET`-protected cron paths when private **Vercel Schedules** functions handle authentication natively.

## Decisions

### 1. Storage Abstraction & Lazy Upstash Redis Client
- **Decision**: Introduce `src/lib/store/redis-client.ts` with a lazy singleton `getRedisClient(): Redis | null` that calls `Redis.fromEnv()` **only at request/runtime** when both `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are present (never at module top-level, avoiding `next build` failures before Marketplace provisioning, and without JavaScript `Proxy` wrappers).
- **Storage Adapter (`src/lib/store/storage-adapter.ts`)**: Define an async `TournamentStorageAdapter` interface implemented by `UpstashRedisStorageAdapter` and `LocalFsStorageAdapter`:
  - `getSnapshot(scheduleId): Promise<TournamentSnapshot | null>`
  - `setSnapshot(snapshot): Promise<void>`
  - `getOverrides(scheduleId): Promise<TournamentOverrides | null>`
  - `setOverrides(scheduleId, overrides): Promise<void>`
  - `acquireSyncLock(scheduleId, ttlSeconds): Promise<boolean>`
  - `releaseSyncLock(scheduleId): Promise<void>`
  - `markScheduleExecution(executionId, ttlSeconds): Promise<boolean>` (returns `true` if newly claimed, `false` if duplicate delivery)
- **Redis Key Schema** (namespaced with `hts:`):
  - `hts:snapshot:<scheduleId>` — serialized `TournamentSnapshot` JSON (no TTL so historical/completed tournament results persist indefinitely until updated).
  - `hts:overrides:<scheduleId>` — serialized `TournamentOverrides` JSON (e.g., `coinTossOverrides`) merged onto snapshots on read and preserved across every Spordle API sync.
  - `hts:sync:lock:<scheduleId>` — `SET <key> <token> NX EX <ttlSeconds>` (default `300s` / 5 minutes for background refresh, `15s` cooldown for manual `POST .../sync`).
  - `hts:schedule:exec:<executionId>` — `SET <key> 1 NX EX 3600` for Vercel Schedules idempotency.
- **Read Fallback Order**:
  1. Active storage adapter (`UpstashRedisStorageAdapter` on Vercel, `LocalFsStorageAdapter` locally).
  2. Bundled `data/schedule-<scheduleId>.json` (read-only cold-start seed when Redis has not been populated yet for a configured tournament).
- **Rationale**: Keeps local dev and `vitest` zero-setup while giving Vercel deployments durable, sub-10ms shared storage with zero cold-start data loss.
- **Alternatives Considered**:
  - *Vercel Blob*: Great for binary files/media, but lacks atomic `SET NX` locks for distributed sync coordination.
  - *Neon/Supabase Postgres*: Stronger for relational admin workflows, but adds schema migrations and connection management overhead that isn't needed for self-contained ~50 KB tournament snapshots right now.

### 2. Dual Refresh Strategy: Next.js `after()` + Private Vercel Schedules
- **Decision**: Combine two complementary mechanisms so live games refresh every **5 minutes (`300s`)** even on Vercel Hobby while also guaranteeing periodic refresh when no spectators are actively polling:
  1. **On-Demand Stale-While-Revalidate via Next.js 15 `after()` (`GET /api/tournaments/[scheduleId]`)**:
     - Load the cached snapshot from Upstash Redis and compute standings/bracket immediately.
     - Check snapshot freshness (`Date.now() - Date.parse(snapshot.scrapedAt) > (snapshot.pollingIntervalSeconds || 300) * 1000`, defaulting to `300s` / 5 minutes).
     - If stale (and the schedule is an enabled Spordle tournament), call `after(async () => ...)` (`import { after } from "next/server"`). Inside `after()`, attempt `acquireSyncLock(scheduleId, pollingIntervalSeconds)`. Only the single instance that acquires the lock calls `scrapeSpordleSchedule()` and writes the fresh snapshot to Redis; concurrent requests skip upstream calls and still receive the cached response in milliseconds.
  2. **Private Vercel Schedules Function (`vercel.json` + `@vercel/schedules`)**:
     - Create a private scheduled handler (e.g., `src/app/api/schedules/sync-tournaments/route.ts`) wrapped in `handleSchedule(async (metadata) => ...)` from `@vercel/schedules`.
     - Declare it in `vercel.json` under `functions` with `"experimentalTriggers": [{ "type": "schedule/v1beta" }]` and under `schedules` targeting the private `function` build output path (no public URL, no `CRON_SECRET`, no `crons` key).
     - Default schedule: `"*/15 * * * *"` with `"timezone": "America/Vancouver"` and `"jitter": 15` (fully compatible with **both** Vercel Hobby and Pro; Pro projects can tighten directly to `"*/5 * * * *"` with `"jitter": 1` to match the 5-minute cadence even with zero active visitors).
     - Handler checks `markScheduleExecution(metadata.executionId, 3600)` first to guarantee idempotency across retries/re-deliveries, then syncs all enabled tournaments in `getSupportedTournaments()` guarded by `acquireSyncLock`.
- **Rationale**: Vercel Schedules' `function` target eliminates public cron attack surface and secret rotation; combining it with `after()` + Redis `SET NX EX 300` gives 5-minute (`300s`) freshness on Hobby without paying for Pro-only sub-15-minute schedules.
- **Alternatives Considered**:
  - *Legacy `crons` with `CRON_SECRET`*: Deprecated in favor of Vercel Schedules and exposes a public HTTP endpoint.
  - *Synchronous refresh inside `GET`*: Adds 1–2s tail latency to spectator requests when cache expires.

### 3. Manual Sync Endpoint & Error Resilience
- **Decision**: `POST /api/tournaments/[scheduleId]/sync` acquires `acquireSyncLock(scheduleId, 15)` (unless `?force=true` is explicitly passed for manual refresh, in which case a short `5s` in-flight mutex still prevents overlapping writes). On upstream Spordle error, the store updates `syncMeta.stale = true` and `syncMeta.lastError` on the existing Redis snapshot (preserving the last valid games/teams/overrides) and returns HTTP `200` with stale metadata rather than wiping cached data.
- **Rationale**: Ensures concrete-rink spectators never see a blank screen if Spordle temporarily returns `429` or `5xx`.

### 4. Vercel Edge CDN Caching
- **Decision**: Set `Cache-Control: public, s-maxage=60, stale-while-revalidate=240` (alongside `ETag` / `304 Not Modified`) on `GET /api/tournaments/[scheduleId]` and `GET /api/tournaments`, while keeping `POST /api/tournaments/[scheduleId]/sync` as `Cache-Control: no-store`.
- **Rationale**: Absorbs sudden rink-wide bursts (e.g., intermission checks) at Vercel's Edge PoPs while staying well aligned with the 5-minute (`300s`) background refresh window.

### 5. Provisioning via Vercel Marketplace
- **Decision**: Provision Upstash Redis via Vercel Marketplace CLI (`vercel install upstash`) rather than manual external account setup, so Vercel automatically binds `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` across Production/Preview/Development environments and pulls them into `.env.local` via `vercel env pull`.
- **Rationale**: Unified billing, automated secret sync, and zero manual token copy-pasting.

## Risks / Trade-offs

- **Upstash Redis Unavailable or Misconfigured in Production** → *Mitigation*: If Redis throws a transient network error on read, fall back cleanly to bundled `data/schedule-<id>.json` (marking `syncMeta.stale = true` with `lastError`) so the tournament UI remains usable instead of returning `500`.
- **Hobby Plan 15-Minute Minimum Schedule Cadence** → *Mitigation*: Keep `vercel.json` schedule Hobby-safe (`*/15 * * * *`, `jitter: 15`) and rely on Next.js 15 `after()` + `300s` Redis `SET NX` lock during active spectator traffic for 5-minute updates; document the 1-line Pro upgrade (`*/5 * * * *`, `jitter: 1`) in `vercel.json` / README.
- **Build-Time Env Evaluation During `next build`** → *Mitigation*: Lazy-initialize `Redis.fromEnv()` inside `getRedisClient()` only when both env vars are non-empty, and keep `export const dynamic = "force-dynamic"` on dynamic tournament routes/pages.
- **Overlapping Scheduled + On-Demand Syncs** → *Mitigation*: Both paths acquire the same `hts:sync:lock:<scheduleId>` Redis key before invoking `scrapeSpordleSchedule()`, preventing duplicate Spordle API calls and race writes.

## Migration Plan

1. Add `@upstash/redis` and `@vercel/schedules` to `package.json`, and document `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` in `.env.example`.
2. Implement `src/lib/store/redis-client.ts` and `src/lib/store/storage-adapter.ts` (Upstash Redis + Local FS adapters) with mocked Redis + FS unit tests.
3. Refactor `src/lib/store/tournament-store.ts` to async (`loadTournamentSnapshot`, `saveTournamentSnapshot`, `listAvailableTournaments`, `syncTournamentFromPcaha`, `saveTournamentOverrides`) preserving overrides across syncs and merging bundled `data/` cold-start seeds.
4. Update `src/app/page.tsx`, `src/app/api/tournaments/route.ts`, `src/app/api/tournaments/[scheduleId]/route.ts` (adding `after()` 5-minute / `300s` stale-while-revalidate refresh and `s-maxage=60, stale-while-revalidate=240`), and `src/app/api/tournaments/[scheduleId]/sync/route.ts`.
5. Add private scheduled sync handler wrapped in `handleSchedule()` and configure `vercel.json` (`functions` + `schedules`).
6. Provision Upstash Redis on the linked Vercel project (`vercel install upstash`), pull env vars (`vercel env pull .env.local --yes`), and verify `npm test && npm run build`.
