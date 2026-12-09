## ADDED Requirements

### Requirement: Installable Progressive Web App with Offline Arena Support
The system SHALL be packaged as an installable Progressive Web App (PWA) with a valid Web App Manifest (`standalone` display mode, Team icons, `#1667ac` theme color) and a Service Worker that caches both the application shell and the most recently fetched tournament standings, schedules, and game reports for uninterrupted viewing inside concrete hockey arenas with weak cellular connectivity.

#### Scenario: Participant views standings inside arena dead zone
- **WHEN** a participant opens the installed PWA while offline inside a concrete tournament arena
- **THEN** the app loads immediately from Service Worker cache, renders the last synchronized standings, pinned team card, and schedule, and displays a non-intrusive status banner indicating `"Offline — Last updated HH:MM"`
- **AND** automatically re-synchronizes fresh data as soon as network connectivity resumes.

#### Scenario: Prompting PWA installation on mobile
- **WHEN** a participant visits the web app on a mobile browser for the second time (or taps `"Install App"`)
- **THEN** Android Chrome triggers the native `beforeinstallprompt` install sheet, and iOS Safari displays a concise brand-styled `"Add to Home Screen"` instruction sheet.

### Requirement: Optional Device Sign-In and Preference Sync
The system SHALL work with zero login required for browsing and local team pinning, while offering optional **Sign in with Apple** (prioritized on iOS) and **Sign in with Google** (prioritized on Android/Web) to sync pinned teams, notification preferences, and preferred UI language across devices and inform the adaptive platform design mode.

#### Scenario: Zero-friction guest usage
- **WHEN** a participant opens the app without signing in
- **THEN** all standings, schedules, game reports, brackets, and local team pinning work immediately with preferences persisted in browser storage.

#### Scenario: Signed-in participant syncs pinned teams across devices
- **WHEN** a participant signs in with Apple or Google and pins a team on their phone
- **THEN** their pinned team list and notification settings sync to their account so opening the app on a tablet or desktop displays the same pinned teams automatically.

### Requirement: Live Freshness Telemetry and Pinned-Team Alerts
The system SHALL display a subtle live-sync status indicator (`"Updated 18s ago · Auto-refresh 60s"`) across views, auto-refresh standings automatically without requiring manual page reloads, and support optional Web Push notifications for pinned teams when final scores post, Sportsmanship Points are confirmed, or a playoff matchup is seeded.

#### Scenario: Automatic UI update when new game score arrives
- **WHEN** the backend poller updates standings for a participant's active tournament while the app is open
- **THEN** the client receives the update via SSE or background ETag poll and smoothly highlights updated standings rows and game scores without losing scroll position or requiring a manual browser refresh.

#### Scenario: Opt-in notification for pinned team final score
- **WHEN** a participant enables notifications for their pinned team and a game report transitions to `official_final`
- **THEN** the system dispatches a Web Push notification containing the final score, Sportsmanship Point outcome, and updated group rank (e.g., `"Final: Comets 4-2 Chiefs (+1 SP) · Now 1st in Gold Group"`).
