# Design

## Context

See [proposal.md](./proposal.md) and [specs/my-team-hero-banner/spec.md](./specs/my-team-hero-banner/spec.md) for motivation and requirements.

Currently in `src/components/TournamentApp.tsx`, both the Desktop Web left-column black hero card and the Mobile PWA (`iOS HIG` and `Material 3`) `My team` black hero card unconditionally render:
- Label: `"Current rank"` (or `<Team> · current rank`)
- Hero metric: `formatOrdinal(pinnedTeamRow.rank)` (e.g., `1st`)
- Metrics row: `Points`, `Record`, `Goal avg`

This causes three concrete UX defects:
1. **Unstarted tournaments** (e.g., `data/schedule-204458.json` — Pirates Cup U15 C, where all 12 games have `status: "scheduled"`): every team has `0 GP`, yet the My Team banner displays `"Current rank: 1st"`, the standings table stamps `"4-way tie — Coin toss pending"` on every row, and `"What the last game means"` displays `"Finish 1st"` projections.
2. **First game in progress**: while a team has `0` completed games and is actively playing Game 1 (`status: "live"`), displaying a rank (and `"stay 1st"` live projection) is premature until the first game finishes.
3. **Playoff elimination games**: once a team advances to and plays a Quarter-Final (`qf` / `Quarter-Final`), Semi-Final (`sf` / `SEMI FINAL`), or Gold Medal / Championship Game (`GOLD MEDAL GAME` / `championship game`), the black hero banner still displays their old round-robin rank (`1st`) instead of the playoff/medal game score.

## Goals / Non-Goals

**Goals:**
- Model the My Team black hero banner as a pure, deterministic state machine (`resolveMyTeamBannerState`) operating on the projected `TournamentSnapshot`, so it works identically for live tournaments, bundled fixtures, Sportsmanship Point toggles, and `?debug=1` date-replay.
- Guarantee zero ordinal rank leakage before the pinned team completes its first game (`Not started` when unstarted, `In progress` when playing Game 1 live).
- Replace the current rank display with a crisp, scannable dark scoreboard whenever the pinned team has an active (`live`) or completed (`final`, `final_ot`, `final_so`) Quarter-Final, Semi-Final, or Gold Medal / Championship game.
- Share one accessible `MyTeamHeroBanner` component across Desktop Web, iOS HIG, and Material 3 without duplicating banner markup or nesting interactive controls.

**Non-Goals:**
- Changing the Spordle scraper, Redis cache format, or playoff bracket calculation order.
- Replacing the black hero banner for Bronze Medal or Consolation games (unless the team also played in a Quarter-Final or Semi-Final, in which case that eligible elimination game score is shown).
- Showing future `scheduled` playoff games (which have `null` scores and may be masked future games during `?debug=1` date-replay) as scores before they go live.

## Decisions

### 1. Pure Banner State Resolver (`src/lib/engine/team-banner.ts`)
- **Choice**: Implement `hasTournamentStarted(games)`, `classifyPlayoffBannerRound(playoffLabel)`, `formatPlayoffBannerTitle(round, playoffLabel)`, `findActiveBannerPlayoffGame(teamId, games)`, and `resolveMyTeamBannerState(...)` as pure functions returning a discriminated union `MyTeamBannerState`:
  - `kind: "playoff-score"` (Priority 1): Selected when the pinned team has at least one `isPlayoff === true` game whose round classifies as `"quarter-final"`, `"semi-final"`, or `"gold"` AND whose status is `"live"` or completed (`isGameCompleted(g)`).
    - **Selection precedence**: Any `"live"` eligible playoff game wins first (breaking ties by highest round `gold > semi-final > quarter-final`, then latest schedule order). Otherwise, the highest-round completed eligible playoff game wins (`gold > semi-final > quarter-final`), breaking ties by latest schedule order.
    - **Why exclude `"scheduled"` playoff games from `playoff-score`?** A scheduled game has no score yet (`homeScore === null`), and during `?debug=1` date-replay on earlier days (e.g., Day 4 of `202755`), post-tournament snapshots contain future Day 5 playoff games masked to `status: "scheduled"`. Requiring `status === "live" || isGameCompleted(g)` ensures real scores are shown as soon as a playoff game starts or finishes, while never leaking Day 5's Gold Medal Game on Day 4.
  - `kind: "in-progress"` (Priority 2a): Selected when the team has `0` completed games AND currently has a `"live"` game. Displays `"In progress"` with live indicator and hides rank until Game 1 completes.
  - `kind: "not-started"` (Priority 2b): Selected when the team has `0` completed games AND no `"live"` game (covering both unstarted tournaments and teams awaiting their opening puck drop). Displays `"Not started"` and hides rank.
  - `kind: "rank"` (Priority 3): Selected once the team has at least `1` completed game and no active/completed eligible playoff game. Preserves the existing `"Current rank"` ordinal display and 3-column metrics.

