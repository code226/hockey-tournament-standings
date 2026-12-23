# Proposal

## Why

The current tournament store (`src/lib/store/tournament-store.ts`) persists snapshots to local `data/schedule-*.json` files with an ephemeral `/tmp` fallback and an in-process `Map` cache and sync cooldown. When deployed to Vercel, the deployment filesystem is read-only and `/tmp` plus in-memory state are isolated per function instance and lost across cold starts—causing inconsistent standings between spectators, lost manual overrides, and duplicate concurrent upstream Spordle API calls. Adding an **Upstash Redis** storage backend (provisioned through the Vercel Marketplace) with distributed single-flight sync locking, background refresh, and CDN caching makes tournament persistence durable, fast, and multi-instance safe on Vercel while keeping zero-config local filesystem persistence for local development.

## What Changes

- **BREAKING**: Convert `src/lib/store/tournament-store.ts` from synchronous filesystem reads/writes to an async `TournamentStore` abstraction supporting two interchangeable backends:
  - **Upstash Redis (`@upstash/redis`)** when `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are configured (provisioned via `vercel install upstash`), storing tournament snapshots (`snapshot:<scheduleId>`), Tournament Director overrides (`overrides:<scheduleId>`), distributed sync locks (`sync:lock:<scheduleId>`), and scheduled execution deduplication keys (`schedule:exec:<executionId>`).
  - **Local filesystem (`data/schedule-<scheduleId>.json`)** with in-memory locking for local development and tests when Redis env vars are absent, and as a bundled cold-start seed fallback if Redis does not yet contain a snapshot for a configured tournament.
- Add **single-flight background refresh** on `GET /api/tournaments/[scheduleId]` using Next.js 15 `after()` (`next/server`) gated by an atomic Redis `SET NX EX` lock so stale snapshots (older than the tournament's `pollingIntervalSeconds`, default **5 minutes = `300s`**) return immediately from cache while exactly one serverless instance refreshes upstream Spordle data in the background.
- Add a **private Vercel Schedules background sync function** (`@vercel/schedules`, `handleSchedule`, declared under `schedules` in `vercel.json` with `experimentalTriggers: [{ "type": "schedule/v1beta" }]`) to periodically refresh all enabled configured tournaments idempotently without exposing a public cron endpoint or static `CRON_SECRET`.
- Add **Vercel Edge CDN caching headers** (`Cache-Control: public, s-maxage=60, stale-while-revalidate=240`) alongside ETag support on `GET /api/tournaments/[scheduleId]` to absorb concurrent arena spectator traffic.
- Update `src/app/page.tsx`, `src/app/api/tournaments/route.ts`, `src/app/api/tournaments/[scheduleId]/route.ts`, and `src/app/api/tournaments/[scheduleId]/sync/route.ts` to await the async store APIs, and document Upstash provisioning and env vars in `.env.example`.

## Capabilities

### New Capabilities
- `vercel-upstash-tournament-store`: Serverless-safe async tournament snapshot persistence, Tournament Director override retention, distributed single-flight sync locking, private Vercel Schedules periodic refresh, Next.js `after()` stale-while-revalidate refresh, and CDN cache headers backed by Upstash Redis on Vercel with seamless local filesystem fallback.

### Modified Capabilities
<!-- No archived specs in openspec/specs/ yet -->

## Impact

- **Dependencies**: Add `@upstash/redis` and `@vercel/schedules` to `package.json`.
- **Store & Adapters**: Refactor `src/lib/store/tournament-store.ts` to async; add `src/lib/store/redis-client.ts` (lazy-initialized `@upstash/redis` client, safe at build time) and `src/lib/store/storage-adapter.ts` (Upstash Redis + Local FS implementations + unit tests).
- **App & API Routes**: Update `src/app/page.tsx`, `src/app/api/tournaments/route.ts`, `src/app/api/tournaments/[scheduleId]/route.ts`, and `src/app/api/tournaments/[scheduleId]/sync/route.ts`; add private scheduled sync handler (`src/app/api/schedules/sync-tournaments/route.ts` or `api/schedules/sync-tournaments.ts`) and `vercel.json` schedule configuration.
- **Configuration**: Update `.env.example` with `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (and document `vercel install upstash` + `vercel env pull`).
