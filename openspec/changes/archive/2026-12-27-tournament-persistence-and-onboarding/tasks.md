# Tasks

## 1. Preference Persistence & Resolution Helpers

- [x] 1.1 Create `src/lib/preferences/user-preferences.ts` implementing pure cookie/`localStorage` preference constants, parsers, writers (`resolveInitialPreferencesFromCookies`, `readClientPreferences`, `writeSelectedTournamentPreference`, `writePinnedTeamPreference`, `writeOnboardingCompletion`), and deterministic team/group resolvers (`resolvePinnedTeamForSnapshot`, `resolveOwningGroupId`).
- [x] 1.2 Add comprehensive unit tests in `src/lib/preferences/user-preferences.test.ts` covering first-time detection, valid/invalid/disabled schedule IDs, `hts_last_team` parsing, `localStorage` fallback & error resilience, and pinned team/group resolution.

## 2. First-Time Setup Page & Store Team Options

- [x] 2.1 Add a lightweight onboarding team extraction helper (`extractOnboardingTeams`, `listOnboardingTeamsBySchedule`) in `src/lib/store/tournament-store.ts` so `HomePage` can pass preloaded team choices per tournament without extra client round trips.
- [x] 2.2 Create `src/components/FirstTimeSetup.tsx` implementing an accessible, responsive initial setup page (semantic `<main>`, `<form>`, `<fieldset>`/`<legend>` radio cards for tournaments and grouped hero teams, `<search>` team filter for larger tournaments, inline validation, and `Skip for now` secondary action) aligned with the app's design tokens.

## 3. SSR Integration, Client Hydration & Service Worker

- [x] 3.1 Update `src/app/page.tsx` to read request cookies via `next/headers`, resolve the last selected tournament, pinned team, and `initialHasOnboarded` flag, and pass `initialOnboardingTeams` when onboarding is required.
- [x] 3.2 Update `src/components/TournamentApp.tsx` to render `FirstTimeSetup` on first access, prefetch tournament payloads during onboarding selection, persist tournament switches and pinned teams to cookies + `localStorage`, prioritize per-tournament saved teams when switching, align `selectedGroupId` on hydration/switch, and sync `document.title`.
- [x] 3.3 Update `public/sw.js` to bump `CACHE_NAME` to `"hockey-standings-v4"` and use network-first with cache fallback for HTML navigation requests.

## 4. Verification & Archive

- [x] 4.1 Run `npm test`, `npx tsc --noEmit`, and `npm run build`, and verify live in a browser (Desktop & Mobile viewports): first-time setup page appears on clean visit, choosing a tournament & hero team enters the dashboard, refreshing preserves the selected tournament & pinned team without flashing, switching tournaments and refreshing remembers the newly selected tournament, and `Skip for now` persists onboarding completion.
- [x] 4.2 Archive the completed OpenSpec change into `openspec/changes/archive/2026-12-27-tournament-persistence-and-onboarding/` and promote `specs/tournament-persistence-and-onboarding/spec.md` into `openspec/specs/tournament-persistence-and-onboarding/spec.md`.