### 2. Playoff Round Classification (`classifyPlayoffBannerRound`)
- Check exclusion/lower rounds before generic `"final"`:
  1. `/\b(qf|quarter[\s-]*finals?)\b/i` → `"quarter-final"`
  2. `/\b(sf|semi[\s-]*finals?)\b/i` → `"semi-final"`
  3. `/\b(bronze|consolation|placement|3rd|5th|7th)\b/i` → `null` (not eligible for QF/SF/Gold banner)
  4. `/\b(gold(\s+medal)?|championship|finals?)\b/i` → `"gold"`
  5. Otherwise → `null`
- Verified against real tournament fixtures:
  - `201544`: `qf` → `"quarter-final"`, `sf` → `"semi-final"`, `championship game` → `"gold"`
  - `202755`: `SEMI FINAL - 1st vs. 4th` / `SEMI FINAL - 2nd vs. 3rd` → `"semi-final"`, `GOLD MEDAL GAME` → `"gold"`, `BRONZE MEDAL GAME` → `null` (so semi-finalists who later play Bronze still display their Semi-Final score).

### 3. Standings Engine Guards for Zero Completed Games (`src/lib/engine/standings.ts`)
- In `computeGroupStandings()`: when `completedCount === 0`, skip tie-breaker label assignment (`tieBreakReason: null`, `isCoinTossPending: false`) and sort alphabetically so unstarted tournaments do not show `"4-way tie — Coin toss pending"`.
- In `computeLiveRankProjection()`: return `null` when `currentRow.gp === 0` so a team playing Game 1 live does not display `"stay 1st"`.
- In `computeLastGameScenarios()`: return empty `scenarios: []` when the pinned team has `0` completed round-robin games, preventing misleading `"Finish 1st"` projections before Game 1 completes.

### 4. Shared Accessible Hero Banner Component (`src/components/MyTeamHeroBanner.tsx`)
- Root element uses `<article>` with semantic `<header>` and `<footer>` regions (per card accessibility guidelines), keeping interactive buttons (`Audit math`, `Change team`, `Game details`) as independent native `<button type="button">` controls with visible `:focus-visible` outlines—never nesting `<button>` inside `<button>`.
- Playoff score layout uses a **two-row dark scoreboard** (pinned team row highlighted with a crisp `#f5e236` accent bar + large `tabular-nums` score on the right; opponent row below) so long team names such as `SALMON ARM (2) U15 RECREATION #3` stay readable on 375px mobile viewports without truncation collisions.
- On Mobile `My team` tab, if `myTeamBanner.kind === "playoff-score"` and `pinnedFeaturedGame?.id === myTeamBanner.game.id`, omit the duplicate featured game card directly below the black banner and exclude `myTeamBanner.game.id` from `pinnedLastCompletedGame` so the previous playoff game (e.g., Semi-Final) naturally appears under `"Last result"`.

### 5. Pre-Tournament Indicators on Standings & Games Views
- When `!hasTournamentStarted(snapshot.games)`, show a compact `"Not started"` status pill in the Standings header (Desktop Web, iOS HIG, Material 3) and Games header.
- When `activeGroupStandings.roundRobinGamesCompleted === 0`, render `—` in the `#` rank column of Standings tables (and mobile Tie-break data table) instead of arbitrary alphabetical ranks `1..N`.

## Risks / Trade-offs

- **Playoff teams with a completed Semi-Final and a scheduled Gold Medal Game**: Until the Gold Medal Game starts (`live`) or finishes (`final`), the black banner shows the completed Semi-Final score while the mobile Featured Game Card directly below (and Desktop Playoff Bracket card) highlights the upcoming scheduled Gold Medal Game time/venue. As soon as the Gold Medal Game goes live, the black banner automatically switches to the Gold Medal Game score.
- **Unstarted group within a started tournament**: If Group A has played games while Group B has `0` completed games, `activeGroupStandings.roundRobinGamesCompleted === 0` accurately shows `—` for Group B's rank column while Group A shows real ranks.
