# Proposal

## Why

Tournament participants switching between events—such as the **U18C Gold Classic** (`scheduleId: 202755`) and the **Candy Cane Tournament** (`scheduleId: 203665` / live preview)—currently see plain text tournament names with no visual tournament identity. Supporting configurable tournament logos (including the Gold Classic and Candy Cane tournament artwork from the tournaments portal) makes each tournament immediately recognizable across Desktop Web, iOS HIG, and Material 3 PWA views while remaining reliable offline inside hockey arenas.

## What Changes

- Add tournament logo metadata (`logoUrl`, `logoAlt`, and optional `logoBgHint`) to tournament configuration, `TournamentSnapshot`, and `TournamentSummary` payloads.
- Introduce a per-schedule tournament branding registry mapping known schedules (`202755` Gold Classic, `203665` & `candy-cane-preview` Candy Cane Tournament) to locally bundled assets under `public/logos/` (with optional remote URL override) so logos load instantaneously and work offline via the PWA Service Worker.
- Render the active tournament logo consistently across all three adaptive platform surfaces—Desktop Web black top bar, iOS HIG top bar / tournament switcher, and Material 3 top app bar—with crisp contrast framing on both dark and light headers and a clean fallback badge when no logo is configured or an image fails to load.
- Preserve logo assets across live public scrapes (`scrapePcahaPublicSchedule`) without overwriting configured tournament branding.

## Capabilities

### New Capabilities
- `tournament-branding-logos`: Configures, caches, and renders per-tournament logos (with offline-safe bundled assets and graceful fallback badges) across Desktop Web, iOS HIG, and Material 3 headers and tournament switchers.

### Modified Capabilities
<!-- No archived specs in openspec/specs/ yet -->

## Impact

- **Types & Store**: `src/lib/types.ts`, `src/lib/store/tournament-store.ts`, `src/lib/scraper/pcaha-public-scraper.ts`, and a new tournament branding registry (e.g., `src/lib/branding/logos.ts`).
- **Assets & PWA**: `public/logos/` (Gold Classic and Candy Cane tournament logo assets) and `public/sw.js` pre-cache/runtime caching.
- **UI**: `src/components/TournamentApp.tsx` (Desktop Web top bar, iOS HIG header, Material 3 top bar, and tournament picker).
