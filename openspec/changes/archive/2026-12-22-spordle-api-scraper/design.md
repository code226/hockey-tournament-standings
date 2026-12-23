# Design

## Context

See `proposal.md` for motivation. Currently, `src/lib/store/tournament-store.ts` and `scripts/scrape-pcaha.ts` invoke `scrapePcahaPublicSchedule()` (`src/lib/scraper/pcaha-public-scraper.ts`), which launches headless Chrome via `playwright-core`, navigates to `https://games.pcaha.ca/schedules/:scheduleId`, clicks every `div.week-date` tile, paginates DOM tables, and parses innerText strings into a `tier1-public` `TournamentSnapshot`.

Because `games.pcaha.ca` and `page.spordle.com` are Spordle Play SPAs backed by public-key-authenticated LoopBack REST APIs, we can fetch structured JSON directly on the server:

1. **Schedule Games List** — `GET https://api.play.spordle.com/api/games`
   - Headers: `authorization: API-Key <SPORDLE_API_KEY>`, `origin: https://games.pcaha.ca`, `referer: https://games.pcaha.ca/`, `content-type: application/json`
   - Query `filter` JSON: `where` scoped to `scheduleId` (and optional `date`), `include: ["surface", "schedule", "group", "teamStats"]`, `order: ["startTime ASC", "id DESC"]`, `limit`, `skip`
   - Returns every game's internal Spordle `id`, `number`, `date` (`YYYY-MM-DD`), UTC `startTime`/`endTime`, `timezone`, `comments` (playoff labels), `status`, `isApproved`, `isCertified`, `updatedAt`, `homeTeamId`, `awayTeamId`, `surface` (+ `venue`), `schedule` (`name`, `type`, `division`, `category`, `startDate`, `endDate`, `seasonId`), `group`, and per-team `teamStats[]` (`goalFor`, `goalAgainst`, `points`, `gameResult`, `winLossType`, `pim`, `sportsmanship`, `sportsmanshipPim: { totalPim, regularTimePim }`, `penaltyOccurrences`).
2. **Game Detail & Team Hydration** — `GET https://pub-api.play.spordle.com/api/sp/games/{spordleGameId}`
   - Headers: `authorization: API-Key <SPORDLE_PUB_API_KEY>`, `origin: https://page.spordle.com`, `referer: https://page.spordle.com/`, `x-page-type: LEAGUE`, `accept: application/json, text/plain, */*`
   - Query `filter` JSON: `include: ["teamStats", "surface", "schedule", {"awayTeam": ["category"]}, {"homeTeam": ["category"]}, "category", "externalProviders", {"relation": "documents", "scope": {"where": {"type": "Scoresheet"}}}]`
   - Adds `homeTeam` & `awayTeam` (`id`, `name`, `shortName`, `logoUrl`, `homeColor`, `awayColor`, `HCRId`), `isLive`, `score` (`Record<teamId, goals>`), and `documents`.

## Goals / Non-Goals

**Goals:**
- Completely replace Playwright DOM scraping with a pure `fetch()` + Zod Spordle API scraper that runs cleanly in both local CLI scripts and serverless Next.js route handlers (e.g., Vercel).
- Centralize all app-supported tournaments in a declarative registry keyed by PCAHA schedule IDs (from `https://games.pcaha.ca/schedules/<scheduleId>`, starting with `202755` for **CMHA Gold Classic**) so the tournament picker, default landing route, sync API routes, and CLI scraper all share one configuration source.
- Upgrade scraped tournament snapshots to `dataTier: "tier2-full"` with exact per-game Sportsmanship Points, per-game PIM, real ISO dates, formatted local start times, live flags, team logos, and official OT/SO game status.
- Minimize upstream Spordle API traffic through paginated schedule queries, minimal team-hydration calls, and `updatedAt` delta reuse against any previously cached snapshot.
- Keep all Spordle API keys strictly server-side via environment variables.

**Non-Goals:**
- Scraping play-by-play scorer jersey numbers / period-by-period goals if Spordle does not expose them in these two endpoints (the UI already degrades cleanly when `scoring` / `periodScores` are omitted while showing exact per-game PIM & SP).
- Retaining `playwright-core` or a headless browser fallback path.
- Exposing Spordle API endpoints or API keys to client-side React components.
- Allowing unauthenticated callers to trigger live upstream scrapes for arbitrary unconfigured PCAHA schedule IDs.

