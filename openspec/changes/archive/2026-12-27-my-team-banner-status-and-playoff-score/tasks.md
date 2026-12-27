# Tasks

## 1. Banner State & Standings Engine

- [x] 1.1 Export `classifyPlayoffRound` from `src/lib/engine/standings.ts` and guard `computeGroupStandings()`, `computeLiveRankProjection()`, and `computeLastGameScenarios()` for 0-completed-game states (no `"Coin toss pending"` on 0-game groups, no live rank projection or last-game scenarios when the team has 0 completed games).
- [x] 1.2 Create `src/lib/engine/team-banner.ts` implementing `hasTournamentStarted()`, `classifyPlayoffBannerRound()`, `formatPlayoffBannerTitle()`, `findActiveBannerPlayoffGame()`, and `resolveMyTeamBannerState()` covering `"not-started"`, `"in-progress"`, `"playoff-score"` (Quarter-Final, Semi-Final, Gold Medal / Championship), and `"rank"`.
- [x] 1.3 Add unit tests in `src/lib/engine/team-banner.test.ts` and `src/lib/engine/standings.test.ts` covering unstarted tournaments (`204458`), team awaiting first game in a started tournament, first game live (`in-progress`), rank display after Game 1 completes, QF/SF/Gold/Bronze/live playoff precedence (including real `202755` and `201544` fixtures), and date-replay non-leakage.

## 2. Shared Hero Banner Component & Adaptive UI Integration

- [x] 2.1 Create `src/components/MyTeamHeroBanner.tsx` rendering `"not-started"`, `"in-progress"`, `"playoff-score"`, and `"rank"` states cleanly and accessibly across Desktop Web, iOS HIG, and Material 3 views.
- [x] 2.2 Update `src/components/TournamentApp.tsx` to wire `resolveMyTeamBannerState()` and `MyTeamHeroBanner` across Desktop Web and Mobile (`My team` tab), deduplicate the mobile featured game card when displaying the same playoff game in the black banner, and display `"Not started"` indicators and `—` rank cells on Standings/Games views when no games have started/completed.

## 3. Verification & Archive

- [x] 3.1 Run unit tests, `npx tsc --noEmit`, and `npm run build`, and verify live in the browser across Desktop Web, iOS HIG, and Material 3 for Pirates Cup (`204458` — Not started), CMHA Gold Classic (`202755` — Gold Medal, Semi-Final, non-playoff team, and `?debug=1` replay), and Abbotsford U15 Rec (`201544` — Quarter-Final, Semi-Final, Championship Game).
- [x] 3.2 Archive the completed OpenSpec change into `openspec/changes/archive/2026-12-27-my-team-banner-status-and-playoff-score/` and promote `specs/my-team-hero-banner/spec.md` into `openspec/specs/my-team-hero-banner/spec.md`.
