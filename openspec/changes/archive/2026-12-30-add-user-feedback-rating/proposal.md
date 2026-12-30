# Proposal

## Why

Parents, players, and coaches actively use Hockey Tournament Standings across tournament weekends on mobile (iOS/Android PWA in hockey arenas) and desktop web, yet there is currently no built-in way for them to share how well the app worked or suggest improvements (such as standings clarity, tie-breaker explanations, live score freshness, or offline reliability).

Traditional feedback mechanisms—blocking popups, persistent floating corner buttons, mid-tournament prompts while checking live scores, recurring nag banners, or multi-field forms requiring email/login—interrupt the core tournament experience and create friction on cold arena fingers. The most natural, least intrusive moment to invite feedback is **once, and only once, after the user's chosen hero team has played its last game of the tournament**, when the weekend run has wrapped up and the experience is fresh—paired with an always-available, non-prompting option in Settings for anyone who proactively wants to share feedback earlier or later.

## What Changes

- **Hero-team last-game-ended trigger (`src/lib/feedback/hero-team-completion.ts`)**:
  - Add a pure, deterministic domain helper `hasHeroTeamFinishedTournament()` that determines whether the user's chosen hero team (`pinnedTeamId`) has finished its final game in the active tournament snapshot:
    - Returns `false` before the hero team completes a game, while any game involving the hero team is still `scheduled` or `live`, or while the hero team has won an intermediate playoff round (QF/SF) or finished round-robin in an ongoing tournament whose playoff matchups are not yet set.
    - Returns `true` once all of the hero team's games are completed (`final` / `final_ot` / `final_so`) AND the team has no further games in the tournament (e.g., completed a Gold/Championship/Bronze/Consolation/Placement game, lost an elimination QF/SF with no remaining consolation/bronze game, finished all round-robin games after playoff matchups are posted without them, finished a festival tournament, or the entire tournament has ended).
  - Works seamlessly with live polling updates (appearing naturally as soon as the final score lands) and with `?debug=1` date replay for deterministic testing.
- **Strictly ask once per user (permanent suppression across sessions & tournaments)**:
  - Track one-time inline prompt completion in both `localStorage` (`hts_feedback_state`) and a long-lived first-party cookie (`hts_feedback_done=1`, matching the existing `hts_onboarded` persistence strategy).
  - Once the inline prompt has been **shown in the user's viewport** (tracked via `IntersectionObserver` so it stays interactive during that single session but does not reappear on future visits/reloads or other tournaments), **dismissed (`×`)**, or **submitted** (inline or via Settings), the inline feedback prompt is **permanently suppressed** and will never ask the user again.
- **Least-intrusive, 1-tap inline rating + optional comment flow**:
  - Add a reusable, accessible `FeedbackPromptCard` component (`src/components/FeedbackPromptCard.tsx`) supporting two calm surfaces:
    1. **One-time inline below-the-fold post-tournament prompt (`inline` variant)**: Placed naturally at the bottom of the scrollable dashboard content (below the rules footnote on Desktop and Mobile `My team` / `Standings` tabs—never as a blocking modal, nag toast, floating FAB, or during `FirstTimeSetup` / Game Detail). Shown **only once** after the chosen hero team's last game has ended, dismissible in one tap (`×`), and never shown again after being viewed, dismissed, or submitted.
    2. **On-demand Settings card (`settings` variant)**: Integrated inside the existing `SettingsDialog` (`src/components/SettingsDialog.tsx`) so any user who proactively chooses to rate or send a comment can do so anytime—including mid-tournament—without adding extra buttons to the header or bottom navigation bar. Submitting from Settings also marks the user as having given feedback so the inline prompt will never ask them afterward.
  - **Effortless 1-tap submission with progressive disclosure**:
    - Tapping any star (`1`–`5`, `>= 44px` tap targets) immediately persists the rating in the background (optimistic UI) so feedback is captured even if the user leaves immediately.
    - Selecting a star smoothly expands optional inline controls in place: 1-tap improvement topic chips (`Standings`, `Live scores`, `Tie-breakers`, `Schedule`, `Speed / offline`), an optional comment `<textarea>` (max 500 characters, no name/email required), and a single `Send feedback` / `Done` action.
    - Changing the star rating before closing updates the same entry in place without creating duplicates.
