# Tournament Branding Logos

## Purpose

Configures, caches, and renders per-tournament logos across Desktop Web, iOS HIG, and Material 3 PWA views so participants immediately recognize the active tournament (such as Gold Classic or Candy Cane) both online and offline.

## Requirements

### Requirement: Tournament logo metadata resolution
The system SHALL associate each tournament schedule with optional logo metadata (`logoUrl`, `logoAlt`, and contrast hint) resolved from bundled tournament branding assets or an explicit configured URL, and SHALL include this metadata in tournament list and detail API responses.

#### Scenario: Known tournament resolves bundled logo metadata
- **WHEN** a client requests the tournament list or detail payload for the Gold Classic (`202755`) or Candy Cane Tournament (`203665` or `candy-cane-preview`)
- **THEN** the response includes a valid `logoUrl` pointing to the tournament's bundled logo asset and a descriptive `logoAlt` string.

#### Scenario: Unknown tournament without configured logo
- **WHEN** a client requests a tournament schedule that has no configured logo entry
- **THEN** the response omits `logoUrl` (or returns `null`) without failing the request.

### Requirement: Logo preservation across live schedule syncs
The system SHALL preserve configured tournament logo metadata whenever a schedule is refreshed from the public schedule source so polling or manual re-scrapes never erase tournament branding.

#### Scenario: Manual or scheduled re-sync retains tournament logo
- **WHEN** an operator triggers a live sync for a tournament that has configured logo metadata
- **THEN** the updated tournament snapshot retains its configured `logoUrl` and `logoAlt` alongside the freshly scraped games and standings.

### Requirement: Adaptive tournament logo display across platforms
The system SHALL display the active tournament's logo adjacent to the tournament selector in the Desktop Web top bar, iOS HIG header, and Material 3 top app bar, preserving aspect ratio and contrast on both dark and light header surfaces.

#### Scenario: Viewing Gold Classic or Candy Cane on Desktop Web
- **WHEN** a participant views the Desktop Web dashboard with Gold Classic or Candy Cane selected
- **THEN** the black top navigation bar displays the tournament logo crisply framed next to the tournament selector without clipping or distorting its aspect ratio.

#### Scenario: Viewing on iOS HIG or Material 3 mobile PWA
- **WHEN** a participant views the app in iOS HIG or Material 3 mode and switches between Gold Classic and Candy Cane
- **THEN** the top header immediately updates to show the newly selected tournament's logo cleanly sized beside the tournament title without shifting navigation controls.

### Requirement: Graceful fallback and offline availability
The system SHALL bundle known tournament logo assets for Service Worker offline caching and SHALL render a clean monogram crest fallback if a tournament has no configured logo or if a logo image fails to load.

#### Scenario: Logo image fails to load or tournament has no logo
- **WHEN** a tournament has no `logoUrl` or the browser encounters an image load error
- **THEN** the UI renders a crisp tournament monogram badge (using the tournament initials) with zero broken-image icons or layout shift.

#### Scenario: Viewing tournament logo offline inside an arena
- **WHEN** a participant opens the installed PWA while offline after visiting once
- **THEN** the active tournament logo renders immediately from the Service Worker cache alongside cached standings and schedules.
