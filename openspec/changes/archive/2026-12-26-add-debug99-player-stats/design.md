# Design

## Context

See [proposal.md](./proposal.md), [specs/debug-player-stats/spec.md](./specs/debug-player-stats/spec.md), and [specs/spordle-api-game-scraper/spec.md](./specs/spordle-api-game-scraper/spec.md) for motivation and requirements.

Today, the application models team-level tournament standings (`ScrapedTeamStanding`), per-game scores (`ScrapedGame`), and per-game team penalty/sportsmanship summaries (`TeamGamePenaltySummary`). Individual game boxscores (`scoring` / `periodScores`) are optional on `ScrapedGame` and are currently populated only on `game-6` of the built-in `candy-cane-preview` fixture; the real cached tournament snapshots (`data/schedule-202755.json`, `data/schedule-201544.json`, `data/schedule-204458.json`) contain team-level `teamStats` from Spordle Play API (`api.play.spordle.com/api/games` and `pub-api.play.spordle.com/api/sp/games/{id}`).

Separately, the app already has an opt-in `?debug=1` date-replay mode (`debugEnabled`, persisted via `sessionStorage` key `hts_debug_replay`). We want a strictly isolated `?debug=99` feature flag that unlocks:
1. A dedicated **Tournament Player Stats & Points Awarded** page across Desktop Web, iOS HIG, and Material 3.
2. A **per-game Player Stats (Points & Penalties)** section for both Home and Away teams inside the existing Game Detail view/modal.

## Goals / Non-Goals

**Goals:**
- Strictly gate both the Tournament Player Stats page and the per-game team player stats section behind `?debug=99` (isolated from normal visitors and `?debug=1` date-replay users), with zero React SSR/client hydration mismatches.
- Provide a clean, backward-compatible TypeScript schema for per-game player points (`G`, `A`, `PTS`) and penalties (`PIM` + itemized infractions) on `ScrapedGame` so existing Redis snapshots and JSON seeds continue working without migration.
- Aggregate tournament-wide player statistics deterministically in a pure client/server engine module (`src/lib/engine/player-stats.ts`) that respects `projectSnapshotAsOfDate` when date replay is also active.
- Wire a modular, Zod-validated server-side Spordle Play player-stats ingestion adapter in `src/lib/scraper/spordle-api-scraper.ts` with `updatedAt` delta reuse and non-fatal graceful fallback when upstream player data is unavailable.
- Seed realistic player points & penalties on `candy-cane-preview` so `?debug=99` can be verified end-to-end immediately, even before live Spordle player-stats credentials/payloads are supplied.

**Non-Goals:**
- Exposing player stats or `?debug=99` UI elements to regular users or `?debug=1` date-replay sessions.
- Changing team standings formulas, tie-breakers, or Sportsmanship Point calculations (player stats are purely observational/analytical).
- Blocking or failing tournament syncs if a schedule does not expose per-player game-sheet data from Spordle Play.
- Adding a separate Next.js route that breaks the existing single-page tournament switcher / client-state architecture (view switching inside `TournamentApp` preserves selected tournament, group, SP rule toggle, and debug replay state seamlessly).

## Decisions

### 1. `?debug=99` Feature Flag Activation & Isolation
- **Choice**: Add an independent client state boolean `playerStatsDebugEnabled` in `src/components/TournamentApp.tsx`, initialized to `false` during SSR so server and initial client markup always match identically.
  - On mount (`useEffect`), inspect `new URLSearchParams(window.location.search).get("debug")`:
    - If `debug === "99"`: enable `playerStatsDebugEnabled = true` and persist `sessionStorage.setItem("hts_debug_player_stats", "1")`. Do **not** auto-enable `debugEnabled` (date replay).
    - Else if `sessionStorage.getItem("hts_debug_player_stats") === "1"`: restore `playerStatsDebugEnabled = true`.
    - Keep `debug === "1"` / `hts_debug_replay` completely separate; visiting `?debug=1` does **not** activate `playerStatsDebugEnabled`.
  - Provide an explicit `handleExitPlayerStatsDebug()` action that sets `playerStatsDebugEnabled = false`, clears `hts_debug_player_stats` from `sessionStorage`, strips `?debug=99` via `window.history.replaceState` if present, and resets active view/tab away from `"players"` back to `"standings"` (Desktop Web) or `"my-team"` (Mobile).