- **Offline-resilient client state & one-time helpers**:
  - Add a pure client feedback helper module (`src/lib/feedback/feedback-client.ts`) managing permanent one-time prompt tracking (`hts_feedback_state` + `hts_feedback_done` cookie) and offline queuing/idempotent flushing (`hts_feedback_pending`) when arena connectivity drops.
- **Feedback persistence & API**:
  - Add shared feedback types & Zod schemas (`src/lib/feedback/feedback-types.ts`) and a storage adapter (`src/lib/feedback/feedback-store.ts`) matching the existing Upstash Redis (`hts:feedback:*`) + local filesystem (`data/feedback.json`) architecture.
  - Add `src/app/api/feedback/route.ts`:
    - `POST /api/feedback`: Validates and stores a new rating/comment (idempotent via `clientSubmissionId`, with lightweight hashed-IP rate limiting and a hidden honeypot field), returning `{ id, editToken }`.
    - `PATCH /api/feedback`: Allows the originating client (verified via `editToken`) to attach/update optional topics, comment, or adjusted star rating on the same entry within 24 hours.
    - `GET /api/feedback`: Maintainer summary and recent feedback list (average rating, 1–5 distribution, topic counts, newest comments) protected by `FEEDBACK_ADMIN_TOKEN`.
- **Service Worker & Repo Hygiene**:
  - Update `public/sw.js` (bump cache to `hockey-standings-v5`) so non-tournament `/api/*` GET routes (including `/api/feedback`) bypass service-worker caching.
  - Document `FEEDBACK_ADMIN_TOKEN` in `.env.example` and ignore local `data/feedback.json` in `.gitignore`.

## Capabilities

### New Capabilities
- `user-feedback-rating`: Unobtrusive, strictly one-time 1-tap 1–5 star rating and optional comment/topic feedback prompt triggered below the fold after the chosen hero team's last game has ended, with always-available on-demand Settings access, offline queuing, Upstash Redis / local filesystem persistence, and token-protected maintainer summary retrieval.

### Modified Capabilities
- None (existing standings, playoff banner, onboarding, settings controls, adaptive polling, and debug capabilities remain unchanged).

## Impact

- **Feedback Domain & Storage**:
  - `src/lib/feedback/hero-team-completion.ts` (pure helper determining whether the chosen hero team's last game has ended) + unit tests (`src/lib/feedback/hero-team-completion.test.ts`)
  - `src/lib/feedback/feedback-types.ts` (types, topic catalog, Zod request schemas, summary computation helpers)
  - `src/lib/feedback/feedback-store.ts` (`FeedbackStorageAdapter` with `UpstashRedisFeedbackAdapter` + `LocalFsFeedbackAdapter`, SHA-256 edit token hashing, rate limiting) + unit tests (`src/lib/feedback/feedback-store.test.ts`)
  - `src/lib/feedback/feedback-client.ts` (permanent one-time prompt tracking via `localStorage` + first-party cookie, offline pending queue & auto-flush) + unit tests (`src/lib/feedback/feedback-client.test.ts`)
- **API**:
  - `src/app/api/feedback/route.ts` (`POST`, `PATCH`, `GET`) + route tests (`src/app/api/feedback/route.test.ts`)
- **UI**:
  - `src/components/FeedbackPromptCard.tsx` (accessible 1-tap star rating + progressive inline topics/comment disclosure, `IntersectionObserver` seen-once callback, adaptive to iOS, Material 3, and Desktop Web styles)
  - `src/components/SettingsDialog.tsx` (add compact `Rate & feedback` section)
  - `src/components/TournamentApp.tsx` (evaluate hero-team completion against active snapshot, enforce one-time inline prompt eligibility, flush offline queue, render below-the-fold inline prompt, and pass Settings feedback props)
- **Config / PWA**:
  - `public/sw.js` (bypass cache for non-tournament `/api/*` routes, bump cache to `hockey-standings-v5`)
  - `.env.example` (document `FEEDBACK_ADMIN_TOKEN`), `.gitignore` (ignore `data/feedback.json`)
