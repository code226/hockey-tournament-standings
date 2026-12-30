# User Feedback Rating & Comments

## Purpose

Allows users to rate their experience (1–5 stars) and optionally share quick improvement topics or comments in the least intrusive, most effortless manner possible—surfacing the inline prompt below the fold strictly once after the chosen hero team's last game has ended, capturing ratings in a single tap without blocking popups or mandatory fields, preserving offline submissions from hockey arenas, and storing feedback for maintainer review.

## Requirements

### Requirement: Show unobtrusive inline feedback prompt strictly once per tournament, and only after the chosen hero team's last game has ended
The system SHALL render a compact, non-blocking inline feedback prompt below the fold at the bottom of the scrollable dashboard content (Desktop web standings view and Mobile `My team` / `Standings` tabs) ONLY after onboarding is complete, the user's chosen hero team (`pinnedTeamId`) has finished its last game in the active tournament, AND the user has not previously been prompted, dismissed, or submitted feedback for that tournament (`scheduleId`) on that device. The system SHALL NOT display unsolicited modal popups, floating overlays covering scores/tables, or inline feedback prompts during first-time onboarding, in Game Detail views, while the chosen hero team still has scheduled, live, or pending playoff games, or more than once per tournament for the same user.

#### Scenario: Hero team has not started or still has scheduled/live games
- **WHEN** the user's chosen hero team has 0 completed games, is currently playing a live game, or still has at least one `scheduled` game in the tournament snapshot
- **THEN** no inline feedback prompt is displayed on the dashboard, keeping live tournament tracking distraction-free.

#### Scenario: Hero team finishes round-robin while playoff seeding is still pending
- **WHEN** the user's chosen hero team finishes its round-robin games, no playoff games have been posted to the tournament schedule yet, and the competitive tournament is still in progress
- **THEN** the system does not show the inline feedback prompt yet, avoiding prematurely prompting a team that may still advance to playoffs.

#### Scenario: Hero team is eliminated after round-robin once playoffs are posted
- **WHEN** a never-prompted user's chosen hero team has completed all its round-robin games, its owning group's round-robin games are complete, and playoff games are posted on the schedule without the hero team
- **THEN** the chosen hero team's last game is considered ended and the compact inline feedback prompt (`How did this app work for your tournament?` + 5 star buttons + dismiss `×`) is displayed below the rules footnote without covering standings or game content.

#### Scenario: Hero team wins an intermediate playoff game vs. completes its final medal/elimination game
- **WHEN** a never-prompted user's chosen hero team wins a Quarter-Final or Semi-Final while the next playoff round has not yet completed
- **THEN** the inline feedback prompt does NOT appear yet; once the hero team's final game (such as the Gold Medal, Championship, Bronze Medal, Consolation/Placement game, or an elimination loss with no pending consolation/bronze game) transitions to `final` / `final_ot` / `final_so`, the inline feedback prompt becomes visible below the fold.

#### Scenario: Feedback is strictly asked only once per tournament for each user
- **WHEN** the inline feedback prompt has been shown in the user's viewport for Tournament A (tracked via `IntersectionObserver` during that viewing session), OR the user dismisses it (`×`), OR the user submits feedback for Tournament A (either inline or via `SettingsDialog`)
- **THEN** the system permanently records completion for Tournament A's `scheduleId` in both `localStorage` (`hts_feedback_state`) and a first-party cookie (`hts_feedback_done`), and never shows the inline feedback prompt again for Tournament A across reloads or future visits; selecting a different tournament (Tournament B) whose feedback has not yet been requested or submitted allows rating Tournament B independently.

#### Scenario: Storage unavailable fails closed without nagging
- **WHEN** browser storage (`localStorage` and cookies) cannot persist the one-time prompt marker
- **THEN** the system does not render the inline feedback prompt, preventing repeated asks across reloads while keeping the on-demand Settings feedback card available.

#### Scenario: Switching pinned hero team before prompt has been shown re-evaluates eligibility immediately
- **WHEN** a never-prompted user switches their pinned hero team from a team that still has an upcoming game to a team whose last game has ended (or vice versa before the prompt has been shown)
- **THEN** the inline feedback prompt immediately appears or hides according to the newly pinned hero team's completion status.

### Requirement: Effortless 1-tap star rating with progressive optional comment disclosure
The system SHALL allow users to submit a 1–5 star rating in a single tap with no login, email, name, or mandatory comment. Selecting a star SHALL immediately record the rating in the background and expand an inline optional follow-up area where the user MAY toggle 1-tap improvement topic chips, type an optional comment (up to 500 characters), or adjust their star rating before finishing—all updating the same feedback entry without creating duplicates.

#### Scenario: One-tap star rating succeeds without entering a comment
- **WHEN** a user taps the 5th star on the feedback card and either clicks `Done` or navigates away without typing anything
- **THEN** a feedback entry with `rating: 5` and `comment: null` is saved via `POST /api/feedback`, and the inline prompt collapses with a brief confirmation (`Thanks for your feedback!`) and never reappears for that tournament.

