# Tournament Persistence & First-Time Onboarding

## Purpose

Remembers the user's last selected tournament (and pinned hero team) across page refreshes without flashing the wrong tournament, and welcomes first-time visitors with a dedicated initial setup page to choose their tournament and pin their hero team before entering the standings dashboard.

## Requirements

### Requirement: Remember last selected tournament across page refreshes
Whenever a user selects a tournament—either during initial setup or via the in-app tournament selector—the system SHALL persist the selected tournament's canonical `scheduleId` in both `localStorage` (`hts_last_tournament`) and a first-party cookie (`hts_last_tournament`). On subsequent page refreshes, the system SHALL restore and display that last selected tournament directly without reverting to the default tournament.

#### Scenario: User switches tournament and refreshes the page
- **WHEN** a user switches from `CMHA Gold Classic` (`202755`) to `Pirates Cup Tournament - U15 C` (`204458`) via the tournament selector and refreshes the browser
- **THEN** the page loads directly into `Pirates Cup Tournament - U15 C` (`204458`) on SSR without flashing `CMHA Gold Classic` (`202755`), and the header selector displays `Pirates Cup Tournament - U15 C`.

#### Scenario: Stored tournament ID is no longer supported or disabled
- **WHEN** a user's saved cookie or `localStorage` contains an unrecognized or removed `scheduleId` (e.g., `"999999"` or a disabled tournament)
- **THEN** the system ignores the invalid ID and safely falls back to the default enabled tournament without throwing an error.

#### Scenario: Cookies are cleared or unavailable while localStorage retains preference
- **WHEN** a returning user refreshes the page without cookies (or launches from an offline PWA cache) while `localStorage` still holds a valid `hts_last_tournament`
- **THEN** client hydration reads `hts_last_tournament` from `localStorage`, restores that tournament and its saved pinned team, and skips the first-time onboarding screen.

#### Scenario: Per-tournament pinned team and owning group are preserved across refreshes and switches
- **WHEN** a user pins a team in Tournament A (e.g., a team in `Blue Group`), switches to Tournament B and pins a different team, and later switches back to Tournament A or refreshes the page
- **THEN** the system restores the pinned team saved for that specific tournament and aligns the active group tab with that team's owning group.

### Requirement: First-time initial setup page to choose tournament and hero team
When a user accesses the app for the first time (no onboarding completion marker `hts_onboarded` and no valid saved `hts_last_tournament` in cookies or `localStorage`), the system SHALL present an initial setup page allowing the user to choose a tournament and select the hero team to pin before entering the standings dashboard.

#### Scenario: First-time visitor opens the app
- **WHEN** a user opens `/` with no saved tournament or onboarding preference
- **THEN** the system renders the initial setup page immediately on SSR showing all enabled supported tournaments (with branding logo/monogram, name, date range, and team count) and a hero team selection section.

#### Scenario: Selecting a tournament loads its teams and lets the user pin a hero team
- **WHEN** a first-time user chooses `Pirates Cup Tournament - U15 C` (`204458`) on the initial setup page, optionally filters the team list by name, selects a team to pin, and submits the form (`View standings`)
- **THEN** the system persists `hts_onboarded=1`, `hts_last_tournament=204458`, and the pinned team ID in both `localStorage` and cookies, transitions into the main standings dashboard displaying `Pirates Cup Tournament - U15 C` with that team pinned in the My Team hero banner, and subsequent page refreshes load directly into that tournament and pinned team without re-showing the initial setup page.

#### Scenario: Switching tournaments during initial setup updates available teams and clears stale selection
- **WHEN** a first-time user selects Tournament A and picks a team from Tournament A, then changes their tournament choice to Tournament B before submitting
- **THEN** the hero team list immediately updates to Tournament B's teams, the stale team selection from Tournament A is cleared, and the search filter is reset.

#### Scenario: Submitting initial setup without choosing tournament or team shows accessible validation
- **WHEN** a first-time user clicks `View standings` before selecting a tournament or before selecting a hero team
- **THEN** the system does not enter the dashboard, displays an accessible inline alert explaining which selection is required, and moves focus to the relevant selection section.

#### Scenario: Skipping initial setup enters with defaults and remembers onboarding completion
- **WHEN** a first-time user clicks `Skip for now` on the initial setup page
- **THEN** the system marks onboarding complete (`hts_onboarded=1`), persists the default tournament as `hts_last_tournament`, enters the main dashboard, and does not show the initial setup page again on refresh.
