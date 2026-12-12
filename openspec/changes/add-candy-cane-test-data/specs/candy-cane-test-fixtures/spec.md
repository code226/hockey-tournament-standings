# Spec Delta

## Purpose

Provides deterministic 4-day Candy Cane Tournament test datasets (U9 competitive with full rules edge cases and U7 festival mode), structured event hub metadata, and environment-gated visibility for pre-launch verification ahead of December 19.

## ADDED Requirements

### Requirement: Multi-day Candy Cane U9 competitive test dataset
The system SHALL expose a deterministic 4-day (`Sat 19`, `Sun 20`, `Mon 21`, `Tue 22`) Candy Cane U9 test dataset spanning 4 groups (`Group A` through `Group D`, 16 teams) with realistic rink assignments, Tier 2 period scores, jersey-number scoring events, and per-game penalty logs.

#### Scenario: Loading the Candy Cane U9 test dataset via API or UI
- **WHEN** a user selects the Candy Cane U9 test dataset in the tournament selector or requests its tournament API route
- **THEN** the response returns 4 groups of 4 teams with games distributed across `Sat 19`, `Sun 20`, `Mon 21`, and `Tue 22`, including live, completed, and scheduled round-robin and playoff games.

### Requirement: Rules edge-case coverage across test groups
The Candy Cane U9 test dataset SHALL deterministically exercise every critical tournament rule so operators can verify calculations end-to-end: live rank projection and Head-to-Head final-game scenarios (Group A), `+6` Mercy Rule blowout capping and 3-way Goal Average tie-breaking (Group B), Misconduct Sportsmanship Point disqualification under the PIM limit and pending Coin Toss tie detection (Group C), and Semi-Final/Medal bracket reseeding (Group D and playoffs).

#### Scenario: Verifying Misconduct SP disqualification and pending Coin Toss in Group C
- **WHEN** the standings engine evaluates Group C of the Candy Cane U9 test dataset
- **THEN** a team that incurred a Misconduct penalty while remaining at or below the PIM limit receives `0` Sportsmanship Points for that game, and two teams equal through Fewest PIM are flagged as `Coin toss pending`.

#### Scenario: Verifying +6 Goal Average cap and 3-way tie in Group B
- **WHEN** the standings engine evaluates Group B of the Candy Cane U9 test dataset
- **THEN** a blowout game exceeding a 6-goal margin is capped at `+6` in Goal Average calculation, and three teams tied in total points are ordered strictly by Capped Goal Average rather than Head-to-Head.

### Requirement: Candy Cane U7 festival mode test dataset
The system SHALL expose a Candy Cane U7 test dataset configured with `standingsMode: "festival"` so operators can verify schedule-first initiation presentation without competitive standings or points.

#### Scenario: Viewing the Candy Cane U7 festival dataset in the UI
- **WHEN** a user selects the Candy Cane U7 festival test dataset
- **THEN** the UI displays team schedules, rink assignments, and Candy Cane tournament hub announcements while hiding competitive rank numbers, points totals, and tie-break tables.

### Requirement: Candy Cane event hub metadata
The Candy Cane test datasets SHALL include structured event hub metadata covering host venues (with map links), tournament announcements, and quick links (Online 50/50, Raffle/Silent Auction info, Rules, and Contact Committee) surfaced cleanly in the participant UI.

#### Scenario: Inspecting Candy Cane venues and announcements
- **WHEN** a participant views the Candy Cane event info section for a Candy Cane dataset
- **THEN** the UI displays the host arena cards, tournament announcements, and active external event links.

### Requirement: Safe isolation and production cutover toggle
The system SHALL keep test datasets isolated from scraped live schedule files (`data/schedule-203665.json`) and SHALL support hiding test datasets from the tournament list when `ENABLE_TEST_TOURNAMENTS=false` is configured.

#### Scenario: Disabling test datasets for December 19 launch
- **WHEN** `ENABLE_TEST_TOURNAMENTS` is set to `"false"` and a client queries `GET /api/tournaments`
- **THEN** synthetic Candy Cane test datasets are omitted from the tournament selector while real scraped schedules (such as `203665` and `202755`) remain available.