- **Rationale**: Prevents accidental exposure to spectators or `?debug=1` testers while letting operators navigate smoothly across tournaments and game details within a `?debug=99` browser session.

### 2. Backward-Compatible Data Model (`src/lib/types.ts`)
- **Choice**: Add three focused interfaces and two optional arrays on `ScrapedGame`:
  ```ts
  export interface PlayerPenaltyEvent {
    period: string;
    time: string;
    infraction: string;
    minutes: number;
  }

  export interface PlayerGameStat {
    playerId?: string;
    jerseyNumber: string;
    playerName?: string;
    position?: string;
    goals: number;
    assists: number;
    points: number; // goals + assists
    pim: number;
    penalties?: PlayerPenaltyEvent[];
  }

  export interface ComputedPlayerTournamentStat {
    playerKey: string;
    playerId?: string;
    jerseyNumber: string;
    playerName?: string;
    displayLabel: string; // "#14 Alex Chen" or "#14"
    teamId: string;
    teamName: string;
    groupId: string | null;
    groupName: string | null;
    gp: number;
    goals: number;
    assists: number;
    points: number;
    pim: number;
    penaltyCount: number;
  }
  ```
  On `ScrapedGame`, add:
  ```ts
  homePlayerStats?: PlayerGameStat[];
  awayPlayerStats?: PlayerGameStat[];
  ```
- **Player identity helper**: `formatPlayerDisplayLabel(jerseyNumber, playerName)` normalizes leading `#` (e.g., `"14"` -> `"#14"`) and returns `#14 Alex Chen` when `playerName?.trim()` is non-empty, or `#14` when omitted/empty.
- **Rationale**: Keeping per-game player stats directly on `ScrapedGame` makes `projectSnapshotAsOfDate` masking trivial, keeps each game self-contained for Game Detail rendering, and guarantees single-source-of-truth aggregation for the tournament leaderboard.

### 3. Pure Aggregation Engine (`src/lib/engine/player-stats.ts`) & Replay Integration
- **Choice**: Create `src/lib/engine/player-stats.ts` exporting:
  - `formatPlayerDisplayLabel(jerseyNumber: string, playerName?: string): string`
  - `getPlayerAggregationKey(teamId: string, stat: Pick<PlayerGameStat, "playerId" | "jerseyNumber">): string` — prefers `${teamId}::id:${playerId}` when `playerId` is present, else `${teamId}::jersey:${normalizedJersey}`.
  - `computeTournamentPlayerStats(snapshot: TournamentSnapshot, options?: { scope?: "all" | "round-robin"; includeLive?: boolean }): ComputedPlayerTournamentStat[]`:
    - Iterates completed games (plus live games when `includeLive` is true, default `true`), optionally filtering out `isPlayoff` games when `scope === "round-robin"`.
    - Sums `goals`, `assists`, `points = goals + assists`, `pim`, `penaltyCount`, and increments `gp` once per distinct `game.id` in which the player appears.
    - Maps each player's `teamId` to `groupId`/`groupName` from `snapshot.groups`.
    - Default deterministic sort: `points DESC → goals DESC → assists DESC → pim ASC → displayLabel ASC`.
  - `sortTournamentPlayerStats(rows, sortKey, direction)` supporting `points`, `goals`, `assists`, `pim`, and `gp`.
- **Date-replay masking (`src/lib/engine/date-replay.ts`)**:
  - In `projectSnapshotAsOfDate()`, clear `homePlayerStats: undefined` and `awayPlayerStats: undefined` on games scheduled after `cutoffIdx` (right alongside `periodScores: undefined` and `scoring: undefined`).
- **Rationale**: Pure functions are fast (`< 2ms`), unit-testable in Vitest, and guarantee zero drift between game totals and tournament totals.

