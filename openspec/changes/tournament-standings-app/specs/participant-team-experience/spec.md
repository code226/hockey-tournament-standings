## ADDED Requirements

### Requirement: Pinned "My Team" Hub with Live Rank Projection and Clinching Scenarios
The system SHALL allow participants (players, parents, coaches, and managers) to select and pin their team without requiring account creation, surfacing a dedicated **"My team"** screen featuring:
- A high-contrast black **"Current rank"** hero card displaying the team's ordinal rank (`1st`, `2nd`, `3rd`, ...), `Points`, `Record` (`W–L–T`), `Goal avg`, and a live projection sentence whenever the pinned team is playing (e.g., `"If the live game ends as it stands, Comets move to 2nd."`).
- A **Live or Next Game** card showing the black `Live` pill (with gold dot), period/time remaining, rink assignment (e.g., `Rink 2`), and bold matchup score.
- A **"What the last game means"** scenario card listing deterministic finishing outcomes for the pinned team's remaining round-robin game(s) across `Win or tie`, `Loss, plus sportsmanship point`, and `Loss, no sportsmanship point` (including tie-break explanations such as `"2nd on head-to-head"`).
- A compact **"Last result"** summary row (`Final`, score, day/time).

#### Scenario: Viewing live team status and clinching scenarios on My team
- **WHEN** a participant opens the `My team` tab for their pinned team (`Comets` in Group A) while a round-robin game is in progress
- **THEN** the black hero card displays current rank (`3rd`), `Points`, `Record`, `Goal avg`, and the live standing projection (`"If the live game ends as it stands, Comets move to 2nd."`), followed by the Live Game card, the `"What the last game means"` outcome rows, and the `"Last result"` card.

#### Scenario: Multi-team or group switching
- **WHEN** a participant taps the tournament dropdown (`Candy Cane Tournament v`) or switches groups/teams
- **THEN** the pinned team and group context update cleanly across `My team`, `Standings`, and `Games` without requiring a page reload.

### Requirement: Mobile-Friendly Standings with Separate Tie-Break Data Card
The system SHALL display group standings (`Group A`, `Group B`, `Group C`, `Group D`) highlighting the participant's pinned team row in Comets yellow (`#fbf89b`) and displaying an inline group-clinching banner when a team has mathematically clinched (e.g., `"Rockets have clinched the group and advance to the semi-finals."`). On mobile viewports, the system SHALL split standings into a crisp main table (`#`, `Team`, `GP`, `W`, `L`, `T`, `SP`, `PTS`) and a dedicated **`Tie-break data`** card (`#`, `Team`, `Goal avg`, `PIM`) directly underneath so zero horizontal scrolling is required; on desktop viewports, all 10 columns SHALL appear in one unified table accompanied by the concise rules footnote.

#### Scenario: Viewing Group Standings on mobile without horizontal scroll
- **WHEN** a participant opens the `Standings` tab on iOS or Android and selects `Group A`
- **THEN** the main standings card renders `# Team GP W L T SP PTS` cleanly within the viewport width with the pinned team row highlighted in yellow, followed by the clinching callout, the separate `Tie-break data` card (`# Team Goal avg PIM`), and the rules summary footnote (`Win 2, tie 1, loss 0, plus 1 sportsmanship point (SP)... +6 cap per game`).

### Requirement: Games List and Detailed Game Report View
The system SHALL provide a **`Games`** tab (and Desktop `Group games` card highlighting all games involving the pinned team in yellow) where tapping any game opens a dedicated **Game Detail** screen (`Game N`) showing:
- Scoreboard card (`Live` or `Final` badge, date/time, rink, bold matchup score, period/clock remaining).
- **`Score by period`** card (`1`, `2`, `3`, `T`) when Tier 2 game report data is available.
- **`Penalties and sportsmanship`** card displaying each team's penalty minutes, major/misconduct status, and Sportsmanship Point status (`SP on track`, `SP earned`, or `SP lost`).
- **`Scoring`** card listing goals by period and clock time using **team name + jersey number only** (e.g., `Comets #14`, assists `#7, #22`) to comply with PCAHA youth-privacy norms, plus a Spordle sync footnote.

#### Scenario: Viewing a live or completed game detail
- **WHEN** a participant taps `Game 6` (`Comets 2 – 1 Vipers`) from `My team` or `Games`
- **THEN** the Game Detail screen displays the scoreboard, `Score by period`, `Penalties and sportsmanship` (`Comets · 4 min, no majors -> SP on track`), jersey-number `Scoring` summary (or graceful Tier 1 summary when boxscore details are unavailable from `games.pcaha.ca`), and the Spordle sync timestamp footnote.

### Requirement: Tournament Hub Extras and Rules Quick-Reference
The system SHALL include a Tournament Info / Hub section tailored for the active event—specifically supporting the **Candy Cane Tournament (Dec 19–22, 2026)**—with live Tournament Committee announcements, arena maps (host arenas), external quick-links (Online 50/50 Tickets, Raffle & Silent Auction info, Contact Committee form), and a mobile-readable summary of the active tournament rules (Points, Sportsmanship, Tie-Breakers, Overtime/Shootout, Mercy Rule).

#### Scenario: Viewing Candy Cane Tournament Hub info
- **WHEN** a participant navigates to the Tournament Info tab during the Candy Cane Tournament
- **THEN** the screen displays venue cards for the host tournament arenas, official announcements, links to Online 50/50 Tickets and Contact Committee, and an expandable rules cheat sheet matching the active tournament rule set.
