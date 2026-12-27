# Proposal

## Why

Currently, switching tournaments in the header dropdown does not persist the selected tournament across page reloads—every refresh resets the app back to the default tournament (`CMHA Gold Classic`, `202755`). Parents, players, and coaches following another tournament (such as `Pirates Cup Tournament - U15 C` or `Merritt U18 Rec Tournament`) have to manually re-select their tournament every time they refresh or reopen the PWA.

In addition, first-time visitors land directly on the default tournament with an arbitrarily pre-pinned team (`Coquitlam` or the first alphabetical team), without an intentional welcome flow to pick their tournament and pin their hero team up front.

## What Changes

- **Persist last selected tournament & pinned hero team across refreshes**:
  - Add a pure preference persistence module (`src/lib/preferences/user-preferences.ts`) that stores `hts_last_tournament`, `hts_onboarded`, `hts_team_<scheduleId>`, and a lightweight `hts_last_team` cookie across both `localStorage` and first-party cookies (`Path=/; SameSite=Lax; Max-Age=31536000`).
  - Update `src/app/page.tsx` to read the request cookies on SSR, validate the saved `scheduleId` against enabled supported tournaments, and load that tournament's snapshot and pinned hero team directly on the server so page refreshes are instant and flash-free.
  - Update `src/components/TournamentApp.tsx` to persist tournament selections and pinned teams on change, restore per-tournament pinned teams cleanly when switching tournaments, align `selectedGroupId` with the pinned team's owning group, and reconcile `localStorage` fallback when cookies are absent or offline.
  - Update `public/sw.js` (bump cache to `hockey-standings-v4`) so HTML navigation requests use network-first with offline cache fallback, preventing stale cached HTML from overriding cookie-based SSR tournament restoration when online.
- **Offer a dedicated first-time initial setup page**:
  - When a user visits the app for the first time (neither `hts_onboarded` nor a valid saved `hts_last_tournament` exists), render an accessible, responsive `FirstTimeSetup` initial page (`src/components/FirstTimeSetup.tsx`) before entering the standings dashboard.
  - Allow the user to choose their tournament from the enabled supported tournaments (with logos, date ranges, and team/group counts) and pick the hero team to pin (grouped by tournament pool/group with instant search filtering for larger tournaments).
  - Preload lightweight team options for all supported tournaments on SSR when onboarding is needed, and prefetch the chosen tournament payload in the background on selection so entering the standings dashboard is near-instant.
  - Provide an explicit submit button (`View standings`) with accessible inline validation if incomplete, plus a secondary `Skip for now` action that enters with the default tournament and marks onboarding complete.

## Capabilities

### New Capabilities
- `tournament-persistence-and-onboarding`: Remembers the user's last selected tournament and pinned team across page refreshes via SSR cookies + client `localStorage`, and presents a first-time setup page to pick a tournament and pin a hero team on initial visit.

### Modified Capabilities
- None (existing standings, playoff banner, date-replay debug, player stats debug, and sportsmanship toggle capabilities continue unchanged once inside the tournament view).

## Impact

- **Preferences / Engine**: `src/lib/preferences/user-preferences.ts` (new pure cookie/`localStorage` preference helpers and team/group resolvers) + unit tests in `src/lib/preferences/user-preferences.test.ts`.
- **Store / SSR**: `src/lib/store/tournament-store.ts` (add lightweight team option extraction helper for onboarding), `src/app/page.tsx` (read SSR cookies via `next/headers`, resolve saved tournament & onboarding state, pass preloaded onboarding team options when needed).
- **UI**: `src/components/FirstTimeSetup.tsx` (new accessible first-time tournament & hero team picker page) and `src/components/TournamentApp.tsx` (integrate first-time setup gate, persist tournament switches, fix per-tournament team/group hydration).
- **PWA / Caching**: `public/sw.js` (network-first for document navigations, cache version bump to `hockey-standings-v4`).
