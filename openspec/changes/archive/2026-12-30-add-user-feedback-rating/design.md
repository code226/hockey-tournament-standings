# Design

## Context

See [proposal.md](./proposal.md) and [specs/user-feedback-rating/spec.md](./specs/user-feedback-rating/spec.md) for motivation and requirements.

Hockey Tournament Standings is a mobile-first PWA (adaptive iOS HIG, Material 3, and Desktop Web layouts) backed by Next.js App Router, Upstash Redis in production (`src/lib/store/redis-client.ts`), and local JSON files in development/tests. Users pin their chosen hero team (during `FirstTimeSetup` or via team switching) and follow that team across a tournament weekend.

To collect actionable user ratings and improvement comments without interrupting live score tracking, the design optimizes for:
1. **Right moment, asked strictly once**: keeping the dashboard 100% distraction-free while the user's chosen hero team is still playing, surfacing a calm below-the-fold prompt **once** after the chosen hero team's last game has ended, and permanently suppressing future prompts once the user has seen, dismissed, or submitted it.
2. **One-tap completion**: capturing a valid 1–5 rating in a single tap, with optional topic chips and free-text comments disclosed progressively inline.
3. **Zero extra navigation chrome**: placing the one-time post-tournament prompt naturally at the bottom of scrollable views and providing an on-demand feedback card inside the existing `SettingsDialog`.

## Goals / Non-Goals

**Goals:**
- Accurately detect when the user's chosen hero team has finished its final game of the active tournament (across round-robin elimination, QF/SF exits, Bronze/Gold medal finals, festival mode, and completed tournaments) without false positives while playoffs are still pending.
- Guarantee the inline feedback prompt is asked **at most once per user/device**—permanently suppressed across all reloads, sessions, and tournaments once shown in viewport (on subsequent sessions), dismissed, or submitted (inline or in Settings).
- Let any user submit a 1–5 star rating in one tap with zero required form fields, login, or PII.
- Let users optionally select 1-tap improvement topics and/or type a comment (up to 500 characters) inline right after rating, updating the same feedback record seamlessly.
- Keep feedback reachable on demand via a compact section in `SettingsDialog` (without ever proactively nagging or re-prompting).
- Preserve feedback even when submitted offline in an arena by queuing in `localStorage` and auto-flushing idempotently when connectivity returns.
- Persist entries using the existing Upstash Redis + local filesystem adapter pattern and provide a token-protected `GET /api/feedback` summary endpoint for the maintainer.

**Non-Goals:**
- Building a public reviews feed, user-facing comment replies, or authentication/user profiles (one-time state is device/browser-local via `localStorage` + first-party cookie, consistent with `hts_onboarded`).
- Sending outbound email/Slack webhooks (structured server logs + `GET /api/feedback` are sufficient for v1; webhook notifications can be layered on later if needed).
- Adding floating feedback buttons (FABs), timed modal popups, or native app-store review prompts.

## Decisions

