# Design

## Context

See [proposal.md](./proposal.md) and [specs/sportsmanship-point-rule-toggle/spec.md](./specs/sportsmanship-point-rule-toggle/spec.md) for motivation and requirements.

`TournamentRuleSet` (`src/lib/types.ts`) already models `sportsmanship.enabled: boolean`, and `src/lib/engine/standings.ts` partially branches on it when summing `st.pts` and calculating `maxPtsPerGame`. However:
1. There is currently no user-facing way to include or exclude the sportsmanship point rule for a tournament.
2. Several engine paths still assume `sportsmanship.enabled === true`:
   - Tier 1 standings in `buildTeamStatsForGroup()` still copy `scraped.sp` into `st.sp` even when `ruleSet.sportsmanship.enabled` is `false`.
   - `computeLastGameScenarios()` omits the `"Loss"` scenario completely when `sportsmanship.enabled` is `false`, and always includes `"Sportsmanship points"` in the completed round-robin summary.
   - `projectSnapshotAsOfDate()` and `buildTeamCalculationAudit()` in `src/lib/engine/date-replay.ts` still prorate Tier 1 SP and print `"Exact Sportsmanship Points"` when `sportsmanship.enabled` is `false`.
3. `src/components/TournamentApp.tsx` unconditionally renders the `SP` standings column, Hero card SP counts, rules footnote SP text, and Game Detail sportsmanship badges/copy.

## Goals / Non-Goals

**Goals:**
- Provide an intuitive, accessible per-tournament toggle in the client UI (persisted per `scheduleId` in `localStorage`) with zero extra network round-trips and instant `< 5ms` recalculation.
- Reuse the single pure-function standings pipeline (`computeAllGroupStandings`, `buildPlayoffBracket`, `computeLiveRankProjection`, `computeLastGameScenarios`, `projectSnapshotAsOfDate`, `buildTeamCalculationAudit`) by overriding `snapshot.ruleSet.sportsmanship.enabled` on a derived snapshot—guaranteeing zero calculation drift across all views.
- Cleanly hide the `SP` column and all SP-specific copy across Desktop Web, iOS HIG, and Material 3 when excluded.
- Keep all existing tournaments defaulting to SP included (`true`) with zero React SSR/client hydration mismatches.

**Non-Goals:**
- Persisting SP rule overrides server-side in Upstash Redis or modifying `SUPPORTED_TOURNAMENTS` / `data/schedule-*.json` defaults.
- Modifying the Spordle API scraper (scraped SP data remains preserved in snapshots so toggling SP back on restores exact SP values immediately).

## Decisions

### 1. Client-Side Per-Tournament Preference & Hydration Strategy
- **Choice**: Track per-tournament overrides in `TournamentApp.tsx` backed by `localStorage` key `hts_sp_rule_${scheduleId}` (values `"1"` for included, `"0"` for excluded).
  - Initial React state initializes to `initialPayload.snapshot.ruleSet.sportsmanship.enabled` (`true`) so SSR and initial client render match identically (preventing hydration errors).
  - On mount and whenever `selectedScheduleId` or `payload.snapshot.scheduleId` changes, read `localStorage.getItem("hts_sp_rule_" + scheduleId)`; if `"0"` or `"1"`, apply it, otherwise fall back to `payload.snapshot.ruleSet.sportsmanship.enabled`.
  - Wrap `localStorage` access in `try/catch` (matching existing `hts_style`, `hts_auth`, and `hts_team_*` patterns).
- **Rationale**: Each tournament can have its own rule toggle independently, preferences survive refreshes, and no backend mutations or cache invalidations are needed.

### 2. Single Derived Snapshot Pipeline
- **Choice**: Create a pure helper (e.g., `applySportsmanshipRule(snapshot, enabled)` or inline `useMemo` step in `TournamentApp.tsx`) that produces a `baseSnapshot` with `ruleSet.sportsmanship.enabled = includeSportsmanship` before entering the `replayState` memo:
  - Fast path: when `includeSportsmanship === payload.snapshot.ruleSet.sportsmanship.enabled` AND `!debugEnabled` (or live replay with default SP mode), reuse `payload.groupStandings` and `payload.playoffBracket` directly.
  - Recalculation path: whenever `includeSportsmanship !== payload.snapshot.ruleSet.sportsmanship.enabled` OR replay projection is active, run `projectSnapshotAsOfDate` (if replaying), `computeAllGroupStandings(derivedSnapshot)`, and `buildPlayoffBracket(derivedSnapshot, computedGroups)`.
- **Rationale**: Every downstream consumer—standings tables, clinching callouts, Hero rank card, `computeLiveRankProjection`, `computeLastGameScenarios`, `buildPlayoffBracket`, `computeReplayDayDiff`, and `buildTeamCalculationAudit`—automatically receives the same `effectiveSnapshot.ruleSet` with zero duplicated calculation logic.

