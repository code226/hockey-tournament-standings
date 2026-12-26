# Spordle API Game Scraper

## Purpose

Configures the app's supported tournaments from PCAHA schedule IDs (such as `202755` from `https://games.pcaha.ca/schedules/202755`) and ingests live and historical tournament schedules, team metadata, and per-game statistics directly from the Spordle Play REST APIs on the server without headless browser scraping, producing Tier 2 snapshots with exact per-game Sportsmanship Points and penalty minutes.

## Requirements

### Requirement: Schedule-ID Tournament Configuration Registry
The system SHALL define the tournaments supported by the app in a single declarative registry keyed by PCAHA schedule IDs extracted from `https://games.pcaha.ca/schedules/<scheduleId>` (with `202755` configured for CMHA Gold Classic as the default tournament), including each tournament's `sourceUrl`, display name, rule set, and group naming configuration.

#### Scenario: Resolve supported tournament from PCAHA URL or numeric schedule ID
- **WHEN** a caller supplies either `"202755"` or `"https://games.pcaha.ca/schedules/202755"` to the tournament resolver or CLI scraper
- **THEN** the system parses the canonical schedule ID `"202755"`, resolves the CMHA Gold Classic configuration (`sourceUrl`, `ruleSet`, and `["Gold Group", "Blue Group", "Black Group", "White Group"]`), and applies it automatically to scraping and standings calculation.

#### Scenario: List supported tournaments from registry
- **WHEN** the application or `GET /api/tournaments` requests available tournaments
- **THEN** the system returns all enabled tournaments configured in the registry (enriched with cached snapshot metadata when available) and resolves the default landing tournament from the registry rather than hardcoded page constants.

#### Scenario: Reject unsupported schedule ID on public API routes
- **WHEN** a client requests `GET /api/tournaments/[scheduleId]` or `POST /api/tournaments/[scheduleId]/sync` with a schedule ID that is not registered and enabled in the supported tournaments registry
- **THEN** the API responds with HTTP `404` without triggering an upstream Spordle API scrape.

### Requirement: Paginated Spordle Schedule Games Ingestion
The system SHALL fetch all tournament games for a given `scheduleId` from the Spordle Play games endpoint (`https://api.play.spordle.com/api/games`) over server-side HTTP with `surface`, `schedule`, `group`, and `teamStats` includes, paginating until the full schedule is retrieved and validating responses against a strict schema.

#### Scenario: Retrieve a multi-page tournament schedule
- **WHEN** the sync service fetches games for a tournament `scheduleId` whose total game count exceeds a single page limit
- **THEN** the scraper iterates pagination offsets in ascending start-time order until a page returns fewer items than the page limit and deduplicates games by Spordle internal game ID.

#### Scenario: Handle an empty pre-tournament schedule
- **WHEN** the Spordle games endpoint returns an empty array for a `scheduleId` with no published games yet
- **THEN** the scraper returns a valid snapshot with zero games and zero teams without throwing an error.

#### Scenario: Reject malformed upstream payload
- **WHEN** the Spordle games endpoint returns JSON that fails schema validation or a non-2xx HTTP status
- **THEN** the scraper throws a descriptive error and the store preserves the last known cached snapshot marked `stale: true` with `lastError` populated.

### Requirement: Selective Game Detail and Team Metadata Hydration
The system SHALL hydrate team metadata (`name`, `shortName`, `logoUrl`, colors) and real-time game status (`isLive`, `score`, `documents`) from the Spordle public game detail endpoint (`https://pub-api.play.spordle.com/api/sp/games/{id}`) while minimizing redundant requests across unchanged teams and completed historical games.

#### Scenario: Hydrate missing team names and logos with minimal calls
- **WHEN** a schedule fetch returns games referencing team IDs whose names or logos are not yet cached from a prior snapshot
- **THEN** the scraper selects a minimal covering set of games containing those team IDs, fetches their game details with bounded concurrency, and populates `homeTeamName`, `awayTeamName`, `homeLogoUrl`, and `awayLogoUrl` across all games and team rows.

#### Scenario: Hydrate live game scores during active game windows
- **WHEN** a game is currently within its scheduled active window without finalized `teamStats` or was previously marked `live`
- **THEN** the scraper fetches its public game detail record and maps `isLive: true` to status `"live"` with live home and away goals read from the `score` map.

#### Scenario: Reuse cached team metadata on subsequent polls
- **WHEN** a subsequent poll runs for a schedule whose teams already have cached names and logos and no games are in an active live window
- **THEN** the scraper skips unnecessary game-detail requests for already-known teams and completed games.

### Requirement: Exact Per-Game Sportsmanship Points and Tier 2 Mapping
The system SHALL map Spordle `teamStats` into Tier 2 per-game penalty and Sportsmanship Point summaries, structured ISO dates and local start times, exact OT/SO game statuses, and structured venue/rink names.

#### Scenario: Map completed regulation, overtime, and shootout games
- **WHEN** a game contains `teamStats` for both teams with `winLossType` set to `"regulation"`, `"overtime"`, or `"shootout"`
- **THEN** the scraper sets `status` to `"final"`, `"final_ot"`, or `"final_so"`, populates `homeScore` and `awayScore` from each team's `goalFor`, sets `isoDate` to `YYYY-MM-DD`, formats `timeLabel` in the game's timezone, and extracts `playoffLabel` from `comments`.

