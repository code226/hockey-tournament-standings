# Delta Spec: Tournament Date Replay Debug

## MODIFIED Requirements

### Requirement: Tier 1 Sportsmanship Point backtest modes
When replaying a tournament whose source provides only cumulative tournament-end Sportsmanship Points (Tier 1 public scrape without per-game penalty sheets) **and the tournament's sportsmanship point rule is enabled**, the system SHALL allow switching between `Prorated / Capped`, `Game Points Only (0 SP)`, and `Full SP (+1/game)` backtest modes and SHALL mark teams with partial cumulative SP as estimated; when per-game Tier 2 penalties exist, exact per-game SP SHALL be used automatically. **When the active tournament's sportsmanship point rule is excluded, the system SHALL bypass SP proration, omit `Est. SP` indicators, and hide or disable the debug SP backtest mode selector.**

#### Scenario: Debug date replay while sportsmanship point rule is excluded
- **WHEN** debug date replay is active on a tournament whose sportsmanship point rule has been toggled off
- **THEN** `projectSnapshotAsOfDate` does not mark any team as `Est. SP`, the debug bar hides the `SP: Prorated | 0 SP | Full SP` selector (showing that SP is excluded), and day-over-day rank/point deltas reflect pure game-points standings.

### Requirement: Per-team calculation audit breakdown
In debug replay mode, the system SHALL provide an expandable per-team calculation audit panel displaying the exact formula verification (`W×2 + T×1 + SP×1 = PTS` when SP is included, or `W×2 + T×1 = PTS` when SP is excluded), raw vs. `+6`-capped `GF`/`GA` per game included through the replay date, resulting `Goal Avg`, and tie-breaker step applied.

#### Scenario: Auditing a team's points when sportsmanship points are excluded
- **WHEN** the operator opens the calculation audit modal while sportsmanship points are excluded for the active tournament
- **THEN** the Points Formula displays `W×2 + T×1 = PTS` without an SP term, the formula caption states that the sportsmanship point rule is excluded, and the per-game breakdown omits the SP column (or marks SP as excluded).
