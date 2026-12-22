# Proposal

## Why

The current tournament data ingestion relies on a Playwright headless-Chrome DOM scraper (`src/lib/scraper/pcaha-public-scraper.ts`) that clicks through `games.pcaha.ca` date tiles and parses HTML tables, making live sync slow (15–30s), fragile against markup changes, incompatible with serverless runtimes (such as Vercel), and limited to Tier 1 cumulative standings (lacking per-game Sportsmanship Points, per-game PIM, real ISO dates/start times, live game flags, and team logos). Direct inspection of Spordle Play's REST endpoints (`https://api.play.spordle.com/api/games` and `https://pub-api.play.spordle.com/api/sp/games/{id}`) confirms that all tournament games, per-game `teamStats` (scores, `winLossType`, `pim`, `sportsmanship`, `sportsmanshipPim`), structured venues/surfaces, team metadata/logos, and live score status can be fetched directly via server-side HTTP JSON requests.

## What Changes

- **BREAKING**: Replace the Playwright headless-browser scraper (`src/lib/scraper/pcaha-public-scraper.ts`) completely with a pure server-side Spordle REST API scraper (`src/lib/scraper/spordle-api-scraper.ts`) using native `fetch()` and Zod schema validation, and remove the `playwright-core` runtime dependency.
- Fetch tournament games for a given `scheduleId` via `https://api.play.spordle.com/api/games` (with `surface`, `schedule`, `group`, and `teamStats` includes, paginated cleanly across the schedule) and hydrate per-game team metadata (`homeTeam`, `awayTeam`, `logoUrl`, colors), `isLive`, live `score` map, and scoresheet `documents` via `https://pub-api.play.spordle.com/api/sp/games/{gameId}` with `updatedAt`-based caching/deduplication to minimize upstream requests.
- Upgrade scraped tournament snapshots from `tier1-public` (`source: "pcaha-public-scrape"`) to `tier2-full` (`source: "spordle-api"`) by populating per-game `homePenalties` / `awayPenalties` (exact `pim`, `regularTimePim`, `penaltyOccurrences`, and authoritative Spordle `sportsmanship` outcome), real ISO dates (`YYYY-MM-DD`), formatted local start times (`America/Vancouver`), exact `final_ot` / `final_so` / `live` statuses, official team `logoUrl`s, and Spordle internal `spordleGameId` + `updatedAt`.
- Update standings calculation (`src/lib/engine/standings.ts`) and date-replay audit (`src/lib/engine/date-replay.ts`) to respect authoritative per-game Spordle Sportsmanship Point values (including disqualifying misconducts under the PIM cap) so day-by-day replay and tie-breakers use exact per-game SP and PIM rather than Tier 1 prorated estimates.
- Introduce a centralized **Supported Tournaments Registry** (`src/lib/config/tournaments.ts`) keyed by PCAHA schedule IDs parsed from `https://games.pcaha.ca/schedules/<scheduleId>` (starting with `202755` — **CMHA Gold Classic** as the default configured tournament), centralizing each tournament's `sourceUrl`, display name, `ruleSet`, `groupNames`, and `enabled`/`isDefault` flags so the app, API routes, scraper, and CLI all derive supported tournaments from one source of truth rather than hardcoded `if (scheduleId === ...)` checks or arbitrary ID scraping.
- Read Spordle API keys exclusively from server-side environment variables (`SPORDLE_API_KEY` and `SPORDLE_PUB_API_KEY`) and wire the new API scraper and tournament registry into `src/lib/store/tournament-store.ts`, `src/app/page.tsx`, Next.js API routes, and `scripts/scrape-pcaha.ts`.

## Capabilities

### New Capabilities
- `spordle-api-game-scraper`: Server-side Spordle Play REST API client and declarative PCAHA schedule-ID tournament registry that replaces headless browser scraping to configure supported tournaments (e.g. `202755` from `https://games.pcaha.ca/schedules/202755`), fetch paginated schedules, per-game `teamStats`, structured venues/rinks, and hydrated team/live game details into `tier2-full` `TournamentSnapshot` payloads.

### Modified Capabilities
<!-- No archived specs in openspec/specs/ yet -->

## Impact

- **Registry, Scraper & Dependencies**: New `src/lib/config/tournaments.ts` (supported tournament registry + `https://games.pcaha.ca/schedules/<id>` URL/ID parser), new `src/lib/scraper/spordle-api-scraper.ts` (plus unit tests `src/lib/scraper/spordle-api-scraper.test.ts`); remove `src/lib/scraper/pcaha-public-scraper.ts` (extracting shared pure helpers like `isPlayoffLabel` and `inferGroupsFromGames` into `src/lib/scraper/schedule-helpers.ts`) and remove `playwright-core` from `package.json`.
- **Types & Engine**: `src/lib/types.ts` (add `"spordle-api"` source, `SupportedTournamentConfig`, optional `spordleGameId`/`updatedAt`/`startTimeIso`, and `sportsmanshipAwarded`/`regularTimePim`/`penaltyOccurrences` on `TeamGamePenaltySummary`), `src/lib/engine/standings.ts`, and `src/lib/engine/date-replay.ts`.
- **Store, App Routes, CLI & Data**: `src/app/page.tsx`, `src/lib/store/tournament-store.ts`, `src/app/api/tournaments/route.ts`, `src/app/api/tournaments/[scheduleId]/route.ts`, `src/app/api/tournaments/[scheduleId]/sync/route.ts`, `scripts/scrape-pcaha.ts`, `.env.example`, and refreshed `data/schedule-202755.json`.