#### Scenario: Preserve authoritative Spordle Sportsmanship Point disqualifications
- **WHEN** a completed game's `teamStats` reports `sportsmanship: 0` even when `sportsmanshipPim.regularTimePim` is within the tournament's PIM cap (such as a misconduct or major penalty)
- **THEN** the scraper records `sportsmanshipAwarded: 0`, total `pim`, `regularTimePim`, and `hasDisqualifyingPenalty: true`, and both the standings engine and date-replay audit award `0` SP for that game instead of recalculating SP from PIM cap alone.

#### Scenario: Produce Tier 2 snapshot with aggregated team standings and groups
- **WHEN** all games for a tournament schedule are mapped from Spordle API responses
- **THEN** the snapshot sets `syncMeta.source` to `"spordle-api"` and `syncMeta.dataTier` to `"tier2-full"`, aggregates cumulative `ScrapedTeamStanding` records from completed `teamStats`, and uses Spordle `group` assignments when present or infers round-robin groups when `groupId` is null.

### Requirement: Server-Side Credential Isolation and Headless Browser Removal
The system SHALL read Spordle API keys strictly from server-side environment variables (`SPORDLE_API_KEY` and `SPORDLE_PUB_API_KEY`) and SHALL NOT depend on Playwright or any local Chrome/Chromium browser binary for tournament ingestion.

#### Scenario: Missing server-side API credentials
- **WHEN** a live tournament sync is triggered while `SPORDLE_API_KEY` or `SPORDLE_PUB_API_KEY` is unset
- **THEN** the scraper fails fast with a clear configuration error naming the missing environment variable without exposing credentials to client responses.

#### Scenario: Serverless runtime compatibility
- **WHEN** a live tournament sync runs in an environment without Chrome or Chromium installed
- **THEN** the scraper completes the full schedule fetch and snapshot generation using standard HTTP requests alone.

### Requirement: Per-Game Boxscore Player Stats and Penalty Ingestion
The system SHALL hydrate per-game player points (`G`, `A`, `PTS`) and penalties (`PIM` and itemized penalty infractions with period, clock time, infraction label, duration category, and minutes) from the Spordle public game boxscore endpoint (`GET https://pub-api.play.spordle.com/api/sp/games/{spordleGameId}/boxscore`, authenticated with server-side `SPORDLE_PUB_API_KEY`) into `ScrapedGame.homePlayerStats` and `ScrapedGame.awayPlayerStats` (and optionally populate `ScrapedGame.scoring` and `ScrapedGame.periodScores` from `goals[]`), using strict Zod validation, `updatedAt` delta caching for unchanged completed games, and non-fatal graceful fallback whenever boxscore data is unavailable.

#### Scenario: Hydrate per-game player goals, assists, and penalties from Spordle `/boxscore`
- **WHEN** a schedule sync runs for a completed or live game (`spordleGameId`) and `GET /api/sp/games/{spordleGameId}/boxscore` returns `goals[]` and `penalties[]` with participant records (`participantId`, `number`, `fullName`)
- **THEN** the scraper validates the payload with Zod, aggregates per-player `goals`, `assists`, `points = goals + assists`, `pim`, and itemized `penalties[]` into `ScrapedGame.homePlayerStats` and `ScrapedGame.awayPlayerStats` keyed by `teamId`, while preserving all existing team-level `teamStats`, scores, and `ScrapedTeamStanding` outputs.

#### Scenario: Map Spordle penalty duration categories to official PIM totals
- **WHEN** a `/boxscore` penalty entry specifies a Spordle `duration` object (such as `Minor`, `Double Minor`, `Major` / `5 min`, `Match` / `5 min`, `Misconduct` / `10 min`, `Game Misconduct`, or `Gross Misconduct`)
- **THEN** the scraper parses explicit minute values from `duration.description` when present (e.g., `"5 min"` → `5`, `"10 min"` → `10`) and maps known categories (`Minor` → `2`, `Double Minor` → `4`, `Major` → `5`, `Match` → `5`, `Misconduct` / `Game Misconduct` / `Gross Misconduct` → `10`), matching Spordle's authoritative `teamStats[].pim` totals.

#### Scenario: Handle bench penalties and missing participant metadata cleanly
- **WHEN** a `/boxscore` penalty has `isBenchPenalty: true` or `participant: null`, or a goal/penalty participant omits `fullName` or `number`
- **THEN** bench penalties without a skater are attributed to a clear team bench entry (without crashing or corrupting individual skater rows), and players with a jersey number but no name fall back cleanly to `#<jersey>`.

#### Scenario: Graceful fallback when `/boxscore` is unavailable or empty
- **WHEN** `GET /api/sp/games/{spordleGameId}/boxscore` fails (timeout, HTTP `403`/`404`/`5xx`), returns invalid JSON, or returns empty `goals: []` and `penalties: []` (such as a scheduled unplayed game)
- **THEN** the scraper does NOT fail the tournament sync, leaves `homePlayerStats` and `awayPlayerStats` omitted on affected games, and completes the Tier 2 team-level snapshot normally.

#### Scenario: Reuse cached boxscore player stats for unchanged completed games
- **WHEN** a subsequent poll runs and a completed game's `updatedAt` matches the previously cached snapshot that already contains `homePlayerStats` and `awayPlayerStats`
- **THEN** the scraper reuses the cached per-game player stats instead of re-fetching `/api/sp/games/{spordleGameId}/boxscore`.

