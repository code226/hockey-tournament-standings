# Design

## Context

See [proposal.md](./proposal.md) and [specs/tournament-persistence-and-onboarding/spec.md](./specs/tournament-persistence-and-onboarding/spec.md) for motivation and requirements.

Currently:
1. `src/app/page.tsx` unconditionally loads `getDefaultTournamentConfig()` (`202755`, CMHA Gold Classic) on every SSR request.
2. `TournamentApp.tsx` stores `hts_team_<scheduleId>` in `localStorage` when a team is pinned, but never saves `selectedScheduleId`, so refreshing the page always reverts to `202755`.
3. `public/sw.js` uses stale-while-revalidate for `/` navigation requests, which can serve stale server HTML even after cookies change.
4. First-time visitors immediately land on the `202755` dashboard without choosing which tournament or hero team they want to follow.

## Goals / Non-Goals

**Goals:**
- Remember the last selected tournament across page refreshes with zero flash of the wrong tournament (SSR-first via cookies, backed by `localStorage` for offline/cookie-less resilience).
- Present a fast, accessible, responsive initial setup page on first-time access where the user selects their tournament and pins their hero team before entering the dashboard.
- Keep team selection instantaneous when switching tournaments on the onboarding page by passing lightweight `{ teamId, teamName, groupId, groupName }[]` summaries from `HomePage` (which already loads tournament snapshots via `listAvailableTournaments()`).
- Ensure per-tournament pinned team restoration works reliably both on page refresh and when switching back and forth between tournaments, always keeping `selectedGroupId` aligned with the pinned team's owning group.

**Non-Goals:**
- Adding server-side user accounts or database-backed cross-device sync (device-local cookies + `localStorage` are sufficient for this PWA).
- Replacing the in-app header tournament dropdown or the My Team `"Change"` / `"Switch"` team picker modal (users can still change tournament or pinned team anytime after onboarding).

## Decisions

### 1. Dual Persistence: First-Party Cookies + `localStorage` (`src/lib/preferences/user-preferences.ts`)
- **Keys**:
  - `hts_last_tournament`: canonical numeric PCAHA `scheduleId` (e.g., `"204458"`).
  - `hts_onboarded`: `"1"` once the user has completed (or skipped) initial setup or explicitly selected a tournament.
  - `hts_team_<scheduleId>` (`localStorage`): pinned `teamId` per tournament.
  - `hts_last_team` (cookie): compact `${scheduleId}:${teamId}` encoding the pinned team for the currently active tournament so SSR can render the exact pinned team without hydration flicker.
- **Cookie attributes**: `Path=/; Max-Age=31536000; SameSite=Lax` (1-year TTL, no `HttpOnly` so client updates immediately on dropdown/team changes, `Secure` added automatically when `window.location.protocol === "https:"`).
- **SSR resolution (`src/app/page.tsx`)**:
  - Reads `cookies()` from `next/headers`.
  - Validates `hts_last_tournament` against enabled supported tournaments (`getSupportedTournaments()` / `getTournamentConfig()`). Invalid or removed schedule IDs gracefully fall back to `getDefaultTournamentConfig()`.
  - Sets `initialHasOnboarded = true` when `hts_onboarded === "1"` OR a valid supported `hts_last_tournament` cookie is present; otherwise `false`.
  - Passes `initialHasOnboarded`, `initialPinnedTeamId`, and (when `!initialHasOnboarded`) `initialOnboardingTeams` to `TournamentApp`.
- **Client hydration fallback (`TournamentApp.tsx`)**:
  - On mount, reads `localStorage` via `readClientPreferences()`.
  - If SSR thought the user hadn't onboarded (`!initialHasOnboarded`) — e.g., cookies were cleared or the PWA launched offline from cache — but `localStorage` has `hts_onboarded === "1"` or a valid `hts_last_tournament`, client hydration restores the saved tournament & pinned team, re-syncs the cookies, and dismisses the onboarding screen.
  - Conversely, if SSR loaded a tournament from cookies, client hydration checks `hts_team_<scheduleId>` in `localStorage` if `initialPinnedTeamId` wasn't already resolved from cookie, and aligns `selectedGroupId` with the pinned team's group.

