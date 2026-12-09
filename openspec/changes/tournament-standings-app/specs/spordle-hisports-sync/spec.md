## ADDED Requirements

### Requirement: Server-Side Spordle Play / HiSports API Adapter
The system SHALL fetch tournament schedules, team metadata, and detailed game reports from the Spordle Play / HiSports REST API (e.g., `https://api.play.spordle.com/api` scoped by configured `officeId`, `seasonId`, and tournament `scheduleId` values) exclusively through a server-side `GameDataProvider` adapter so upstream credentials are never exposed to client browsers.

#### Scenario: Fetch scheduled tournament games from Spordle Play
- **WHEN** the sync service executes a schedule poll for an active tournament
- **THEN** the adapter queries the configured Spordle Play schedule endpoint with server-side authentication headers, validates the payload against the internal Zod schema, and upserts all games (game number, start time, arena/rink, home/away team IDs, division/group, and status) idempotently.

#### Scenario: Fetch detailed game report for active or finalized games
- **WHEN** a scheduled game is `in_progress`, transitions to `final`, or has an updated timestamp newer than its last synchronized report
- **THEN** the adapter fetches the corresponding game report endpoint containing period-by-period scoring, goal/assist events, and individual penalty records (penalty code, category, minutes, player/official identifier) and persists them linked to the game.

### Requirement: Configurable Polling Interval with Change Detection
The system SHALL automatically poll the upstream Spordle Play / HiSports API on a configurable interval (default `60` seconds during active tournament game windows and `300` seconds outside game windows), detect payload deltas, and immediately trigger standings recalculation whenever game data changes.

#### Scenario: Scheduled poll detects new final game report
- **WHEN** the polling worker completes a cycle and detects that Game #104 transitioned from `live` to `official_final` with a final score and penalty log
- **THEN** the system persists the updated game report, invokes the standings recalculation engine for Game #104's division/group, updates the tournament `lastSyncedAt` timestamp, and invalidates cached standings responses.

#### Scenario: Upstream API failure or rate limit during poll
- **WHEN** the Spordle Play API returns an HTTP `429`, `5xx`, or network timeout during a polling cycle
- **THEN** the sync service retains the last known valid game and standings data, applies exponential backoff with jitter, logs structured sync error telemetry, and marks the tournament feed as `stale` once consecutive failures exceed `3` polling intervals.

### Requirement: Fixture Mode and Tournament Director Overrides
The system SHALL support a local fixture provider for pre-tournament dress rehearsals and a non-destructive Tournament Director override layer so manual corrections (such as Coin Toss tie-breaker results, delayed score uploads, or arena/time changes) persist safely across subsequent Spordle API polls.

#### Scenario: Manual override preserved across subsequent API poll
- **WHEN** a Tournament Director records an approved manual override (such as an official Coin Toss winner or a temporary score entry while Spordle Play upload is pending) and a subsequent scheduled poll runs
- **THEN** the sync engine preserves the active override alongside the raw upstream payload and displays an audit badge indicating the manual override until the director clears it or confirms upstream reconciliation.