### 3. Engine Fixes for `sportsmanship.enabled === false`
- **`src/lib/engine/standings.ts`**:
  - In `buildTeamStatsForGroup()`: when `!ruleSet.sportsmanship.enabled`, explicitly set `st.sp = 0` for both Tier 1 and Tier 2 teams (while keeping `st.pim` intact for the `fewestPim` tie-breaker).
  - In `computeLastGameScenarios()`:
    - When `remainingTeamGames.length === 0` (round-robin complete): only include the `{ label: "Sportsmanship points", ... }` entry when `ruleSet.sportsmanship.enabled` is `true`.
    - When remaining games exist: if `ruleSet.sportsmanship.enabled` is `true`, keep the two rows (`"Loss, plus sportsmanship point"` and `"Loss, no sportsmanship point"`); if `false`, push a single `{ label: "Loss", outcome: formatOutcome(lossNoSpRow), tone: "neutral" }` row (simulating with `mySp = false, oppSp = false`).
- **`src/lib/engine/date-replay.ts`**:
  - In `projectSnapshotAsOfDate()`: if `!snapshot.ruleSet.sportsmanship.enabled`, do not prorate SP or add any team IDs to `estimatedSpTeamIds` (and do not apply `spBacktestMode === "full"` overrides).
  - In `buildTeamCalculationAudit()`: if `!ruleSet.sportsmanship.enabled`, set per-game `spNote = "Excluded"`, ensure `spIsEstimated = false`, and omit the `+ SP×1` term from `pointsFormula` (already guarded on line 373). Add a boolean `sportsmanshipEnabled: ruleSet.sportsmanship.enabled` field to `TeamCalculationAudit` so `TeamCalculationAuditModal` can render clean non-SP copy without guessing from `spBacktestMode`.

### 4. Adaptive UI Toggle Placement & Clean SP Omission
- **Toggle placement** (matching each platform's visual language in `TournamentApp.tsx`):
  - **Desktop Web**: An accessible switch (`role="switch"`, `aria-checked={includeSportsmanship}`) labeled `Sportsmanship (+1)` inside the right-column Group Standings card header (next to the title / clinching status), directly where users inspect `SP` and `PTS`.
  - **iOS HIG (Standings tab)**: A compact native-style pill switch (`SP +1`) aligned on the right of the `Standings` header row.
  - **Material 3 (Standings tab)**: An M3 Filter Chip (`SP +1` with leading checkmark when enabled, matching the existing M3 group filter chips) aligned on the right of the `Standings` header row.
  - **Team / Settings Modal** (shared across all 3 views): A secondary `"Sportsmanship point (+1)"` toggle row alongside `"Debug date replay (Shift+D)"` so users on the `My team` tab can also toggle it directly.
- **Clean omission when `!spEnabled`** (`const spEnabled = snapshot.ruleSet.sportsmanship.enabled`):
  - Standings tables: conditionally render the `SP` `<th>` and `<td>` only when `spEnabled` (Desktop: 10 → 9 columns; Mobile: 8 → 7 columns).
  - Rules footnote: switch between `"Win X, tie Y, loss Z, plus 1 sportsmanship point (SP). PTS includes SP. ..."` and `"Win X, tie Y, loss Z. Sportsmanship points excluded. ..."`.
  - Hero rank card (Desktop & Mobile): omit `${pinnedTeamRow.sp} SP` / `${pinnedTeamRow.sp} SP earned` from the fallback subtitle while keeping group name and `${pinnedTeamRow.pim} PIM`.
  - Game Detail view/modal: heading `"Penalties"` vs. `"Penalties and sportsmanship"`; hide SP award/status text on both Tier 2 and Tier 1 penalty rows; omit sportsmanship eligibility copy from the bottom note.
  - Debug Replay Bar & Audit Modal (`src/components/DebugDateReplayBar.tsx`): pass `sportsmanshipEnabled` to `DebugDateReplayBar` so the `SP: Prorated | 0 SP | Full SP` control is replaced by a subtle `"SP excluded"` badge when `!sportsmanshipEnabled`, and in `TeamCalculationAuditModal` show `"Sportsmanship point rule excluded"` and hide the `SP` column in the per-game audit table when `!audit.sportsmanshipEnabled`.

## Risks / Trade-offs

- **Local-only preference vs. shared tournament config** → Because the toggle is client-side per tournament (`localStorage`), each visitor controls their own view and defaults to SP included (`true`). If a tournament organizer later wants a hard-coded default of `enabled: false` for a specific tournament, the existing `TournamentRuleSet.sportsmanship.enabled` field in `src/lib/rules/presets.ts` / `src/lib/config/tournaments.ts` already supports it without any structural rework.
- **PIM tie-breaker clarity** → Even when sportsmanship points are excluded from `PTS`, `PIM` remains visible in the standings / tie-break data because PCAHA tie-breakers still reference `fewestPim`. Keeping `PIM` visible while hiding `SP` preserves full tie-breaker transparency.
