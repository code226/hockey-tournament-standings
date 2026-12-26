# Delta Spec: Spordle API Game Scraper

## ADDED Requirements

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
