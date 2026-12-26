# Debug Player Stats (`?debug=99`)

## Purpose

Provides an opt-in `?debug=99` debug feature flag that unlocks a dedicated Tournament Player Stats & Points Awarded page and adds per-game Home/Away player points and penalties sections to existing Game Detail views across Desktop Web, iOS HIG, and Material 3, while remaining completely hidden for normal spectators and `?debug=1` date-replay users.

## Requirements

### Requirement: Opt-in `?debug=99` feature flag activation and isolation
The system SHALL gate both the Tournament Player Stats page and the per-game player stats section strictly behind the `?debug=99` debug feature flag, persisted in browser `sessionStorage` (`hts_debug_player_stats`) with an explicit exit control, and SHALL keep it isolated from normal visitor views and `?debug=1` date-replay mode.

#### Scenario: Regular visitor opens the app without `?debug=99`
- **WHEN** a user opens the app without `?debug=99` and without an active `hts_debug_player_stats` session flag
- **THEN** no Player Stats navigation entry/tab appears, opening any Game Detail modal or page omits the per-game player stats section, and server-rendered markup hydrates with zero hydration warnings.

#### Scenario: Operator opens `/?debug=1` date-replay mode
- **WHEN** a user visits `/?debug=1` (and does not have `?debug=99` active)
- **THEN** the Date Replay bar renders as before, while both the Tournament Player Stats page/tab and the per-game player stats section remain hidden.

#### Scenario: Operator activates `/?debug=99`
- **WHEN** a user visits `/?debug=99`
- **THEN** `hts_debug_player_stats` is saved to `sessionStorage`, the Tournament Player Stats page/tab and the per-game player stats section become available across Desktop Web, iOS HIG, and Material 3, and `?debug=1` date replay is NOT automatically activated unless separately enabled.

#### Scenario: Operator exits `debug=99` mode
- **WHEN** a user clicks the `Exit Debug 99` control while `?debug=99` is active
- **THEN** `hts_debug_player_stats` is cleared from `sessionStorage`, any open Player Stats page returns cleanly to the standard view (`Standings` on Desktop Web or `My team` / `Standings` on Mobile), and the per-game player stats section is hidden again.

### Requirement: Tournament Player Stats and Points Awarded page
When `?debug=99` is active, the system SHALL provide a dedicated Tournament Player Stats page across Desktop Web, iOS HIG, and Material 3 showing aggregated player statistics and points awarded across the active tournament (`GP`, `G`, `A`, `PTS`, `PIM`), with team/group/phase filters, search, and column sorting.

#### Scenario: Viewing the tournament player stats leaderboard across platforms
- **WHEN** `?debug=99` is active and the user selects `Player stats` in the Desktop Web top navigation or the `Players` bottom tab on iOS HIG / Material 3
- **THEN** the page displays a `"Debug 99"` banner with an exit action, summary totals (players with stats, total goals, total assists, total points awarded, total PIM), and a ranked player leaderboard showing Rank, Player, Team, `GP`, `G`, `A`, `PTS`, and `PIM` sorted by `PTS` descending by default.

#### Scenario: Filtering and sorting tournament player stats
- **WHEN** the user filters the Tournament Player Stats page by a specific team, group, tournament phase (`All games` vs. `Round robin`), or search query, or clicks a sortable metric header (`PTS`, `G`, `A`, `PIM`, `GP`)
- **THEN** the table updates immediately in memory to show only matching players sorted by the selected metric with deterministic tie-breaking.

#### Scenario: Viewing a tournament snapshot with no per-player data yet
- **WHEN** `?debug=99` is active on a tournament whose cached snapshot does not yet include per-game player stats
- **THEN** the Tournament Player Stats page renders a clear, non-error empty state explaining that player-level boxscore stats are not yet available for this tournament and preserving normal tournament switching and navigation.

### Requirement: Per-game team player stats for points and penalties
When `?debug=99` is active and a user opens any existing Game Detail view or modal, the system SHALL render a **Player stats (Points & Penalties)** section organized by Home team and Away team showing every player with points or penalties awarded during that game.

#### Scenario: Inspecting a completed or live game with player points and penalties
- **WHEN** `?debug=99` is active and the user opens a game containing per-player stats for Home and Away teams
- **THEN** the Game Detail view displays separate Home and Away team player stats blocks listing each player's `G`, `A`, `PTS`, and `PIM` alongside itemized penalties awarded during the game (period, time, infraction, and minutes), in addition to the existing team-level Penalties/Sportsmanship and Scoring sections.

#### Scenario: Inspecting a game with no player-level boxscore data yet under `?debug=99`
- **WHEN** `?debug=99` is active and the user opens a scheduled game or a completed game without per-player stats in the snapshot
- **THEN** the per-game player stats section displays a concise fallback message (e.g., `"Player-level points and penalties are not available for this game yet."`) without breaking the scoreboard or team-level penalties card.

#### Scenario: Inspecting a game when `?debug=99` is inactive
- **WHEN** `?debug=99` is inactive (normal mode or `?debug=1` only) and the user opens any Game Detail view or modal
- **THEN** the per-game player stats section is not rendered.

### Requirement: Player identity formatting and privacy-safe fallback
The system SHALL display each player using their jersey number and player name when both are available (`#<jersey> <playerName>`), and SHALL gracefully fall back to jersey number alone (`#<jersey>`) when player names are omitted or anonymized in upstream data.

#### Scenario: Player record includes jersey number and name
- **WHEN** a player stat record has `jerseyNumber: "14"` and `playerName: "Alex Chen"`
- **THEN** the UI renders `#14 Alex Chen` in both the Tournament Player Stats page and the per-game team player stats section.

#### Scenario: Player record includes jersey number only
- **WHEN** a player stat record has `jerseyNumber: "14"` and `playerName` is undefined or empty
- **THEN** the UI renders `#14` cleanly without placeholder strings such as `"Unknown"` or `"N/A"`.

### Requirement: Deterministic player stats aggregation and replay compatibility
The system SHALL aggregate tournament player stats deterministically from per-game team player records (`PTS = G + A`, summing `G`, `A`, `PTS`, `PIM`, and distinct games played `GP` per `(teamId, playerKey)`) with deterministic tie-breaking (`PTS DESC`, `G DESC`, `A DESC`, `PIM ASC`, player label `ASC`), and SHALL mask `homePlayerStats` and `awayPlayerStats` on future unplayed games when date replay is also active.

#### Scenario: Aggregating a player across multiple games on the same team
- **WHEN** Player `#14` on Team A records `1 G, 2 A, 2 PIM` in Game 1 and `2 G, 0 A, 4 PIM` in Game 2
- **THEN** the tournament leaderboard lists Player `#14` once for Team A with `GP = 2`, `G = 3`, `A = 2`, `PTS = 5`, and `PIM = 6`.

#### Scenario: Replaying an earlier tournament day while `?debug=99` is also active
- **WHEN** both date replay and `?debug=99` are active and the operator steps back to an earlier tournament day
- **THEN** `projectSnapshotAsOfDate` strips `homePlayerStats` and `awayPlayerStats` from games scheduled after the cutoff date so both the Tournament Player Stats page and masked future Game Detail pages reflect only games played on or before the cutoff date.