### 1. Detecting When the Chosen Hero Team's Last Game Has Ended (`src/lib/feedback/hero-team-completion.ts`)
- Pure helper `hasHeroTeamFinishedTournament({ snapshot, pinnedTeamId, tournamentStatus })`:
  - Reuses `isGameCompleted()` from `src/lib/engine/standings.ts` and `classifyPlayoffBannerRound()` from `src/lib/engine/team-banner.ts`.
  - Let `teamGames = snapshot.games.filter(g => g.homeTeamId === pinnedTeamId || g.awayTeamId === pinnedTeamId)`.
  - **Step 1 — Guard incomplete/unstarted hero team**:
    - Return `false` if `!pinnedTeamId`, `teamGames.length === 0`, `!teamGames.some(isGameCompleted)`, or `teamGames.some(g => !isGameCompleted(g))` (the hero team still has a `scheduled` or `live` game).
  - **Step 2 — Festival tournaments (`snapshot.ruleSet.standingsMode === "festival"`)**:
    - No playoff bracket exists; since all `teamGames` are completed, return `true`.
  - **Step 3 — Hero team has played at least one playoff game (`teamPlayoffGames.length > 0`)**:
    - Inspect the hero team's latest completed playoff game(s):
      - If the hero team completed any **terminal playoff/medal game** (`Gold Medal`, `Championship`, `Bronze`, `Consolation`, `Placement`, `3rd`, `5th`, `7th` — i.e., `classifyPlayoffBannerRound(g.playoffLabel) === "gold"` or `classifyPlayoffBannerRound(g.playoffLabel) === null`), return `true`.
      - If the hero team **won** a `quarter-final` or `semi-final` (score strictly higher than opponent):
        - If a subsequent round has not completed yet and not all tournament games are completed (or no Gold/Championship game exists yet while the tournament isn't completed), return `false` (hero team is advancing to the next round!).
      - If the hero team **lost** a `quarter-final`:
        - Return `true` unless an uncompleted consolation/placement game exists in `snapshot.games` that hasn't been assigned yet.
      - If the hero team **lost** a `semi-final`:
        - Check if an uncompleted Bronze/Consolation game exists in `snapshot.games` (many PCAHA tournaments like CMHA Gold Classic and Merritt schedule a Bronze Medal Game for SF losers). If an uncompleted Bronze/Consolation game exists, return `false`; otherwise (no Bronze game scheduled, or all tournament games are completed / tournament status is `"completed"`), return `true`.
  - **Step 4 — Hero team played only round-robin games (`teamPlayoffGames.length === 0`)**:
    - Note: Tournament presets (e.g., `U18C_MERRITT_RULES`, `U15C_TOURNAMENT_RULES`) do not always encode custom QF/SF advancement counts, so we avoid relying solely on `topPerGroupAdvance`.
    - Let `allTournamentPlayoffGames = snapshot.games.filter(g => g.isPlayoff)` and `allTournamentGamesCompleted = snapshot.games.length > 0 && snapshot.games.every(isGameCompleted)`.
    - If `allTournamentPlayoffGames.length > 0`: playoff matchups are already posted on the schedule and the hero team is not in any of them. Once all round-robin games in the hero team's owning group are completed (or `allTournamentGamesCompleted`), return `true`.
    - Else if `allTournamentGamesCompleted && tournamentStatus === "completed"`: the entire tournament has ended and every game is final, so return `true`.
    - Otherwise (round-robin or playoff seeding is still in progress and playoff matchups haven't been posted yet): return `false` so we never prematurely prompt a team that is about to be seeded into playoffs.
  - Because `TournamentApp` passes `replayState.snapshot` (the active snapshot, which reflects `?debug=1` date-replay projection when enabled), this also makes day-by-day replay testing effortless: earlier tournament days return `false`, and advancing past the hero team's last game flips it to `true`.

### 2. Strictly Ask-Once Persistence & Placement (`src/lib/feedback/feedback-client.ts` & `TournamentApp.tsx`)
- **Two surfaces, one component (`FeedbackPromptCard`)**:
  - **`inline` variant**: Rendered below the rules footnote at the bottom of the main scroll flow on Desktop (`Standings` view) and Mobile (`My team` and `Standings` tabs). Never rendered during `FirstTimeSetup`, inside `Game Detail`, while the hero team still has games remaining, or as a fixed/sticky overlay.
  - **`settings` variant**: Rendered as a compact card inside `SettingsDialog` (below *Sportsmanship point*) for user-initiated feedback on demand. If the user has already submitted feedback before, shows a calm `"Thanks — you rated X/5"` state (rather than asking them again), with an optional quiet `"Send another note"` button only if the user explicitly wants to add something later.
- **Permanent one-time suppression (`localStorage` `hts_feedback_state` + first-party cookie `hts_feedback_done`)**:
  ```ts
  export type FeedbackPromptStatus = "eligible" | "shown" | "dismissed" | "submitted";

  interface ClientFeedbackState {
    status: FeedbackPromptStatus;
    promptedAt: number | null;  // epoch ms when inline prompt first entered viewport
    dismissedAt: number | null; // epoch ms when user tapped ×
    submittedAt: number | null; // epoch ms when user submitted (inline or Settings)
    lastRating: number | null;  // 1..5, shown calmly in Settings
    promptedScheduleId: string | null;
  }
  ```
  - **Dual storage**: Whenever `status` transitions to `"shown"`, `"dismissed"`, or `"submitted"`, we persist both `localStorage["hts_feedback_state"]` AND a first-party cookie `hts_feedback_done=1` (`Path=/; Max-Age=31536000; SameSite=Lax`, reusing `writeBrowserCookie()` from `src/lib/preferences/user-preferences.ts`). Reading checks BOTH `localStorage` and `document.cookie`: if either marks feedback done, the inline prompt is permanently suppressed.
  - **Single-session display semantics (never vanishes while the user is looking at it, never returns afterward)**:
    - On mount / hydration, `TournamentApp` evaluates `isInlineFeedbackEligible` once from persisted state (`status === "eligible"` and cookie `hts_feedback_done !== "1"`).
    - If eligible AND `hasHeroTeamFinishedTournament(...) === true`, the inline card mounts below the fold and tracks an in-memory session flag (`activePromptSessionRef`).
    - When `FeedbackPromptCard` actually enters the user's viewport (`IntersectionObserver`, `threshold: 0.5`, sustained for ~1s so incidental layout shifts don't misfire), it invokes `onPromptViewed()`, which persists `status: "shown"` + `hts_feedback_done=1` in storage while keeping the card visible for the remainder of *that* viewing session.
    - If the user refreshes, reopens the app later, or switches to another completed tournament, persisted state is already `"shown"` (or `"dismissed"` / `"submitted"`), so the inline prompt **never appears a second time**.
    - If the user taps `×` dismiss or submits a rating, storage transitions immediately to `"dismissed"` or `"submitted"` (plus `hts_feedback_done=1`) and the inline card closes permanently.
    - If the user submits feedback via `SettingsDialog` *before* their hero team's last game ends, storage transitions immediately to `"submitted"` + `hts_feedback_done=1`, ensuring the inline prompt will never ask them later either.
  - **Restricted storage fallback**: All `localStorage` / cookie access is wrapped in `try/catch`; if storage is completely unavailable/blocked (preventing us from guaranteeing "ask once"), default to **not showing** the inline prompt (fail-closed against nagging) while keeping Settings accessible.

### 3. Effortless 1-Tap Capture + Progressive Inline Disclosure (`src/components/FeedbackPromptCard.tsx`)
- **Stage 1 — Compact Idle Row**:
  - Single calm card matching active platform tokens (`bg-white rounded-[16px]` for iOS/Desktop, `bg-[#f4f4ef] rounded-[20px]` for M3; `border border-[#efefe9]`).
  - Contextual prompt text (`"How did this app work for your tournament?"` inline; `"Rate this app"` in Settings), 5 interactive star buttons in a semantic `<fieldset>` / `role="radiogroup"` with `min-w-[44px] min-h-[44px]` touch targets, clear keyboard arrow/tab support, visible `:focus-visible` outline (`#0e6396`), and hover/focus fill preview (`#f5e236` fill with `#111` stroke for crisp contrast on light surfaces).
  - In `inline` variant only: quiet `×` dismiss button (`aria-label="Dismiss feedback prompt"`, `min-w-[36px] min-h-[36px]`).
- **Stage 2 — Immediate Rating Save + Inline Follow-Up**:
  - Clicking/activating star `N` immediately transitions the card to the expanded follow-up state AND fires `POST /api/feedback` with `{ rating: N, scheduleId, tournamentTitle, platform, surface, clientSubmissionId }` in the background.
  - The expanded region renders cleanly inside the same card (no modal, no scroll jump):
    - Contextual prompt:
      - Ratings `1–3`: `"Thanks — what could work better? (optional)"`
      - Ratings `4–5`: `"Glad it helped! Anything we can improve? (optional)"`
    - **Optional 1-tap topic pills** (multi-select `aria-pressed` buttons):
      - `standings` (`"Standings"`), `live-scores` (`"Live scores"`), `tie-breakers` (`"Tie-breakers"`), `schedule` (`"Schedule"`), `offline-speed` (`"Speed / offline"`).
    - **Optional comment `<textarea>`**:
      - Explicit `<label>` paired with placeholder `"Share a quick thought or feature idea…"`, `rows={2}`, `text-base` (`16px` on mobile to prevent iOS Safari auto-zoom), `maxLength={500}`, subtle counter shown once `>= 350` chars, `Cmd/Ctrl + Enter` submits.
    - **Actions**:
      - Primary button: `"Send feedback"` (when comment or topics are present) or `"Done"` (when empty, closing cleanly without forcing text).
      - Secondary quiet button: `"Skip"` when comment/topics are empty so closing takes one tap.
    - If the user taps a different star while Stage 2 is open, the rating updates optimistically and sends `PATCH /api/feedback` with `{ id, editToken, rating }` (or updates the pending payload if still in-flight/offline), preventing duplicate records.
- **Stage 3 — Brief Confirmation**:
  - Displays a `role="status"` live confirmation (`"Thanks for your feedback!"` or `"Saved — will send when back online"` when offline).
  - In `inline` variant, auto-collapses after ~2.5 seconds (or immediately on click) and never reappears.
  - In `settings` variant, settles into the calm `"Thanks — you rated X/5"` state.

### 4. Offline Queue & Idempotent Flush (`src/lib/feedback/feedback-client.ts`)
- Stored in `localStorage` under `hts_feedback_pending` (array capped at 5 pending items).
- Each submission gets a client-generated `clientSubmissionId` (via `crypto.randomUUID()` with fallback).
- If `POST /api/feedback` fails due to offline status or network error (not `4xx` validation error):
  - Entry is saved/merged in `hts_feedback_pending` keyed by `clientSubmissionId`.
  - If the user adds topics/comment or adjusts their star while offline, the queued entry is updated in place.
- On app mount and on `window` `"online"` event, `TournamentApp` calls `flushPendingFeedback()`, which posts each queued item with its `clientSubmissionId` and removes entries on `2xx` or permanent `4xx` responses.
- Server-side `clientSubmissionId` deduplication guarantees retries never create duplicate entries in Redis or local storage.

### 5. Backend Storage & API Contract (`src/lib/feedback/feedback-store.ts`, `src/app/api/feedback/route.ts`)
- **Data Model (`StoredFeedbackEntry`)**:
  ```ts
  export type FeedbackTopic =
    | "standings"
    | "live-scores"
    | "tie-breakers"
    | "schedule"
    | "offline-speed";

  export interface PublicFeedbackEntry {
    id: string;
    rating: 1 | 2 | 3 | 4 | 5;
    topics: FeedbackTopic[];
    comment: string | null;
    scheduleId: string | null;
    tournamentTitle: string | null;
    platform: "ios" | "material3" | "web";
    surface: "inline" | "settings";
    createdAt: string;
    updatedAt: string;
  }

  export interface StoredFeedbackEntry extends PublicFeedbackEntry {
    editTokenHash: string; // SHA-256 hex digest, stripped from all read responses
  }
  ```
- **Storage Adapter Pattern** (mirrors `src/lib/store/storage-adapter.ts`):
  - Reuses `getRedisClient()` from `src/lib/store/redis-client.ts`.
  - `FeedbackRedisLike` minimal structural interface (`get`, `set`, `lpush`, `lrange`, `ltrim`, `mget`, `incr`, `expire`) compatible with `@upstash/redis` and easy to mock in Vitest.
  - **Upstash Redis keys**:
    - `hts:feedback:entry:<id>` — JSON `StoredFeedbackEntry`
    - `hts:feedback:index` — Redis list of newest-first IDs (`lpush` + `ltrim 0 999`)
    - `hts:feedback:client:<clientSubmissionId>` — entry `id` with 7-day TTL (`ex: 604800`) for idempotent retries
    - `hts:feedback:ratelimit:<ipHash>` — fixed-window counter (`incr` + `expire 3600`), cap 15 new submissions/hour per SHA-256 hashed client IP (`x-forwarded-for` first hop)
  - **Local Filesystem Adapter (`LocalFsFeedbackAdapter`)**:
    - Persists to `data/feedback.json` (gitignored, fallback to `/tmp/hockey-standings-data/feedback.json`) with in-memory cache and in-memory rate-limit map.
- **API Endpoints (`src/app/api/feedback/route.ts`, `export const dynamic = "force-dynamic"`)**:
  - **`POST /api/feedback`**:
    - Zod-validated payload: `rating` (`1..5` int), optional `topics` (deduplicated allowlist), optional `comment` (trimmed, max 500 chars), optional `scheduleId`, optional `tournamentTitle` (max 120 chars), `platform`, `surface`, optional `clientSubmissionId` (max 64 chars), optional honeypot `website` (string).
    - If honeypot `website` is non-empty, returns synthetic `201` without writing to storage.
    - Rate limit check (`429 Too Many Requests` with `Retry-After` if exceeded).
    - If `clientSubmissionId` matches an existing entry, updates/returns it idempotently instead of creating a duplicate.
    - Generates `id` (`fb_<uuid>`) and random `editToken` (24-byte hex), stores `sha256(editToken)`, logs structured JSON (`event: "user_feedback_submitted"`), returns `201` `{ id, editToken, entry }` with `Cache-Control: no-store`.
  - **`PATCH /api/feedback`**:
    - Zod-validated payload: `id`, `editToken`, optional `rating` (`1..5`), optional `topics`, optional `comment` (max 500 chars or `null`).
    - Verifies `timingSafeEqual` on SHA-256 hash of `editToken` (`403` on mismatch, `404` if missing) and checks `createdAt` is within 24 hours (`403` if expired).
    - Updates entry in storage, logs structured JSON (`event: "user_feedback_updated"`), returns `200` `{ entry }` with `Cache-Control: no-store`.
  - **`GET /api/feedback`**:
    - Checks `FEEDBACK_ADMIN_TOKEN` env var against `Authorization: Bearer <token>` using constant-time comparison (`crypto.timingSafeEqual`).
    - When `FEEDBACK_ADMIN_TOKEN` is unset: returns `503` in `NODE_ENV === "production"`; allows local inspection in non-production dev/test environments.
    - Accepts `?limit=50` (clamped `1..200`) and optional `?scheduleId=<id>`.
    - Returns `{ summary: { totalCount, averageRating, withCommentCount, distribution, topicCounts }, items }` with `Cache-Control: no-store`.
- **Service Worker (`public/sw.js`)**:
  - Bump `CACHE_NAME` to `"hockey-standings-v5"`.
  - Explicitly bypass caching for any `/api/` GET request other than `/api/tournaments*` so `GET /api/feedback` never hits stale-while-revalidate cache.

## Risks / Trade-offs

- **Device-local "ask once" without user accounts**: Because the app has no login system, one-time suppression is enforced per browser/device using dual storage (`localStorage` + 1-year `hts_feedback_done` first-party cookie). If storage is completely blocked (e.g., strict private mode), the inline prompt fails closed (stays hidden) rather than risking repeated prompts.
- **Playoff bracket posted late by tournament organizers**: If a hero team finishes its round-robin games on Saturday night and organizers haven't yet entered Sunday's playoff schedule into Spordle, waiting until playoff games appear (or the tournament ends) avoids falsely prompting advancing teams before their Sunday semi-final.
- **Anonymous spam / abuse**: Without user accounts, `POST /api/feedback` is public. Mitigated via strict Zod length/enum bounds, hidden honeypot field, SHA-256 hashed-IP hourly rate limiting (`15/hr`), and bounded Redis list length (`1,000` entries).
- **Double-write on star tap + comment submit**: Saving on star tap (`POST`) and then updating with comment (`PATCH`) makes two small requests for users who also comment, versus one request for 1-tap raters. This trade-off guarantees 1-tap ratings are never lost if a parent pockets their phone before tapping "Done", and `PATCH` is secured with an unguessable per-entry `editToken`.