### 4. Spordle Play `/boxscore` Ingestion & Graceful Fallback
- **Verified Upstream Endpoint** (reversing the earlier non-goal in `openspec/changes/archive/2026-12-22-spordle-api-scraper/design.md`):
  - `GET https://pub-api.play.spordle.com/api/sp/games/{spordleGameId}/boxscore`
  - Uses the existing server-side `SPORDLE_PUB_API_KEY` header (`authorization: API-Key <SPORDLE_PUB_API_KEY>`, `origin: https://page.spordle.com`, `referer: https://page.spordle.com/`, `x-page-type: LEAGUE`).
  - Verified live across completed and scheduled games in `202755` (CMHA Gold Classic, e.g., `1007200`, `1007197`, `1007172`, `1007185`), `201544` (Abbotsford U15, e.g., `954862`), and `204458` (Pirates Cup scheduled `1065344`).
  - Returns `{ gameNumber, teams, goals[], shootout[], penalties[] }`:
    - **`goals[]`**: `{ gameTime: { period, minutes, seconds, periodOT?, elapsedMinutes?, elapsedSeconds? }, teamId, participant: { participantId, number, fullName, isAffiliate }, assists: Participant[], isPowerplay, isShorthanded, isEmptyNet, isPenaltyShot, isOwnGoal }`
    - **`penalties[]`**: `{ gameTime: { period, minutes, seconds, periodOT? }, teamId, infraction, duration: { name, description }, participant: { participantId, number, fullName, isAffiliate } | null, isBenchPenalty, code }`
    - (Note: `GET /api/sp/games/{spordleGameId}/lineups` also exists returning full per-team rosters, and `include: ["goals", "penalties"]` exists on `/api/sp/games/{id}` with raw IDs only; `/boxscore` is strictly superior because it resolves `participant.fullName`, `participant.number`, `assists[]`, and human-readable `infraction` + `duration` in a single compact HTTP call per game.)
- **Verified Penalty Duration → PIM Mapping** (verified to 100% parity against `teamStats[].pim` on `U18T5002`, `U18T5003`, `U18T5004`, `U18T5005`, `U18T5013`, `U18T5016`, `U18T5041`):
  1. If `duration.description` matches `/(\d+)\s*min/i`, use that integer (`Major` `"5 min"` → `5`, `Match` `"5 min"` → `5`, `Misconduct` `"10 min"` → `10`).
  2. Otherwise map `duration.name` (case-insensitive): `minor` → `2`, `double minor` → `4`, `major` → `5`, `match` → `5`, `misconduct` / `game misconduct` / `gross misconduct` → `10` (fallback `2` if unrecognized).
- **Scraper Integration (`src/lib/scraper/spordle-api-scraper.ts`)**:
  - Add strict Zod schemas (`SpordleBoxscoreParticipantSchema`, `SpordleBoxscoreGoalSchema`, `SpordleBoxscorePenaltySchema`, `SpordleGameBoxscoreSchema`) and a pure mapper `mapSpordleGameBoxscore(boxscore, homeTeamId, awayTeamId)` producing `{ homePlayerStats, awayPlayerStats, periodScores?, scoring? }`.
  - Format `gameTime` cleanly (`period`: `"1"` → `"1st"`, `"2"` → `"2nd"`, `"3"` → `"3rd"`, `"OT"` → `"OT"`; `time`: `MM:SS` zero-padded from `minutes`/`seconds`).
  - Normalize player names into clean title case or preserve readable casing alongside `#<number>`, and handle `isBenchPenalty: true` / `participant: null` as a dedicated `"Bench"` team entry without breaking skater rows.
  - **Minimal API overhead**: Only fetch `/boxscore` for completed or live games (`status !== "scheduled"`), and reuse cached `homePlayerStats` / `awayPlayerStats` (and `scoring` / `periodScores`) from `options.previousSnapshot` whenever a completed game's `updatedAt` is unchanged. Execute uncached fetches via `runWithConcurrency` (concurrency 4) with non-fatal `try/catch` per game so a single transient error or `403`/`404` never aborts a tournament sync.
  - **Fixture support (`src/lib/store/tournament-store.ts`)**: Also populate `homePlayerStats` and `awayPlayerStats` on `candy-cane-preview` games (including both named and jersey-only players) so `?debug=99` works offline and in automated tests without live API calls.

