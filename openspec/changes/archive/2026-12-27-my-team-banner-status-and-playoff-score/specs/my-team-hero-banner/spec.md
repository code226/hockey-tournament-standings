# My Team Hero Banner Status & Playoff Score

## Purpose

Ensures the My Team black hero banner and tournament views accurately reflect tournament progress before games start, during a team's first live game, after round-robin games complete, and once a team advances into Quarter-Final, Semi-Final, or Gold Medal playoff games.

## Requirements

### Requirement: Pre-start tournament and team status without premature rank
When no tournament games have started yet (all games are `scheduled` or no games exist), the system SHALL display `"Not started"` in the My Team black hero banner (and as a status indicator on Standings views), SHALL NOT display `"Current rank"` or any ordinal rank on the My Team page, SHALL NOT display `"Coin toss pending"` tie-break reasons for groups with `0` completed games, and SHALL omit `"What the last game means"` rank projections until the team has completed at least one game.

#### Scenario: Tournament has not started yet (all games scheduled)
- **WHEN** a user opens a tournament where every game has status `"scheduled"` (such as Pirates Cup U15 C `204458`)
- **THEN** the My Team black hero banner displays `"Not started"` across Desktop Web, iOS HIG, and Material 3 views, does NOT show `"Current rank"` or `"1st"`, the `"What the last game means"` card is hidden, and the Standings table displays `"Not started"` with `—` in the `#` rank column and no `"Coin toss pending"` text.

#### Scenario: Other tournament games have started, but my team has not started yet
- **WHEN** other teams in the tournament have live or completed games, but the pinned team has `0` completed games and no live game
- **THEN** the My Team black hero banner displays `"Not started"` and does NOT display `"Current rank"` or an ordinal rank.

### Requirement: First game in progress hides rank until completion
When the pinned team has `0` completed games and is currently playing its first game (`status === "live"`), the My Team black hero banner SHALL display `"In progress"` and SHALL NOT display `"Current rank"` or an ordinal rank. Once the team's first game completes (`final`, `final_ot`, or `final_so`), the My Team black hero banner SHALL display `"Current rank"` and the team's computed ordinal rank (unless overridden by a playoff banner).

#### Scenario: Team is playing its first game live
- **WHEN** the pinned team has `0` completed games and its first game has `status === "live"`
- **THEN** the My Team black hero banner displays `"In progress"` with a live indicator, omits `"Current rank"` and any ordinal rank, and suppresses pre-Game-1 live rank movement messages.

#### Scenario: Team finishes its first game
- **WHEN** the pinned team completes its first round-robin game (`gp >= 1`) and has no active or completed Quarter-Final, Semi-Final, or Gold Medal game
- **THEN** the My Team black hero banner displays `"Current rank"` with the team's computed ordinal rank (e.g. `1st`, `2nd`), `Points`, `Record`, and `Goal avg`.

### Requirement: Playoff score black banner for Quarter-Final, Semi-Final, and Gold Medal games
When the pinned team has an active (`live`) or completed (`final`, `final_ot`, or `final_so`) Quarter-Final, Semi-Final, or Gold Medal / Championship game, the My Team black hero banner SHALL replace `"Current rank"` with that playoff game's round title, status (`Live`, `Final`, `Final/OT`, or `Final/SO`), team names, and score across Desktop Web, iOS HIG, and Material 3 views, and SHALL allow opening that game's detail view.

#### Scenario: Team played in the Gold Medal / Championship Game
- **WHEN** the pinned team played in both a Semi-Final and a Gold Medal or Championship Game (such as Coquitlam U18 C4 or Burnaby U18 C2 in `202755`, or Clearwater U15 Rec in `201544`)
- **THEN** the My Team black hero banner displays the Gold Medal / Championship Game score, round title, team names, and final status instead of `"Current rank"`, and clicking the game details action opens that game's detail view.

#### Scenario: Team reached Semi-Final or Quarter-Final only
- **WHEN** the pinned team played in a Quarter-Final or Semi-Final (and did not play in a Gold Medal / Championship Game, even if they later played a Bronze Medal game)
- **THEN** the My Team black hero banner displays the highest eligible round achieved (`Semi-Final` over `Quarter-Final`) with its score and status instead of `"Current rank"`.

#### Scenario: Team has a live Quarter-Final, Semi-Final, or Gold Medal game
- **WHEN** the pinned team is currently playing a `live` Quarter-Final, Semi-Final, or Gold Medal game (even if an earlier playoff round is already final)
- **THEN** the My Team black hero banner prioritizes and displays the live playoff game's score with a `"Live"` status badge instead of `"Current rank"`.

#### Scenario: Team did not reach Quarter-Final, Semi-Final, or Gold Medal games
- **WHEN** the pinned team completed round-robin games and has no active or completed Quarter-Final, Semi-Final, or Gold Medal game
- **THEN** the My Team black hero banner continues to display `"Current rank"` and the team's ordinal rank.

#### Scenario: Date-replay prior to playoff day does not leak future playoff scores
- **WHEN** `?debug=1` date-replay is set to a round-robin day before playoffs occur (masking future playoff games as `"scheduled"` with `null` scores)
- **THEN** the My Team black hero banner displays the team's round-robin `"Current rank"` (or `"Not started"` if `0` games completed on that replay day) and does NOT display unplayed future playoff games as scores.