## Decisions

### 0. Declarative Supported Tournaments Registry (`src/lib/config/tournaments.ts`)
- **Decision**: Define a typed `SUPPORTED_TOURNAMENTS: SupportedTournamentConfig[]` registry keyed by PCAHA `scheduleId` (derived from `https://games.pcaha.ca/schedules/<scheduleId>`) along with helper functions:
  - `parsePcahaScheduleId(input: string): string` — normalizes either a numeric ID (`"202755"`) or full PCAHA schedule URL (`"https://games.pcaha.ca/schedules/202755"`).
  - `getSupportedTournaments()` — returns all enabled configured tournaments (starting with `202755` — **CMHA Gold Classic**, `sourceUrl: "https://games.pcaha.ca/schedules/202755"`, `ruleSet: U18C_GOLD_CLASSIC_RULES`, `groupNames: ["Gold Group", "Blue Group", "Black Group", "White Group"]`, `pollingIntervalSeconds: 300`, `isDefault: true`, `enabled: true`).
  - `getTournamentConfig(scheduleIdOrUrl: string)` — resolves a supported tournament config or returns `null` if not configured/enabled.
  - `getDefaultTournamentConfig()` — resolves the default landing tournament for `src/app/page.tsx`.
  - Adding a future tournament (such as Candy Cane `203665` from `https://games.pcaha.ca/schedules/203665`) requires only adding an entry to `SUPPORTED_TOURNAMENTS` (and optionally gating via `enabled`).
  - `GET /api/tournaments` lists enabled configured tournaments (enriched with cached snapshot stats when present), while `GET /api/tournaments/[scheduleId]` and `POST /api/tournaments/[scheduleId]/sync` validate `scheduleId` against `getTournamentConfig()` (plus the built-in `candy-cane-preview` fixture when retained) and return `404` for unsupported schedule IDs.
  - `scrapeSpordleSchedule(scheduleIdOrUrl, options)` automatically pulls `ruleSet`, `groupNames`, `explicitGroups`, `sourceUrl`, and `pollingIntervalSeconds` from `getTournamentConfig()` when not overridden, removing duplicate `if (scheduleId === "202755")` checks from `tournament-store.ts`, `presets.ts`, and `scripts/scrape-pcaha.ts`.
- **Rationale**: Prevents SSRF-like arbitrary scraping of random Spordle schedule IDs via public Next.js API routes, eliminates hardcoded schedule IDs scattered across 5 files, and makes onboarding a new PCAHA tournament URL a one-entry config change.
- **Alternatives Considered**: Auto-discovering tournaments from `data/schedule-*.json` files on disk (current behavior) cannot represent configured tournaments before their first scrape and fails to constrain `/api/tournaments/[scheduleId]` to supported events.

### 1. Pure HTTP Client Architecture (`src/lib/scraper/spordle-api-scraper.ts`)
- **Decision**: Implement `scrapeSpordleSchedule(scheduleId, options)` using native Node/Next.js `fetch()` with explicit request timeouts (`AbortSignal.timeout`), Zod response validation, and bounded concurrency for detail hydration. Move shared pure utilities (`isPlayoffLabel`, `inferGroupsFromGames`) into `src/lib/scraper/schedule-helpers.ts` and delete `src/lib/scraper/pcaha-public-scraper.ts` plus `playwright-core` from `package.json`.
- **Rationale**: Eliminates Chrome binary discovery, fragile DOM selectors, and 15–30s scrape times, enabling live `/api/tournaments/[scheduleId]/sync` on Vercel serverless functions.
- **Alternatives Considered**: Keeping Playwright as a fallback was rejected per user direction ("replace with API scraper") because maintaining two divergent scrapers plus a browser dependency adds maintenance overhead and deployment complexity.

