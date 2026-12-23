# Vercel Upstash Tournament Store

## Purpose

Persists hockey tournament snapshots and director overrides in Upstash Redis on Vercel with distributed single-flight sync locking, background stale-while-revalidate refresh, private Vercel Schedules polling, CDN caching, and seamless local filesystem fallback for local development.

## Requirements

### Requirement: Dual-Mode Async Tournament Persistence
The system SHALL persist and load tournament snapshots through an async storage layer that uses Upstash Redis whenever `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN` or Vercel Marketplace's `KV_REST_API_URL`/`KV_REST_API_TOKEN` are configured, falls back to local `data/schedule-<scheduleId>.json` files when those credentials are absent, and never crashes at build time when Redis credentials are unset.

#### Scenario: Read and write snapshots via Upstash Redis in production
- **WHEN** Upstash Redis REST credentials (`UPSTASH_REDIS_REST_*` or `KV_REST_API_*`) are present in the server environment and a tournament sync completes
- **THEN** the store writes the full `TournamentSnapshot` to Redis under `hts:snapshot:<scheduleId>` and serves subsequent reads across all serverless instances from Redis.

#### Scenario: Seed cold-start Redis reads from bundled snapshot data
- **WHEN** Redis is configured and `hts:snapshot:<scheduleId>` does not yet exist, while a bundled `data/schedule-<scheduleId>.json` file exists
- **THEN** the store returns the bundled snapshot without error so spectators receive immediate tournament data before the first background sync finishes.

#### Scenario: Fall back cleanly to local filesystem during local development
- **WHEN** neither `UPSTASH_REDIS_REST_*` nor `KV_REST_API_*` credentials are set
- **THEN** the store reads and writes `data/schedule-<scheduleId>.json` on disk without requiring a live Redis connection or failing `next build`.

#### Scenario: Degrade gracefully on transient Redis failure
- **WHEN** Upstash Redis throws a network or timeout error while loading a tournament snapshot
- **THEN** the store falls back to bundled `data/schedule-<scheduleId>.json` if present, marks `syncMeta.stale` as `true` with `syncMeta.lastError` populated, and avoids returning HTTP `500`.

### Requirement: Non-Destructive Tournament Director Override Persistence
The system SHALL store Tournament Director overrides (such as coin-toss tie-breaker ordering) separately from raw upstream snapshots and SHALL re-apply active overrides across every subsequent Spordle API sync.

#### Scenario: Preserve coin-toss override after a fresh Spordle sync
- **WHEN** a Tournament Director override is stored for a tournament under `hts:overrides:<scheduleId>` and a subsequent background or manual Spordle sync writes an updated snapshot
- **THEN** the loaded tournament snapshot retains the stored `coinTossOverrides` alongside the newly scraped games and standings.

### Requirement: Distributed Single-Flight Sync Locking and Background Refresh
The system SHALL coordinate tournament syncs across serverless instances using an atomic distributed lock (`SET NX EX`) and SHALL trigger non-blocking background refreshes via Next.js `after()` when a cached snapshot exceeds its polling interval (default `300` seconds / 5 minutes).

#### Scenario: Prevent duplicate concurrent Spordle syncs across instances
- **WHEN** multiple serverless requests simultaneously detect a stale snapshot for the same `scheduleId`
- **THEN** only the single request that acquires `hts:sync:lock:<scheduleId>` (TTL `300` seconds by default) invokes the upstream Spordle scraper while all other requests immediately serve the cached snapshot without calling Spordle.

#### Scenario: Serve cached standings immediately while refreshing in background
- **WHEN** `GET /api/tournaments/[scheduleId]` loads a snapshot whose age exceeds `pollingIntervalSeconds` (default `300` seconds)
- **THEN** the route returns HTTP `200` with the cached payload immediately and schedules an asynchronous single-flight refresh via `after()` to update the stored snapshot.

#### Scenario: Enforce manual sync cooldown and preserve stale snapshot on error
- **WHEN** `POST /api/tournaments/[scheduleId]/sync` is called while a recent sync lock is active without `force=true`, or when the upstream Spordle API fails
- **THEN** the store either returns `skippedDueToCooldown: true` without re-scraping, or preserves the last known good snapshot in Redis with `syncMeta.stale: true` and `syncMeta.lastError` set.

### Requirement: Private Vercel Schedules Periodic Refresh
The system SHALL declare a private scheduled sync function in `vercel.json` under `schedules` (using `@vercel/schedules` and `schedule/v1beta`, not legacy `crons` or public `path` targets) that idempotently refreshes all enabled tournaments on a Hobby-compatible cadence.

#### Scenario: Skip duplicate scheduled execution delivery
- **WHEN** Vercel Schedules delivers a run whose `executionId` has already been recorded in `hts:schedule:exec:<executionId>`
- **THEN** the scheduled handler exits cleanly without triggering duplicate upstream Spordle scrapes.

#### Scenario: Refresh all enabled configured tournaments on schedule
- **WHEN** Vercel Schedules invokes the private sync function with a new `executionId`
- **THEN** the handler records `executionId`, iterates all enabled tournaments from the supported tournament registry, and refreshes each tournament guarded by its distributed sync lock.

### Requirement: Edge CDN Caching for Spectator Read Endpoints
The system SHALL return CDN cache headers (`Cache-Control: public, s-maxage=60, stale-while-revalidate=240`) alongside ETag validation on tournament read endpoints and `Cache-Control: no-store` on mutating sync endpoints.

#### Scenario: Serve read endpoints with CDN and conditional ETag headers
- **WHEN** a client requests `GET /api/tournaments/[scheduleId]`
- **THEN** the response includes `Cache-Control: public, s-maxage=60, stale-while-revalidate=240` and an `ETag` header, returning HTTP `304` when `If-None-Match` matches.