### 5. Adaptive UI Architecture (Desktop Web, iOS HIG, Material 3)
- **Modular components** (avoiding further growth of the 2,500-line `TournamentApp.tsx`):
  1. `src/components/PlayerStatsView.tsx` — Tournament Player Stats & Points Awarded page:
     - Top `"Debug 99 · Player Stats"` ribbon with tournament summary metrics (Active Players, Goals, Assists, Points Awarded, Total PIM) and an `Exit Debug 99` button.
     - Filter bar: search input (jersey/name/team), Group dropdown, Team dropdown, Phase toggle (`All games` / `Round robin`), and sort selector/headers (`PTS`, `G`, `A`, `PIM`, `GP`).
     - Desktop Web: clean tabular leaderboard matching `#f5f5f0` cards, `tabular-nums`, sticky header, subtle highlight for players on the user's pinned team (`#fbf89b`).
     - Mobile (iOS HIG / Material 3): responsive compact table/card list matching the platform surface tokens (`bg-white rounded-[16px]` for iOS, `bg-[#f4f4ef] rounded-[20px]` for M3) with horizontally aligned `G / A / PTS / PIM` figures.
     - Graceful empty state when `players.length === 0` (distinct messaging for "No player stats in snapshot yet" vs. "No players match current filters").
  2. `src/components/GamePlayerStatsSection.tsx` — Per-game team player stats section rendered inside `renderGameDetailContent` **only when `playerStatsDebugEnabled` is `true`**:
     - Section header `"Player stats · Points & Penalties"` with a subtle `"Debug 99"` pill.
     - Home Team and Away Team cards (or segmented team toggle on narrow mobile with both teams accessible), each containing:
       - Compact table of players who recorded points or penalties in that game (`Player | G | A | PTS | PIM`), sorted by `PTS DESC → G DESC → PIM DESC → jersey ASC`.
       - Itemized `"Penalties awarded"` sub-list per team showing `Period · Time`, player label, infraction, and minutes (e.g., `2nd · 07:12 · #14 Alex Chen · Tripping (2m)`).
     - Graceful empty state when a game has no `homePlayerStats` / `awayPlayerStats` yet.
- **Navigation integration (`src/components/TournamentApp.tsx`)**:
  - **Desktop Web**: When `playerStatsDebugEnabled` is `true`, show a compact segmented view switch in the black top bar (`Standings` | `Player stats`) with a subtle `#ffce29` `"Debug 99"` indicator; when `Player stats` is selected, render `<PlayerStatsView />` in the main container instead of the 2-column Standings grid.
  - **Mobile (iOS HIG & Material 3)**: Extend `MobileTab` with `"players"` and render a 4-column bottom navigation bar (`grid-cols-4`: `My team`, `Standings`, `Games`, `Players`) **only** when `playerStatsDebugEnabled` is `true` (preserving the exact `grid-cols-3` bar for all normal and `?debug=1` users).

## Risks / Trade-offs

- **Games Played (`GP`) Scope (`/boxscore` vs. `/lineups`)** → *Trade-off*: Hydrating `/api/sp/games/{spordleGameId}/boxscore` requires only 1 compact call per completed/live game and captures every player who recorded a goal, assist, or penalty (with 0 extra calls on unchanged polls). Players who dressed in a game with `0 G, 0 A, 0 PIM` are not listed in `/boxscore`, so `GP` in the leaderboard reflects games with recorded stat events unless `/lineups` is later added. We document this cleanly in the Debug 99 UI footnote and can layer optional `/lineups` roster hydration later without schema changes.
- **Minor Hockey Privacy (Player Names vs. Jersey Numbers)** → *Mitigation*: Spordle `/boxscore` returns `fullName` and `number` for public PCAHA schedules, while `playerName` remains optional in our types; `formatPlayerDisplayLabel` renders `#<jersey> <name>` when present and falls back cleanly to `#<jersey>` when anonymized.
- **Snapshot Size Growth & Initial Sync Latency** → *Mitigation*: Fetch `/boxscore` only for completed/live games with concurrency 4, reuse cached per-game player stats across unchanged completed games (`updatedAt`), and store compact per-game stat rows, keeping a 44-game tournament snapshot well under ~150 KB and initial hydration around ~1.5–2s.
- **Client Bundle / `TournamentApp.tsx` Complexity** → *Mitigation*: Extract `PlayerStatsView.tsx` and `GamePlayerStatsSection.tsx` as standalone components so `TournamentApp.tsx` only adds minimal state and navigation wiring.