### 2. Two-Stage Schedule Fetch & Selective Game-Detail Hydration
- **Decision**:
  1. **Stage 1 (Schedule Games)**: Paginate `GET /api/games` with `where: { scheduleId: String(scheduleId) }`, `include: ["surface", "schedule", "group", "teamStats"]`, `order: ["startTime ASC", "id DESC"]`, `limit: 50`, incrementing `skip` until a page returns fewer than `limit` items (with a fallback to iterating `startDate..endDate` date-by-date if the endpoint rejects queries without `date`).
  2. **Stage 2 (Targeted Detail Hydration via `pub-api.play.spordle.com/api/sp/games/{id}`)**: Because `/api/games` only provides `homeTeamId` / `awayTeamId` without team names or logos, hydrate game details with bounded concurrency (e.g., max 4 in-flight requests) using a **minimal-call strategy**:
     - Reuse cached team metadata (`teamName`, `shortName`, `logoUrl`) from the previous `TournamentSnapshot` when available.
     - For any team ID still missing metadata, pick a minimal covering set of games from Stage 1 to fetch via `pub-api` (typically ~10–12 calls for a 20-team tournament instead of 44 calls).
     - Also fetch `pub-api` for any game that appears currently in-window (between `startTime - 15m` and `endTime + 90m` without finalized `teamStats`, or previously marked `live`) so `isLive` and real-time `score` map stay up to date.
- **Rationale**: Avoids N+1 fan-out across 40+ historical games on every 5-minute (`300s`) poll while guaranteeing 100% team name/logo coverage and live-game score updates.
- **Alternatives Considered**: Fetching `pub-api` for every game unconditionally works for small tournaments (~44 calls) but wastes bandwidth on repeated polls and risks upstream rate limiting (`429`).