### 2. First-Time Setup Page (`src/components/FirstTimeSetup.tsx`)
- **Structure & Accessibility (Modern Web Guidance)**:
  - Rendered inside a semantic `<main>` landmark with a single `<h1>` (`Choose your tournament & team`), wrapped in a semantic `<form>` with `noValidate` and custom accessible validation.
  - **Step 1 (`<fieldset>` + `<legend>`)**: Tournament selection using native `<input type="radio">` inputs paired with explicit `<label for>` cards (2–5 mutually exclusive choices → visible radio cards for zero-click scanning, no `<ul>`/`<li>` around radios). Each card shows `TournamentLogo`, title, date range, and team/group count.
  - **Step 2 (`<fieldset>` + `<legend>`)**: Hero team selection for the chosen tournament.
    - Before a tournament is selected, displays a calm placeholder cue (`Select a tournament above to pick your hero team`).
    - Once a tournament is selected, renders all teams grouped by pool/group using native `<input type="radio">` + explicit `<label for>` with `>= 48px` tap targets, visible `:focus-visible` rings, non-color checkmark indicators, and signature `#fbf89b` selected highlight.
    - When a tournament has more than 6 teams, renders a `<search>` landmark with `<label for>` + `<input type="search">` (`text-base` >= 16px to prevent iOS zoom, `autocorrect="off"`, `autocapitalize="none"`, `spellcheck="false"`, `enterkeyhint="search"`) and a `role="status"` live summary when filtering.
  - **Explicit Submit + Secondary Skip**:
    - Never auto-submits when clicking a radio button.
    - Primary `<button type="submit">` (`View standings`) validates both tournament and team selections; if incomplete, shows a clear `role="alert"` message and focuses the first missing control (and disables only while submitting to prevent double-submit).
    - Secondary `<button type="button">` (`Skip for now`) enters immediately with the default tournament and default team, persisting `hts_onboarded=1` and `hts_last_tournament` so the setup page won't reappear on refresh.
- **Zero-latency UX**:
  - `HomePage` passes preloaded lightweight `OnboardingTeamOption[]` per tournament from the snapshots already loaded for `listAvailableTournaments()`.
  - When the user clicks a tournament card on `FirstTimeSetup`, `TournamentApp` starts prefetching `/api/tournaments/<scheduleId>` in the background (if not already matching `initialPayload`). Submitting reuses the prefetched payload for an instant transition into the dashboard.

### 3. Tournament Switching & Service Worker Navigation Strategy
- In `handleSelectTournament(scheduleId)`:
  - Immediately persists `hts_last_tournament` and `hts_onboarded=1` to both `localStorage` and cookies.
  - In `fetchTournament()`, resolves the pinned team by prioritizing `localStorage.getItem("hts_team_" + scheduleId)` first (before falling back to `pinnedTeamIdRef.current`), fixing cases where two tournaments share a Spordle team ID or a user pinned different teams per tournament, and updates the `hts_last_team` cookie so refreshes preserve the active team as well.
- In `public/sw.js`:
  - Bump `CACHE_NAME` to `"hockey-standings-v4"`.
  - Serve `request.mode === "navigate"` with **network-first + cache fallback** so online refreshes always get fresh SSR HTML matching the latest cookies, while offline arena launches still fall back to the cached shell.

## Risks / Trade-offs

- **Removed or disabled tournament ID stored in cookie/localStorage**: Validating every stored ID through `getTournamentConfig()` / supported ID list ensures stale IDs safely fall back to `getDefaultTournamentConfig()` instead of producing a 404 or blank screen.
- **Cookies blocked by browser privacy settings**: Dual-writing to `localStorage` guarantees persistence still works on refresh even when cookies are blocked, with client hydration restoring the saved tournament automatically.
- **SSR payload size for onboarding teams**: `initialOnboardingTeams` is only serialized by `HomePage` when `!initialHasOnboarded`, and contains only `{ teamId, teamName, groupId, groupName }` (~3 KB across 4 tournaments), adding zero overhead for returning visitors.
