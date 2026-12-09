## Why

The host minor hockey association currently publishes tournament standings as manually updated, embedded Google Sheets iframes on the legacy tournament standings page that refresh every 5 minutes and require participants to pinch-zoom wide tables on mobile phones inside hockey arenas. Ahead of the upcoming **Candy Cane Tournament (starting December 19, 2026)** and future association tournaments (such as the U18C Gold Classic), participants, parents, coaches, and tournament officials need a fast, installable Web + PWA standings experience that automatically ingests Spordle Play / HiSports schedules and game reports, applies official tournament rules (including Sportsmanship Points and tie-breakers), and adapts natively to iOS and Android devices while preserving the association's brand identity.

## What Changes

- Introduce a full-stack **Web & Progressive Web App (PWA)** for tournament standings, live schedules, game reports, and playoff brackets, branded with the association's existing color palette (`#1667ac` Cobalt Blue, `#ffce29` Comets Gold, `#1d3447` Navy Slate, `#000000` Ink) and typography (`Titillium Web`, `Lato`, `Open Sans`).
- Add an adaptive UI presentation layer that renders **Apple Human Interface Guidelines (iOS/Cupertino)** components for iOS/Apple sign-in devices, **Material 3** components for Android/Google sign-in devices, and a responsive **Desktop Web** dashboard for larger viewports (with manual theme/platform preview override).
- Introduce a **Tournament Rules Engine** capable of ingesting tournament rules PDFs (such as the 2026 U18C Gold Classic Rules PDF and Candy Cane Tournament Rules PDF) into structured rule configurations covering Win/Tie/Loss points, Sportsmanship Point eligibility (PIM cap and disqualifying penalty exclusions), Mercy Rule indicators, 2-team and 3+-team tie-breaking hierarchies (including `+6` capped Goal Average and Coin Toss overrides), Semi-Final/Medal reseeding, suspension tracking, and optional non-standings Festival/Jamboree mode for U7 initiation divisions.
- Build a server-side **Spordle Play / HiSports Sync Service** that polls scheduled games and detailed game reports (scoring summaries and penalty logs) on a configurable interval, caches results, and triggers automatic standings recalculation without exposing API credentials to the client.
- Deliver a **Participant "My Team" Experience** with pinned team cards, rink/arena directions (host arenas), live sync freshness badges, auditable tie-breaker explanations, clickable game reports, offline arena caching, and Candy Cane Tournament hub links (Announcements, 50/50, Raffle, Committee Contact).

## Capabilities

### New Capabilities
- `tournament-rules-engine`: Ingests tournament rules PDFs into structured rule profiles governing points, Sportsmanship Points, Mercy Rule, 2-team and 3+-team tie-breakers, playoff reseeding, discipline/suspensions, and competitive vs. festival division modes.
- `spordle-hisports-sync`: Polls Spordle Play / HiSports APIs on a configurable interval to fetch tournament schedules, team metadata, and detailed game reports (goals, penalties, officials, venues), with change detection, resilience, and admin override support.
- `standings-and-bracket-calculation`: Automatically recalculates group standings, capped Goal Average (`GF / (GF + GA)` with max `+6` differential per game), Sportsmanship Points, deterministic tie-breaker rankings with human-readable explanations, and Semi-Final / Gold & Bronze medal brackets.
- `participant-team-experience`: Provides participant-centric team pinning, group standings views, live schedule filtering by arena/date/division, detailed game report modals, playoff brackets, rules quick-reference, and Candy Cane tournament event links.
- `adaptive-design-system`: Preserves the association's Cobalt Blue, Comets Gold, and `Titillium Web` / `Lato` design system while rendering platform-native iOS (HIG/Cupertino), Android (Material 3), and responsive Desktop Web UI patterns based on device and sign-in context.
- `pwa-offline-and-notifications`: Enables PWA installation, offline-first arena caching via Service Worker, optional Apple/Google device sign-in for cross-device pinned-team sync, and live score / upcoming game alerts.

### Modified Capabilities
<!-- No existing specs in openspec/specs/ — greenfield application -->

## Impact

- **Replaces**: Embedded Google Sheets iframes on the legacy embedded tournament standings page with a standalone Web + PWA app (which can also be linked or embedded from tournament pages such as the Candy Cane Tournament web page).
- **External Integrations**: Spordle Play / HiSports REST API (`https://api.play.spordle.com/api`, PCAHA `officeId: 15`), PDF rules document ingestion, optional Apple Sign-In / Google Sign-In OAuth providers, Web Push notifications.
- **Target Launch Milestone**: Ready for **Candy Cane Tournament starting December 19, 2026** (Sanction `2026-2027-3900`), and reusable for all subsequent association tournaments (e.g., U18C Gold Classic).