#### Scenario: User adds improvement topics and a comment after tapping a star
- **WHEN** a user taps 3 stars, selects the `Live scores` and `Tie-breakers` topic chips, enters `"Show overtime rules clearly"` in the optional comment field, and clicks `Send feedback`
- **THEN** the system updates that same feedback entry via `PATCH /api/feedback` (authenticated by its `editToken`) with the selected topics and comment, displays a confirmation message, and does not create a duplicate record.

#### Scenario: User changes their star rating before closing the inline follow-up
- **WHEN** a user taps 4 stars and then taps 5 stars while the optional comment drawer is still open
- **THEN** the UI highlights 5 stars and updates the existing feedback entry's rating to `5` via `PATCH /api/feedback` rather than creating a second entry.

#### Scenario: Accessible keyboard and touch interaction
- **WHEN** a user navigates the feedback controls via keyboard or mobile touch
- **THEN** each star rating control has at least a `44px × 44px` touch target, clear `aria-label` (`1 star` through `5 stars`), visible `:focus-visible` indicator, keyboard navigability, and `text-base` (16px) textarea sizing on mobile to prevent viewport zoom.

### Requirement: On-demand per-tournament feedback entry in Settings without re-prompting
The system SHALL include a compact `Rate & feedback` section inside `SettingsDialog` scoped to the active tournament (`scheduleId`) so users who proactively open Settings can rate or leave comments anytime—even while their hero team is still playing. Once the user has submitted feedback for that tournament (either inline or via Settings), Settings SHALL display a calm confirmation (`Thanks — you rated X/5 for <Tournament>.`) rather than asking again, while letting them click `"Send another note"` to reliably open a fresh rating/comment input (with `"Cancel"` to return) without reverting. Submitting from Settings SHALL permanently suppress the inline feedback prompt for that tournament only.

#### Scenario: User submits feedback in Settings mid-tournament and can still send another note or rate another tournament
- **WHEN** a user opens `SettingsDialog` on Tournament A and submits a 5-star rating, then clicks `"Send another note"` or switches to Tournament B
- **THEN** clicking `"Send another note"` stays open on a fresh rating/comment form for Tournament A without reverting back to the summary state, Tournament A's inline prompt stays suppressed, and switching to Tournament B displays a fresh unrated feedback card for Tournament B.

### Requirement: Offline arena resilience with idempotent retry queue
When the user submits or updates feedback while offline or during a transient network failure, the system SHALL queue the submission in `localStorage` (`hts_feedback_pending`), inform the user calmly that it is saved and will send when back online, and automatically flush queued entries idempotently (deduplicated by `clientSubmissionId`) when connectivity returns or the app reloads online.

#### Scenario: User rates and comments while offline in a hockey arena
- **WHEN** the browser is offline and the user taps 4 stars and submits a comment
- **THEN** the pending entry is persisted in `localStorage`, the UI shows `"Saved — will send when back online"`, and when the browser fires `online` (or reloads online), the client automatically posts the entry once and clears the pending queue without duplicating records.

### Requirement: Feedback API persistence, abuse protection, and maintainer summary retrieval
The system SHALL persist feedback entries through a storage adapter supporting Upstash Redis in production (`hts:feedback:*`) and local JSON files (`data/feedback.json`) in local development/tests. Write endpoints SHALL validate input strictly with Zod, reject unauthorized edits (`PATCH` without valid `editToken` or past the 24-hour edit window), apply lightweight hashed-IP rate limiting, and ignore honeypot spam. The `GET /api/feedback` endpoint SHALL return aggregate summary metrics (total count, average rating, rating distribution 1–5, topic counts, comment count) and newest-first entries protected by `FEEDBACK_ADMIN_TOKEN`.

#### Scenario: Invalid or oversized feedback payload is rejected
- **WHEN** a client sends `POST /api/feedback` with `rating: 6` or a `comment` exceeding 500 characters
- **THEN** the API responds with HTTP `400` and does not write to storage.

#### Scenario: Unauthorized PATCH cannot modify another user's feedback
- **WHEN** a client sends `PATCH /api/feedback` with a missing or incorrect `editToken`
- **THEN** the API responds with HTTP `403` and leaves the stored feedback entry unchanged.

#### Scenario: Maintainer retrieves feedback summary and comments with admin token
- **WHEN** a maintainer sends `GET /api/feedback` with header `Authorization: Bearer <FEEDBACK_ADMIN_TOKEN>` (and optional `?scheduleId=` or `?limit=` query params)
- **THEN** the API responds with HTTP `200`, `Cache-Control: no-store`, aggregate rating statistics, and sanitized feedback entries (excluding `editTokenHash`), while requests missing or failing the token receive HTTP `401`.

#### Scenario: Service worker does not cache feedback API responses
- **WHEN** a `GET /api/feedback` request is made while the PWA service worker is active
- **THEN** `public/sw.js` bypasses cache for non-tournament `/api/*` routes so admin feedback queries always hit the network directly.
