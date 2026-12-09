## ADDED Requirements

### Requirement: Tournament Rules PDF Ingestion and Validation
The system SHALL allow Tournament Directors to upload a tournament rules PDF document (such as the 2026 U18C Gold Classic or Candy Cane Tournament rules PDF) and extract structured rules parameters into a versioned `TournamentRuleSet` configuration that MUST be reviewed and confirmed by an administrator before activation.

#### Scenario: Ingest U18C Gold Classic Rules PDF
- **WHEN** an administrator uploads the `2026-U18C-Gold-Classic-Tournament-Rules-.pdf` document for a tournament
- **THEN** the parser extracts points (`Win=2, Tie=1, Loss=0`), Sportsmanship Point rules (`maxPim=12`, zero Major/Misconduct/Game Misconduct/Gross Misconduct/Match penalties), Mercy Rule thresholds (`lead >= 6` running time, `lead <= 5` stop time resumes), Round-Robin period lengths (`15 / 20 / 20`), 2-team and 3+-team tie-breaker orders, Goal Average cap (`+6` per game), and Semi-Final/Medal reseeding rules into a draft JSON profile
- **AND** the system presents the extracted fields alongside the source PDF excerpts for administrator confirmation prior to activation.

#### Scenario: Missing or ambiguous field in uploaded PDF
- **WHEN** an uploaded tournament rules PDF omits or ambiguously formats a required parameter (such as division-specific PIM limit)
- **THEN** the system flags the incomplete field as requiring manual input and prevents activating the rule set until all required fields pass schema validation.

### Requirement: Division-Configurable Sportsmanship Point and Standings Mode
The system SHALL support per-division overrides within a tournament rule set, including division-specific Sportsmanship Point PIM thresholds and a `standingsMode` setting (`competitive` or `festival`) so tournaments like the Candy Cane Tournament can accommodate initiation divisions (U7/U9) alongside competitive divisions.

#### Scenario: Competitive division with Sportsmanship Points enabled
- **WHEN** a division is configured with `standingsMode = "competitive"` and `sportsmanship.maxPim = 12`
- **THEN** the standings engine evaluates each completed round-robin game for Sportsmanship Point eligibility and displays full points, goal average, and tie-breaker columns.

#### Scenario: Festival or jamboree division without competitive standings
- **WHEN** a division (such as U7 Initiation in the Candy Cane Tournament) is configured with `standingsMode = "festival"`
- **THEN** the participant UI displays team schedules, arena/rink assignments, jersey reminders, and tournament announcements while hiding competitive standings rankings and scores.

### Requirement: Mercy Rule and Discipline Policy Modeling
The system SHALL store Mercy Rule parameters (goal differential threshold for running time, resume stop-time threshold, and running-time minor penalty duration) and tournament suspension policies (Match, Gross Misconduct, and second Game Misconduct tracking) and surface active alerts to Tournament Directors and game views.

#### Scenario: Automatic suspension watchlist flag from game report
- **WHEN** a synchronized game report records a `Match` penalty, a `Gross Misconduct`, or a player's or team official's second `Game Misconduct` in the tournament
- **THEN** the rules engine flags the affected participant (or entire team for a second team official Game Misconduct) on the Tournament Director Suspension Watchlist with the game ID and rule citation.

#### Scenario: Mercy rule indicator on live or completed game
- **WHEN** a game's live or final goal differential reaches or exceeds the configured Mercy Rule threshold (`>= 6` goals)
- **THEN** the game card indicates that Mercy Rule running-time conditions were triggered and notes the `+6` goal differential cap applied to Goal Average calculations.
