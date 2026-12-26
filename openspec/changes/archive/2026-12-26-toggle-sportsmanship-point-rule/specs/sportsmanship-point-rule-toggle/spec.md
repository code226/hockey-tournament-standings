# Sportsmanship Point Rule Toggle

## Purpose

Allows users to interactively include or exclude the sportsmanship point (`+1 SP`) rule on a per-tournament basis in the client UI, recalculating standings, rankings, tie-breakers, clinching thresholds, and remaining-game scenarios immediately while cleanly hiding SP columns and SP-specific copy when excluded.

## Requirements

### Requirement: Per-tournament interactive Sportsmanship Point toggle
The system SHALL provide an accessible in-app toggle control across Desktop Web, iOS HIG, and Material 3 views that lets users include or exclude the sportsmanship point rule for the currently selected tournament, persisting the preference per tournament `scheduleId` in browser `localStorage` and defaulting to included (`true`) for all existing tournaments (`202755`, `201544`, `204458`, `candy-cane-preview`) when no preference is stored.

#### Scenario: First-time visitor opens any existing tournament
- **WHEN** a user opens `202755`, `201544`, `204458`, or `candy-cane-preview` with no saved client preference
- **THEN** the sportsmanship point toggle defaults to enabled (included), standings include sportsmanship points, and server-rendered markup hydrates with zero hydration warnings.

#### Scenario: User excludes sportsmanship points for one tournament and switches tournaments
- **WHEN** the user toggles sportsmanship points off while viewing CMHA Gold Classic (`202755`) and then switches to Abbotsford U15 Rec (`201544`)
- **THEN** the excluded preference is saved for `202755`, `201544` renders with its own preference (defaulting to included), and switching back to `202755` restores the excluded state.

#### Scenario: User reloads the page after toggling sportsmanship points
- **WHEN** the user toggles sportsmanship points off for a tournament and reloads the browser page
- **THEN** the saved `localStorage` preference for that `scheduleId` is restored on mount and standings recalculate with sportsmanship points excluded.

### Requirement: Deterministic points, rankings, clinching, and playoff recalculation
When sportsmanship points are excluded, the standings engine SHALL calculate team points strictly from game results (`W × win + T × tie + L × loss`), set each team's computed `sp` to `0` across both Tier 1 and Tier 2 snapshots, re-evaluate tie-breakers and rankings from the updated point totals, compute clinching using `maxPtsPerGame = points.win` (without SP), and update projected playoff brackets and live rank projections accordingly.

#### Scenario: Excluding sportsmanship points changes points and team order
- **WHEN** a user toggles sportsmanship points off on a tournament where Team A has `2 W, 0 T, 1 L, 3 SP` (7 PTS with SP) and Team B has `2 W, 1 T, 0 L, 0 SP` (5 PTS with SP)
- **THEN** Team A's points recalculate to `4 PTS` (`sp = 0`), Team B's points recalculate to `5 PTS` (`sp = 0`), Team B moves ahead of Team A in standings, and tie-breakers apply strictly to teams tied on the recalculated point totals.

#### Scenario: Clinching threshold recalculates without sportsmanship points
- **WHEN** sportsmanship points are excluded and a trailing team has `1` round-robin game remaining while trailing the leader by `3` points
- **THEN** `maxPtsPerGame` is `2` (win points only), so the leader is marked clinched (`3 > 1 × 2`) even though the leader would not have clinched under the `3` max-points-per-game SP rule.

### Requirement: Clean UI omission of SP column and SP-specific copy when excluded
When sportsmanship points are excluded for the active tournament, the UI SHALL cleanly hide the `SP` column and all SP-specific text across Desktop Web, iOS HIG, and Material 3 views while preserving all remaining stats (`GP`, `W`, `L`, `T`, `PTS`, `Goal avg`, `PIM`).

#### Scenario: Viewing standings tables with sportsmanship points excluded
- **WHEN** sportsmanship points are excluded on Desktop Web or Mobile (iOS HIG / Material 3)
- **THEN** the `SP` header and cells are omitted from the standings table (9 columns on Desktop Web, 7 columns on Mobile), the Hero rank card subtitle omits the SP count while keeping group name and PIM, and the standings rules footnote omits the `+1 sportsmanship point (SP)` wording and notes that sportsmanship points are excluded.

#### Scenario: Viewing game details with sportsmanship points excluded
- **WHEN** a user opens a game detail view or modal while sportsmanship points are excluded
- **THEN** the penalties section heading reads `"Penalties"` (instead of `"Penalties and sportsmanship"`), per-team rows omit SP award/on-track badges (`+1 SP earned`, `0 SP`, `SP on track`, `X SP earned`) while keeping PIM and major/misconduct details, and the footer note omits sportsmanship point eligibility criteria.

### Requirement: Accurate scenarios and round-robin summary without sportsmanship points
When sportsmanship points are excluded, `"What the last game means"` and `"Round robin summary"` cards SHALL omit sportsmanship-specific rows and SHALL display a single `"Loss"` outcome for remaining round-robin games.

#### Scenario: Viewing "What the last game means" for a team with a remaining game when SP is excluded
- **WHEN** a team has a remaining or live round-robin game and sportsmanship points are excluded
- **THEN** the scenario card displays `"Win"` / `"Tie"` (or `"Win or tie"` when identical) and a single `"Loss"` row reflecting the pure game-points finish, and does NOT display `"Loss, plus sportsmanship point"` or `"Loss, no sportsmanship point"`.

#### Scenario: Viewing "Round robin summary" for a team with completed round-robin games when SP is excluded
- **WHEN** all of a team's round-robin games are complete and sportsmanship points are excluded
- **THEN** the summary card shows `"Round-robin finish"` (and `"Tie-breaker applied"` if applicable) and omits the `"Sportsmanship points"` row.
