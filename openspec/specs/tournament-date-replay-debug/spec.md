# Tournament Date Replay Debug

## Purpose

Provides an opt-in debug date-replay mode that steps backward and forward across tournament days to recompute standings, tie-breakers, clinching scenarios, day-over-day deltas, and per-team calculation audits for backtesting tournament rules.

## Requirements

### Requirement: Opt-in debug date-replay activation
The system SHALL keep the date-replay debug controls hidden by default for regular tournament spectators and SHALL allow activating debug mode via a `?debug=1` URL query parameter or an in-app debug toggle.

#### Scenario: Regular visitor opens the app without debug enabled
- **WHEN** a participant opens the app normally without `?debug=1` and without enabling the debug toggle
- **THEN** the standings, schedule, and team views render normally with no debug bar visible.

#### Scenario: Operator activates debug mode via URL parameter or toggle
- **WHEN** a user visits `/?debug=1` or enables Debug Replay in the team/style settings modal
- **THEN** the date-replay debug bar appears across Desktop Web, iOS HIG, and Material 3 views with previous-day, next-day, day-selector, and reset-to-live controls.

### Requirement: Chronological tournament day stepping and as-of-date projection
The system SHALL extract distinct tournament dates in chronological order and recompute all group standings, tie-breakers, clinching callouts, remaining-game scenarios, and playoff projections using only games played on or before the selected replay date while displaying later games as scheduled.

#### Scenario: Stepping backward from Sunday to Friday in the Gold Classic
- **WHEN** a user selects `Fri 13` in the Gold Classic (`202755`) date-replay bar
- **THEN** only games from `Wed 11`, `Thu 12`, and `Fri 13` are counted as completed, games on `Sat 14` and `Sun 15` appear as upcoming/scheduled with scores masked, group standings reflect standings as of Friday night, and `"What the last game means"` scenarios appear for teams with Saturday round-robin games remaining.

#### Scenario: Stepping forward to Sunday or resetting to Live
- **WHEN** the user steps forward to `Sun 15` or clicks `Live`
- **THEN** all completed round-robin and playoff games are included and standings return to the full final tournament state.

### Requirement: Day-over-day rank and points deltas
The system SHALL compare each team's standings on the selected replay date against the immediately preceding tournament day and display rank movement (`▲` / `▼`), points gained (`+PTS`), and games played delta (`+GP`) inside debug mode.

#### Scenario: Viewing standings progression from Thursday to Friday
- **WHEN** the user steps from `Thu 12` to `Fri 13` and a team wins a Friday game to climb from 3rd to 1st
- **THEN** the team's standings row displays a `▲2` rank indicator and `+PTS` delta reflecting the exact change since `Thu 12`.

### Requirement: Tier 1 Sportsmanship Point backtest modes
When replaying a tournament whose source provides only cumulative tournament-end Sportsmanship Points (Tier 1 public scrape without per-game penalty sheets) and the tournament's sportsmanship point rule is enabled, the system SHALL allow switching between `Prorated / Capped`, `Game Points Only (0 SP)`, and `Full SP (+1/game)` backtest modes and SHALL mark teams with partial cumulative SP as estimated; when per-game Tier 2 penalties exist, exact per-game SP SHALL be used automatically. When the active tournament's sportsmanship point rule is excluded, the system SHALL bypass SP proration, omit `Est. SP` indicators, and hide or disable the debug SP backtest mode selector.

#### Scenario: Backtesting pure game points and Goal Average on Gold Classic
- **WHEN** the user selects `Game Points Only (0 SP)` while replaying `Fri 13` on Gold Classic (`202755`)
- **THEN** every team's `SP` is set to `0` and `PTS` reflects strictly `W×2 + T×1 + L×0` so the operator can independently verify Win/Tie/Loss points, `+6`-capped Goal Average, and Head-to-Head tie-breakers.

#### Scenario: Replaying a tournament with partial cumulative Tier 1 SP
- **WHEN** the user selects `Prorated / Capped` on `Thu 12` for a Tier 1 dataset where a team earned `2` SP across `4` total games
- **THEN** the standings row caps SP at games played through `Thu 12` and displays an `"Est. SP"` badge indicating that exact per-game penalty dates are unavailable in public Tier 1 data.

#### Scenario: Debug date replay while sportsmanship point rule is excluded
- **WHEN** debug date replay is active on a tournament whose sportsmanship point rule has been toggled off
- **THEN** `projectSnapshotAsOfDate` does not mark any team as `Est. SP`, the debug bar hides the `SP: Prorated | 0 SP | Full SP` selector (showing that SP is excluded), and day-over-day rank/point deltas reflect pure game-points standings.

### Requirement: Per-team calculation audit breakdown
In debug replay mode, the system SHALL provide an expandable per-team calculation audit panel displaying the exact formula verification (`W×2 + T×1 + SP×1 = PTS` when SP is included, or `W×2 + T×1 = PTS` when SP is excluded), raw vs. `+6`-capped `GF`/`GA` per game included through the replay date, resulting `Goal Avg`, and tie-breaker step applied.

#### Scenario: Auditing a team's +6 Goal Average cap on a blowout game
- **WHEN** the operator opens the calculation audit for a team that won a game `10–1` on or before the selected replay date
- **THEN** the audit breakdown lists that game as raw `10–1`, capped `7–1` (`+6 cap applied`), and shows the exact numerator and denominator producing the displayed `Goal Avg`.

#### Scenario: Auditing a team's points when sportsmanship points are excluded
- **WHEN** the operator opens the calculation audit modal while sportsmanship points are excluded for the active tournament
- **THEN** the Points Formula displays `W×2 + T×1 = PTS` without an SP term, the formula caption states that the sportsmanship point rule is excluded, and the per-game breakdown omits the SP column.
