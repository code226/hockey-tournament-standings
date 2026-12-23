# Tasks

## 1. Dependencies, Env Docs, and Lazy Upstash Redis Client

- [x] 1.1 Install `@upstash/redis` and `@vercel/schedules` in `package.json`, and document `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, and `vercel install upstash` provisioning instructions in `.env.example`; verify `npm install` and `npx tsc --noEmit` succeed.
- [x] 1.2 Create `src/lib/store/redis-client.ts` exporting a build-safe lazy `getRedisClient()` helper (returning `Redis.fromEnv()` only when both `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are set, with no Proxy wrapper and no top-level initialization); verify `npx tsc --noEmit` passes.

## 2. Async Storage Adapters and Tournament Store Refactor

- [x] 2.1 Implement `src/lib/store/storage-adapter.ts` defining `TournamentStorageAdapter` with `UpstashRedisStorageAdapter` (`hts:snapshot:<id>`, `hts:overrides:<id>`, atomic `SET NX EX` `hts:sync:lock:<id>`, and `hts:schedule:exec:<executionId>`) and `LocalFsStorageAdapter` (`data/schedule-<id>.json` + in-memory lock/execution tracking); verify `npx tsc --noEmit` passes.
- [x] 2.2 Refactor `src/lib/store/tournament-store.ts` to async (`loadTournamentSnapshot`, `saveTournamentSnapshot`, `saveTournamentOverrides`, `listAvailableTournaments`, `syncTournamentFromPcaha`, `triggerBackgroundSyncIfStale`) with bundled `data/schedule-<id>.json` cold-start fallback, Redis error degradation (`stale: true`, `lastError`), override preservation across syncs, and distributed single-flight locking; add unit tests in `src/lib/store/tournament-store.test.ts` covering Redis read/write, cold-start seed fallback, transient Redis failure degradation, override preservation, and concurrent single-flight lock contention, and verify `npm test` passes.

## 3. App Routes, Next.js `after()` Refresh, and CDN Caching

- [x] 3.1 Update `src/app/page.tsx`, `src/app/api/tournaments/route.ts`, `src/app/api/tournaments/[scheduleId]/route.ts`, and `src/app/api/tournaments/[scheduleId]/sync/route.ts` to await the async store APIs, default `pollingIntervalSeconds` to `300` (5 minutes), trigger single-flight background refresh via `after()` from `next/server` when a cached snapshot is older than `300s`, and set `Cache-Control: public, s-maxage=60, stale-while-revalidate=240` (with ETag `304`) on read routes and `Cache-Control: no-store` on `POST .../sync`; verify `npx tsc --noEmit` and `npm test` pass.

## 4. Private Vercel Schedules Periodic Sync

- [x] 4.1 Create the private scheduled sync handler wrapped in `handleSchedule()` from `@vercel/schedules` (deduplicating via `markScheduleExecution(metadata.executionId, 3600)` and syncing all enabled tournaments guarded by `acquireSyncLock`) and configure `vercel.json` with `functions` (`experimentalTriggers: [{ "type": "schedule/v1beta" }]`) and `schedules` (`*/15 * * * *`, `timezone: "America/Vancouver"`, `jitter: 15`, no legacy `crons`); add a unit test verifying idempotent duplicate-`executionId` skipping and multi-tournament refresh, and verify `npm test` passes.

## 5. Build & Vercel Provisioning Verification

- [x] 5.1 Run `npm test && npm run build` without Redis env vars set to confirm zero build-time failures and full local-FS fallback compatibility, then verify Vercel Marketplace provisioning (`vercel install upstash`, `vercel env pull .env.local --yes`, and `vercel storage status`) and confirm `vercel build` outputs the expected private schedule function path matching `vercel.json`.