### 3. Authoritative Per-Game Sportsmanship Point & PIM Mapping
- **Decision**: Extend `TeamGamePenaltySummary` in `src/lib/types.ts` with optional fields:
  - `regularTimePim?: number` (from `teamStats[].sportsmanshipPim.regularTimePim`)
  - `penaltyOccurrences?: number` (from `teamStats[].penaltyOccurrences`)
  - `sportsmanshipAwarded?: number` (from `teamStats[].sportsmanship`, `0` or `1`)
  When mapping a completed game's `teamStats`:
  - `pim` = `stat.pim` (total game PIM, matching Spordle's cumulative PIM column).
  - `sportsmanshipAwarded` = `stat.sportsmanship` (when numeric).
  - `hasDisqualifyingPenalty` = `stat.sportsmanship === 0 && (stat.sportsmanshipPim?.regularTimePim ?? stat.pim) <= ruleSet.sportsmanship.maxPim` (with `disqualifyingNote: "Disqualifying penalty (0 SP per Spordle)"` when true; this accurately handles cases like `U18T5041` where `regularTimePim: 8 <= 12`, `totalPim: 30`, `sportsmanship: 0`).
  - Update `evaluateSportsmanshipPoint()` in `src/lib/engine/standings.ts` (or its call site) so if `sportsmanshipAwarded` is explicitly present on `TeamGamePenaltySummary`, it is used as the authoritative SP value when `ruleSet.sportsmanship.enabled` is true; otherwise fall back to the `pim <= maxPim && !hasDisqualifyingPenalty` calculation for fixtures/manual entries.
- **Rationale**: Spordle computes `sportsmanship` directly from the official electronic scoresheet penalty codes (including majors, misconducts, and game misconducts), which are not individually itemized in `teamStats`. Using `sportsmanshipAwarded` directly guarantees 100% parity with official tournament sheets and gives `date-replay.ts` exact per-day SP and PIM.

### 4. Status, Score, Date/Time, Venue, and Group Mapping
- **Game Status**:
  - If `detail?.isLive === true` → `status: "live"`, `statusRaw: "LIVE"`.
  - Else if both teams have `teamStats` entries with numeric `goalFor` (or `isApproved`/`isCertified` with scores):
    - `winLossType === "shootout"` → `"final_so"`, `statusRaw: "FINAL/SO"`
    - `winLossType === "overtime"` → `"final_ot"`, `statusRaw: "FINAL/OT"`
    - Otherwise → `"final"`, `statusRaw: "FINAL"`
  - Else → `"scheduled"`, `statusRaw: formattedLocalTime || "SCHEDULED"`.
- **Scores**: Prefer `teamStats` (`goalFor` matched by `homeTeamId` / `awayTeamId`); while `live` (when `teamStats` may be empty), fall back to `detail.score[String(teamId)]`.
- **Dates & Times**:
  - `isoDate`: `game.date` (`YYYY-MM-DD`).
  - `dateLabel`: formatted from `game.date` (e.g., `"Sun Nov 15"` or `"Sun 15"` in `game.timezone || "America/Vancouver"`).
  - `timeLabel`: formatted from `game.startTime` in `game.timezone || "America/Vancouver"` (e.g., `"6:45 AM"`).
  - `dateRangeLabel`: formatted from `schedule.startDate` and `schedule.endDate` (e.g., `"Nov 11 - 15"`).
- **Venue & Rink**:
  - `venue`: `surface.venue.name` (fallback `"Tournament Arena"`).
  - `rink`: if `surface.alias` is present, `${surface.name} (${surface.alias})` or `Rink ${surface.name} (${surface.alias})` for numeric names (e.g., `"Rink 1 (Main)"`, `"Rink 2"`, `"1 Mars"`).
- **Standings Aggregation (`teams[]`)**: Aggregate `ScrapedTeamStanding[]` across all completed games' `teamStats` (computing `gp`, `w`, `rw`, `otw`, `sow`, `t`, `l`, `rl`, `otl`, `sol`, `sp`, `pts`, `gf`, `ga`, `diff`, `pim`, `pimPerGp`) and ensure every team appearing in scheduled games is represented even before any game completes.
- **Groups**: If Spordle populates `game.group` / `game.groupId` on round-robin games, construct `TournamentGroup[]` directly from Spordle groups; otherwise fall back to `options.explicitGroups` or `inferGroupsFromGames()`.

### 5. Credentials & Error Handling
- **Decision**: Read `SPORDLE_API_KEY` (for `api.play.spordle.com`) and `SPORDLE_PUB_API_KEY` (for `pub-api.play.spordle.com`) from `process.env` inside the server-only scraper module. Document them in `.env.example` and support loading `.env.local` in `scripts/scrape-pcaha.ts`. On HTTP `401`/`403`/`429`/`5xx` or timeout, throw a structured error that `syncTournamentFromPcaha()` catches to mark the cached snapshot `stale: true` with `lastError` while preserving last known good data.
- **Rationale**: Keeps credentials configurable across environments without hardcoding secrets in committed source files.

## Risks / Trade-offs

- **Schedule Endpoint Requiring `date` Filter or Low Page Limit** → *Mitigation*: Start with a `scheduleId`-only paginated query (`limit: 50`, `skip: 0`); if the API returns `400` or empty when `date` is omitted, log a warning and fall back cleanly to date-by-date pagination using known schedule dates or an optional `dates` override.
- **Missing Team Names When a Schedule Has Zero Games Yet (e.g., pre-tournament `203665`)** → *Mitigation*: Return a valid empty `TournamentSnapshot` (0 games, 0 teams) without crashing, preserving existing tournament metadata if a cached snapshot already exists.
- **API Key Rotation by Spordle/PCAHA** → *Mitigation*: Keys live in environment variables (`SPORDLE_API_KEY`, `SPORDLE_PUB_API_KEY`), so rotation is a zero-code env update, and `syncMeta.stale` + `lastError` surfaces auth failures (`401`/`403`) clearly.
- **Play-by-Play Scoring Events Not Present in `pub-api` Summary** → *Mitigation*: `periodScores` and `scoring` remain optional in `ScrapedGame`; the UI already renders per-game PIM & SP summaries cleanly when scoring events are absent.

## Migration Plan

1. Add `src/lib/config/tournaments.ts` (keyed by PCAHA schedule IDs starting with `202755` for CMHA Gold Classic from `https://games.pcaha.ca/schedules/202755`) and `.env.example` documenting `SPORDLE_API_KEY` and `SPORDLE_PUB_API_KEY`.
2. Implement `src/lib/scraper/schedule-helpers.ts` and `src/lib/scraper/spordle-api-scraper.ts` with comprehensive mocked unit tests covering URL/ID parsing, pagination, hydration deduplication, OT/SO/live mapping, and `U18T5041` SP disqualification.
3. Update `src/lib/types.ts`, `src/lib/engine/standings.ts`, `src/lib/engine/date-replay.ts`, `src/app/page.tsx`, `src/lib/store/tournament-store.ts`, `src/app/api/tournaments/[scheduleId]/route.ts`, `src/app/api/tournaments/[scheduleId]/sync/route.ts`, and `scripts/scrape-pcaha.ts`.
4. Remove `src/lib/scraper/pcaha-public-scraper.ts` and uninstall `playwright-core` from `package.json`.
5. Re-scrape Gold Classic (`202755`) via `npm run scrape:gold-classic` to upgrade `data/schedule-202755.json` to `tier2-full` and verify `npm test && npm run build`.
