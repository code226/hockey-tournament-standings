# Design

## Context

See [proposal.md](./proposal.md) for motivation and [specs/tournament-date-replay-debug/spec.md](./specs/tournament-date-replay-debug/spec.md) for behavioral requirements. The existing pure-function standings engine in `src/lib/engine/standings.ts` already computes group standings, `+6`-capped Goal Average, 2-team/3+-team tie-breakers, clinching callouts, and `"What the last game means"` scenarios from a `TournamentSnapshot`. Meanwhile, the real scraped Gold Classic snapshot (`data/schedule-202755.json`) stores 44 games across 5 days (`Wed 11`, `Thu 12`, `Fri 13`, `Sat 14`, `Sun 15`) with Tier 1 cumulative `SP`/`PIM` per team.

## Goals / Non-Goals

**Goals:**
- Keep replay projection 100% pure, deterministic, and client-side (zero extra server round-trips when stepping across dates, instant `< 5ms` recalculation).
- Reuse `computeAllGroupStandings`, `computeLastGameScenarios`, and `buildPlayoffBracket` directly by producing an as-of-date projected `TournamentSnapshot`, guaranteeing zero drift between live standings logic and debug backtest logic.
- Give full mathematical transparency into every point, `+6` cap, tie-breaker, and Tier 1 SP estimation assumption during Gold Classic backtesting.

**Non-Goals:**
- Persisting replay state server-side or mutating `data/schedule-*.json` on disk (replay is strictly non-destructive in memory).
- Scraping historical per-game penalty sheets that `games.pcaha.ca` does not publish publicly (`hideBoxScore: true`).

## Decisions

### 1. Chronological Date Ordering & Snapshot Slicing (`src/lib/engine/date-replay.ts`)
- **Choice**: Extract unique tournament days from `snapshot.games` preserving chronological order: parse ISO dates when valid (`YYYY-MM-DD`), otherwise parse day numbers + weekday labels (`Wed 11` → `11`, `Thu 12` → `12`, ..., handling month rollovers like `Dec 30` → `Jan 2` via game array order fallback).
- **Projection Rule**: `projectSnapshotAsOfDate(snapshot, cutoffDateKey, spBacktestMode)`:
  - Games with `dayIndex <= cutoffIndex`: kept as-is (completed/live scores intact).
  - Games with `dayIndex > cutoffIndex`: projected as `{ status: "scheduled", homeScore: null, awayScore: null, periodScores: undefined, scoring: undefined }` so they appear as upcoming games and automatically feed `"What the last game means"` scenarios and remaining-game clinching math!
- **Rationale**: Feeding the projected snapshot directly into the existing `computeAllGroupStandings()` + `computeLastGameScenarios()` guarantees we are backtesting the exact production calculation engine, not a separate copy.

### 2. Tier 1 Sportsmanship Point Backtest Modes (`SpBacktestMode`)
- **Choice**: Support three explicit modes (`"prorated" | "zero" | "full"`) when `snapshot.syncMeta.dataTier === "tier1-public"`:
  - `"prorated"` (default): For each team with `totalRrGp > 0` and `gpSoFar` completed games up to the cutoff date, estimate `sp = Math.min(cumulativeRrSp, Math.round((cumulativeRrSp / totalRrGp) * gpSoFar))`. Teams where `cumulativeRrSp === 0` or `cumulativeRrSp >= totalRrGp` are marked `spIsEstimated: false` (mathematically exact on every day!); teams with partial SP (`0 < sp < totalRrGp`) are marked `spIsEstimated: true` with a subtle `Est.` badge in debug mode.
  - `"zero"`: Sets `sp = 0` for all teams (pure `W×2 + T×1` + Goal Avg + H2H verification).
  - `"full"`: Sets `sp = gpSoFar` for all teams (upper-bound SP verification).
- **Alternatives Considered**: Guessing which specific games earned SP randomly. Rejected because deterministic prorating + explicit `Est.` labeling + `0 SP` toggle gives operators honest, reproducible backtest numbers.

### 3. Day-over-Day Delta & Calculation Audit Payload
- **Choice**: Add `computeReplayDayDiff(currentStandings, previousDayStandings)` returning per-team `{ rankDelta, ptsDelta, gpDelta }` (where `rankDelta = prevRank - currRank`, positive = moved up), and `buildTeamCalculationAudit(teamId, projectedSnapshot, groupRow)` returning per-game rows (`opponent`, `dateLabel`, `rawScore`, `cappedGf`, `cappedGa`, `capApplied`, `gamePts`) plus the exact formula summary (`W×2 + T×1 + SP×1 = PTS`, `cappedGf / (cappedGf + cappedGa) = goalAvg`).

### 4. Debug Activation & Adaptive Replay Bar (`src/components/DebugDateReplayBar.tsx`)
- **Choice**: Activate debug mode via `?debug=1` query param (persisted to `sessionStorage`) or a `Debug date replay` toggle inside the existing Team/Style modal (plus `Shift+D` keyboard shortcut on desktop). Render a compact high-contrast replay bar right below the top bar across Desktop Web, iOS HIG, and Material 3 with:
  - `← Prev` / `Next →` step buttons + clickable day pills (`Wed 11`, `Thu 12`, `Fri 13`, `Sat 14`, `Sun 15`, `Live`)
  - Compact `SP mode` selector (`Prorated | 0 SP | Full SP`) when viewing Tier 1 data
  - Per-team `Audit` drawer/popover triggered from any standings row (or Hero card) while debug mode is active.

## Risks / Trade-offs

- **Tier 1 cumulative PIM on intermediate days** → Because `games.pcaha.ca` exposes only tournament-end cumulative `PIM`, mid-tournament PIM tie-breakers in Tier 1 backtest mode use cumulative PIM and are clearly labeled `"Final PIM (Tier 1)"` in the audit drawer so operators never mistake it for exact mid-tournament PIM.
- **Cluttering spectator UI** → Gating the entire debug bar behind `?debug=1` / opt-in toggle keeps default spectator UX 100% identical to the approved mockups.
