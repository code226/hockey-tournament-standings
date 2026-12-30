# Tasks

## 1. Hero-Team Completion Logic, Feedback Types & Storage Adapter

- [x] 1.1 Create `src/lib/feedback/hero-team-completion.ts` implementing `hasHeroTeamFinishedTournament()` (handling unstarted/live/scheduled hero team games, round-robin elimination once playoff matchups are posted, QF/SF advancement vs. elimination, Bronze/Gold/Championship/Consolation finals, festival mode, and completed tournaments) + comprehensive unit tests in `src/lib/feedback/hero-team-completion.test.ts`.
- [x] 1.2 Create `src/lib/feedback/feedback-types.ts` defining `FeedbackTopic`, `FEEDBACK_TOPICS`, `PublicFeedbackEntry`, `StoredFeedbackEntry`, `FeedbackSummary`, Zod request schemas (`createFeedbackSchema`, `updateFeedbackSchema`), and a pure `summarizeFeedbackEntries()` helper.
- [x] 1.3 Create `src/lib/feedback/feedback-store.ts` implementing `FeedbackStorageAdapter` with `UpstashRedisFeedbackAdapter` (using `getRedisClient()` and `hts:feedback:*` keys, bounded index list, `clientSubmissionId` idempotency, SHA-256 `editToken` hashing, and hashed-IP hourly rate limiting) and `LocalFsFeedbackAdapter` (`data/feedback.json` with `/tmp` fallback), plus `setFeedbackStorageAdapterForTesting`.
- [x] 1.4 Add unit tests in `src/lib/feedback/feedback-store.test.ts` covering create/update persistence, idempotent `clientSubmissionId` retries, `editToken` verification & 24-hour edit window enforcement, rate limiting, summary aggregation, and both Upstash Redis (mocked) and local filesystem adapters.

## 2. Feedback API Route & Config Hygiene

- [x] 2.1 Create `src/app/api/feedback/route.ts` implementing `POST` (create + honeypot + rate limit + structured log), `PATCH` (token-verified edit of rating/topics/comment), and `GET` (`FEEDBACK_ADMIN_TOKEN`-protected summary & filtered newest-first list with `Cache-Control: no-store`).
- [x] 2.2 Add API route tests in `src/app/api/feedback/route.test.ts` verifying Zod validation errors (`400`), honeypot handling, rate limiting (`429`), `editToken` authorization (`403`), `GET` bearer token auth (`401`/`503`/`200`), and `editTokenHash` stripping.
- [x] 2.3 Update `.env.example` to document `FEEDBACK_ADMIN_TOKEN`, update `.gitignore` to ignore `data/feedback.json`, and update `public/sw.js` (bump `CACHE_NAME` to `"hockey-standings-v5"`) so non-tournament `/api/*` GET routes bypass service-worker caching.

## 3. Strictly One-Time Client State, Offline Queue & UI Component

- [x] 3.1 Create `src/lib/feedback/feedback-client.ts` implementing permanent one-time prompt tracking (`shouldShowInlineFeedbackPrompt`, `markInlineFeedbackPromptShown`, `dismissInlineFeedbackPrompt`, `markFeedbackSubmitted`) persisted in both `localStorage` (`hts_feedback_state`) and first-party cookie (`hts_feedback_done=1`, fail-closed if storage unavailable), plus offline queue helpers (`enqueuePendingFeedback`, `flushPendingFeedback`) under `hts_feedback_pending`.
- [x] 3.2 Add unit tests in `src/lib/feedback/feedback-client.test.ts` covering `heroTeamFinished` gating, permanent suppression after view/dismiss/submit across sessions and tournaments, dual `localStorage` + cookie checks, fail-closed behavior when storage is unavailable, and offline queue merge/flush behavior.
- [x] 3.3 Create `src/components/FeedbackPromptCard.tsx` implementing the accessible, adaptive (`ios` / `material3` / `web`) 1-tap 1–5 star rating card with progressive inline topic chips + optional comment `<textarea>` (`maxLength={500}`, `text-base` mobile sizing, `>= 44px` tap targets, keyboard support, `IntersectionObserver` seen-once callback, calm already-rated state in Settings, `role="status"` confirmations, and offline fallback).

## 4. App Integration & Verification

- [x] 4.1 Integrate `FeedbackPromptCard` (`settings` variant) into `src/components/SettingsDialog.tsx` and wire `hasHeroTeamFinishedTournament()` (evaluated against `replayState.snapshot` and `pinnedTeamId`), strictly one-time inline prompt eligibility, offline queue flushing, and the below-the-fold `FeedbackPromptCard` (`inline` variant) into `src/components/TournamentApp.tsx` (Desktop standings bottom and Mobile `My team` / `Standings` bottom, excluding `FirstTimeSetup` and Game Detail).
- [x] 4.2 Run `npm test`, `npx tsc --noEmit`, and `npm run build`, and verify live in a browser (Desktop & Mobile viewports): upcoming/mid-tournament hero team (and `?debug=1` replay on early tournament days) shows NO inline prompt; once the chosen hero team's last game ends, the below-the-fold prompt appears once; refreshing after viewing, dismissing (`×`), or submitting (inline or in Settings) permanently suppresses the inline prompt across reloads and other completed tournaments; 1-tap rating persists and expands optional topics/comment inline; changing star updates without duplicating; offline submission queues and flushes on reconnect; and `GET /api/feedback` returns summary with valid admin token.
- [x] 4.3 Archive the completed OpenSpec change into `openspec/changes/archive/2026-12-30-add-user-feedback-rating/` and promote `specs/user-feedback-rating/spec.md` into `openspec/specs/user-feedback-rating/spec.md`.
