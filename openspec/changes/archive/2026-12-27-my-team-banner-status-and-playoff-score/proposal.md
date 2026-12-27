# Proposal

## Why

Before a tournament starts (such as Pirates Cup U15 C `204458`, where all games are `scheduled`), or before the pinned team has finished its opening game, showing `"Current rank: 1st"` in the My Team black hero banner—alongside `"4-way tie — Coin toss pending"` and `"What the last game means"` projections—is misleading because no games have been completed yet. Likewise, during a team's very first game in progress, showing a pre-completion rank gives false standing information until the first game finishes.

Conversely, once a pinned team advances into elimination playoff rounds (Quarter-Final, Semi-Final, or Gold Medal / Championship Game) and plays those games, round-robin group rank is no longer the headline metric parents and coaches care about—they want to see their team's playoff or medal game score directly in the My Team black hero banner.

## What Changes

- Add a pure, deterministic My Team hero banner state resolver (`src/lib/engine/team-banner.ts`) with four explicit states across Desktop Web, iOS HIG, and Material 3:
  - **`not-started`**: When tournament games have not started yet (or the pinned team has 0 completed games and no live game), display `"Not started"` instead of `"Current rank"` and omit any ordinal rank.
  - **`in-progress`**: When the pinned team has 0 completed games and is currently playing its first game (`status === "live"`), display `"In progress"` instead of `"Current rank"`, showing rank only after the first game has completed.
  - **`playoff-score`**: When the pinned team has an active (`live`) or completed (`final`, `final_ot`, `final_so`) Quarter-Final, Semi-Final, or Gold Medal / Championship game, display that playoff game's matchup, round label, status, and score directly in the black hero banner instead of `"Current rank"` (prioritizing live playoff games, then the highest completed round: Gold > Semi-Final > Quarter-Final).
  - **`rank`**: Once the team has completed at least one game and has no active/completed Quarter-Final, Semi-Final, or Gold Medal game, continue displaying `"Current rank"` with ordinal rank, `Points`, `Record`, and `Goal avg`.
- Refine standings engine edge cases in `src/lib/engine/standings.ts` for unstarted / 0-completed-game states:
  - Export `classifyPlayoffRound` for shared round classification across bracket building and banner resolution.
  - Suppress `"Coin toss pending"` tie-break reasons in `computeGroupStandings()` when a group has `0` completed round-robin games.
  - Return `null` from `computeLiveRankProjection()` and empty scenarios from `computeLastGameScenarios()` when the pinned team has `0` completed round-robin games so pre-Game-1 views never leak misleading rank projections.
- Extract a shared, accessible `MyTeamHeroBanner` component (`src/components/MyTeamHeroBanner.tsx`) rendered across Desktop Web, iOS HIG, and Material 3, and display `"Not started"` indicators (plus `—` rank placeholders) on Standings/Games headers when no tournament games have started yet.

## Capabilities

### New Capabilities
- `my-team-hero-banner`: Contextual My Team black hero banner and tournament pre-start status handling covering `"Not started"`, `"In progress"` (first game), post-Game-1 `"Current rank"`, and Quarter-Final / Semi-Final / Gold Medal playoff score display across Desktop Web, iOS HIG, and Material 3.

### Modified Capabilities
- None (existing date-replay and sportsmanship rule toggle capabilities continue to flow through the shared projected snapshot pipeline seamlessly).

## Impact

- **Engine**: `src/lib/engine/team-banner.ts` (new pure state resolver and playoff banner classification helpers), `src/lib/engine/standings.ts` (exported `classifyPlayoffRound`, 0-completed-game guard for tie-break reasons, live rank projection, and last-game scenarios), plus unit tests in `src/lib/engine/team-banner.test.ts` and `src/lib/engine/standings.test.ts`.
- **UI**: `src/components/MyTeamHeroBanner.tsx` (new shared black hero banner component across Desktop Web, iOS HIG, and Material 3) and `src/components/TournamentApp.tsx` (wire `resolveMyTeamBannerState`, deduplicate mobile featured game card when showing the same playoff game in the black banner, display `"Not started"` status pills and `—` rank cells when no tournament/group games have completed).
- **Storage / API**: No backend schema, API route, Redis cache, or scraper changes required.
