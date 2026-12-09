## ADDED Requirements

### Requirement: Round-Robin Points and Sportsmanship Point Calculation
The system SHALL automatically calculate round-robin standings for every competitive division and group using the active tournament rule set: awarding `2` points for a Win, `1` point for a Tie, `0` points for a Loss, and `+1` Sportsmanship Point per completed game when the team meets both the division PIM limit and the zero disqualifying penalty requirement.

#### Scenario: Team wins cleanly within Sportsmanship PIM limit
- **WHEN** a U18C team wins a round-robin game `4-2`, accumulates `8` total PIMs (at or below the `12` PIM limit), and incurs no Major, Misconduct, Game Misconduct, Gross Misconduct, or Match penalties
- **THEN** the engine awards `2` Win points and `1` Sportsmanship Point (`3` total points for the game) and increments `GP=1, W=1, SP=1, PTS=3`.

#### Scenario: Team stays under PIM limit but receives a Misconduct penalty
- **WHEN** a U18C team ties a round-robin game `2-2` with `10` total PIMs consisting of a `10-minute Misconduct` penalty
- **THEN** the engine awards `1` Tie point and `0` Sportsmanship Points because a Misconduct penalty disqualifies Sportsmanship Point eligibility regardless of total PIMs.

#### Scenario: Unofficial game without finalized penalty sheet
- **WHEN** a game has a final score reported (`unofficial_final`) but the full penalty sheet has not yet been locked in Spordle Play
- **THEN** the system clearly flags the game's Sportsmanship Point as provisional (`pending gamesheet`) so participants understand the ranking may update once finalized.

### Requirement: Capped Goal Average Calculation
The system SHALL compute each team's Goal Average using the official formula `CappedGF / (CappedGF + CappedGA)` where every round-robin game's goal differential is capped at the configured maximum (`+6` goals per game), rounded to three decimal places (e.g., `0.600`), while also preserving raw `GF` and `GA` for display.

#### Scenario: Standard game within +6 goal differential
- **WHEN** a team finishes a round-robin game with `6` goals for and `4` goals against
- **THEN** the engine computes `6 / (6 + 4) = 0.600` Goal Average.

#### Scenario: Blowout game exceeding +6 goal differential cap
- **WHEN** Team A defeats Team B `10-1` in a round-robin game under a `+6` maximum goal differential rule
- **THEN** the engine caps Team A's credited goals for that game at `7` (`1 + 6`) and Team B's credited goals against at `7` when calculating Goal Average, while still displaying the actual `10-1` score on the game card.

### Requirement: Deterministic Two-Team and Multi-Team Tie-Breaking with Audit Trail
The system SHALL resolve tied round-robin teams using the rule set's distinct 2-team and 3+-team tie-breaking hierarchies and MUST attach a human-readable `tieBreakReason` explanation to every affected standings row.

#### Scenario: Two teams tied in total points
- **WHEN** exactly two teams finish with equal total points in a group
- **THEN** the engine evaluates criteria strictly in order: (1) Head-to-Head result between the two teams, (2) Most Wins, (3) Best Capped Goal Average, (4) Fewest Penalty Minutes, and (5) Coin Toss (awaiting Tournament Director input if still tied)
- **AND** records the deciding criterion (e.g., `"Won Head-to-Head vs. Burnaby U18C1 (3-1)"`) on the standings row.

#### Scenario: Three or more teams tied in total points
- **WHEN** three or more teams finish with equal total points in a group
- **THEN** the engine skips Head-to-Head and Most Wins and evaluates criteria strictly in order: (1) Best Capped Goal Average, (2) Fewest Penalty Minutes, and (3) Coin Toss
- **AND** records the deciding criterion (e.g., `"3-way tie broken by Goal Avg (0.643)"`) on each affected row.

#### Scenario: Unresolved tie awaiting Coin Toss
- **WHEN** tied teams remain completely equal through Fewest Penalty Minutes
- **THEN** the engine marks those teams as `TIE_PENDING_COIN_TOSS`, displays a clear "Coin Toss Pending" indicator in the UI, and locks automatic playoff seeding for the affected slot until a Tournament Director records the Coin Toss winner.

### Requirement: Playoff Seeding, Reseeding, and Home Team Designation
The system SHALL automatically project and update Semi-Final and Medal brackets (Gold Medal Final and Bronze Medal Game) from round-robin group winners, applying 1st vs. 4th and 2nd vs. 3rd pairings, reseeding Semi-Final winners (1st/2nd) and losers (3rd/4th), and designating the higher Round-Robin seed as Home Team in both Semi-Finals and Medal games.

#### Scenario: Reseeding Medal Games with Home Team designation
- **WHEN** Seed #4 upsets Seed #1 in Semi-Final A and Seed #2 defeats Seed #3 in Semi-Final B
- **THEN** the Gold Medal Final pairs Seed #2 vs. Seed #4 with Seed #2 designated as Home Team (higher Round-Robin seed), and the Bronze Medal Game pairs Seed #1 vs. Seed #3 with Seed #1 designated as Home Team.

### Requirement: Live Rank Projection and Clinching Scenario Calculation
The system SHALL evaluate remaining round-robin games in a group to compute: (1) mathematical group-clinching notices (e.g., `"Rockets have clinched the group and advance to the semi-finals."`), (2) live in-game standing projections (`"If the live game ends as it stands, Comets move to 2nd."`), and (3) per-team **"What the last game means"** outcome scenarios covering `Win or tie`, `Loss, plus sportsmanship point`, and `Loss, no sportsmanship point` under the active tie-breaking rules.

#### Scenario: Computing final-game scenarios with Sportsmanship Point and Head-to-Head tie-break
- **WHEN** `Comets` enter their final round-robin game with `4 PTS` trailing `Hawks` (`5 PTS`, 3 GP, whom Comets defeated head-to-head)
- **THEN** the scenario engine outputs: `Win or tie -> Finish 2nd`, `Loss, plus sportsmanship point -> 2nd on head-to-head`, and `Loss, no sportsmanship point -> 3rd or 4th`, and flags `Rockets` (`8 PTS`) as having clinched the group.
