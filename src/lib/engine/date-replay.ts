import {
  computeCappedGoals,
  evaluateSportsmanshipPoint,
  isGameCompleted,
} from "@/lib/engine/standings";
import type {
  ComputedGroupStandings,
  ComputedTeamStanding,
  ProjectedSnapshotResult,
  ScrapedGame,
  ScrapedTeamStanding,
  SpBacktestMode,
  TeamAuditGameRow,
  TeamCalculationAudit,
  TeamDayDelta,
  TournamentReplayDay,
  TournamentSnapshot,
} from "@/lib/types";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const MONTH_INDEX: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

const MONTH_DAY_RE =
  /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b/i;

const DAY_NUMBER_RE = /\b(\d{1,2})\b/;

/**
 * Returns the canonical date key for a game. Uses ISO date (YYYY-MM-DD) when valid,
 * otherwise falls back to the trimmed dateLabel / isoDate string (e.g., "Wed 11").
 */
export function getGameDateKey(game: ScrapedGame): string {
  const iso = (game.isoDate || "").trim();
  if (ISO_DATE_RE.test(iso)) return iso;
  const label = (game.dateLabel || iso || "Unknown").trim();
  return label;
}

interface DayBucket {
  dateKey: string;
  label: string;
  firstSeenIndex: number;
  gameCount: number;
  completedGameCount: number;
  roundRobinCount: number;
  playoffCount: number;
}

function parseMonthDay(text: string): { month: number; day: number } | null {
  const m = text.match(MONTH_DAY_RE);
  if (!m) return null;
  const month = MONTH_INDEX[m[1].toLowerCase()];
  const day = Number.parseInt(m[2], 10);
  if (month === undefined || !Number.isFinite(day) || day < 1 || day > 31) {
    return null;
  }
  return { month, day };
}

function parseDayNumber(text: string): number | null {
  const m = text.match(DAY_NUMBER_RE);
  if (!m) return null;
  const day = Number.parseInt(m[1], 10);
  if (!Number.isFinite(day) || day < 1 || day > 31) return null;
  return day;
}

/**
 * Extracts distinct tournament dates from snapshot.games in chronological order.
 * Supports ISO dates (YYYY-MM-DD), Month+Day labels ("Dec 30" -> "Jan 2"),
 * and weekday+day labels ("Wed 11" -> "Sun 15"), falling back to game array order.
 */
export function extractTournamentDays(
  snapshot: TournamentSnapshot
): TournamentReplayDay[] {
  const buckets = new Map<string, DayBucket>();

  snapshot.games.forEach((g, idx) => {
    const dateKey = getGameDateKey(g);
    const label = (g.dateLabel || g.isoDate || dateKey).trim();
    const existing = buckets.get(dateKey);
    const completed = isGameCompleted(g);

    if (existing) {
      existing.gameCount += 1;
      if (completed) existing.completedGameCount += 1;
      if (g.isPlayoff) existing.playoffCount += 1;
      else existing.roundRobinCount += 1;
    } else {
      buckets.set(dateKey, {
        dateKey,
        label,
        firstSeenIndex: idx,
        gameCount: 1,
        completedGameCount: completed ? 1 : 0,
        roundRobinCount: g.isPlayoff ? 0 : 1,
        playoffCount: g.isPlayoff ? 1 : 0,
      });
    }
  });

  const list = Array.from(buckets.values());
  if (list.length <= 1) {
    return list.map((b, i) => ({
      dateKey: b.dateKey,
      label: b.label,
      dayIndex: i,
      gameCount: b.gameCount,
      completedGameCount: b.completedGameCount,
      roundRobinCount: b.roundRobinCount,
      playoffCount: b.playoffCount,
    }));
  }

  // Strategy 1: All keys are valid ISO dates (YYYY-MM-DD)
  if (list.every((b) => ISO_DATE_RE.test(b.dateKey))) {
    list.sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  } else {
    // Strategy 2: All labels/keys have explicit Month + Day (e.g., "Dec 30", "Jan 2")
    const parsedMonthDays = list.map((b) =>
      parseMonthDay(b.label) ?? parseMonthDay(b.dateKey)
    );
    if (parsedMonthDays.every((p) => p !== null)) {
      const hasLateYear = parsedMonthDays.some((p) => p!.month >= 10); // Nov/Dec
      const hasEarlyYear = parsedMonthDays.some((p) => p!.month <= 1); // Jan/Feb
      const yearRollover = hasLateYear && hasEarlyYear;

      const scoreMap = new Map<string, number>();
      list.forEach((b, idx) => {
        const p = parsedMonthDays[idx]!;
        const adjustedMonth = yearRollover && p.month <= 1 ? p.month + 12 : p.month;
        scoreMap.set(b.dateKey, adjustedMonth * 100 + p.day);
      });
      list.sort((a, b) => {
        const diff = scoreMap.get(a.dateKey)! - scoreMap.get(b.dateKey)!;
        return diff !== 0 ? diff : a.firstSeenIndex - b.firstSeenIndex;
      });
    } else {
      // Strategy 3: All labels/keys have a day-of-month number (e.g., "Wed 11", "Thu 12")
      const parsedDays = list.map(
        (b) => parseDayNumber(b.label) ?? parseDayNumber(b.dateKey)
      );
      if (parsedDays.every((d) => d !== null)) {
        const minDay = Math.min(...(parsedDays as number[]));
        const maxDay = Math.max(...(parsedDays as number[]));
        // Handle month rollover like 30, 31, 1, 2
        const monthRollover = minDay <= 7 && maxDay >= 25;
        const scoreMap = new Map<string, number>();
        list.forEach((b, idx) => {
          const d = parsedDays[idx]!;
          scoreMap.set(b.dateKey, monthRollover && d <= 7 ? d + 31 : d);
        });
        list.sort((a, b) => {
          const diff = scoreMap.get(a.dateKey)! - scoreMap.get(b.dateKey)!;
          return diff !== 0 ? diff : a.firstSeenIndex - b.firstSeenIndex;
        });
      } else {
        // Strategy 4: Preserve game array order fallback
        list.sort((a, b) => a.firstSeenIndex - b.firstSeenIndex);
      }
    }
  }

  return list.map((b, i) => ({
    dateKey: b.dateKey,
    label: b.label,
    dayIndex: i,
    gameCount: b.gameCount,
    completedGameCount: b.completedGameCount,
    roundRobinCount: b.roundRobinCount,
    playoffCount: b.playoffCount,
  }));
}

/**
 * Checks whether all completed round-robin games in a snapshot have Tier 2 per-game penalty data.
 */
export function snapshotHasTier2PerGamePenalties(
  snapshot: TournamentSnapshot
): boolean {
  const completedRr = snapshot.games.filter(
    (g) => !g.isPlayoff && isGameCompleted(g)
  );
  return (
    completedRr.length > 0 &&
    completedRr.every((g) => Boolean(g.homePenalties && g.awayPenalties))
  );
}

/**
 * Projects a TournamentSnapshot as of a given cutoff date key (inclusive).
 * Games on days strictly after cutoffDateKey are masked as scheduled with null scores.
 * For Tier 1 snapshots without per-game penalty sheets, applies spBacktestMode
 * ("prorated" | "zero" | "full") deterministically and tracks which teams have estimated SP.
 */
export function projectSnapshotAsOfDate(
  snapshot: TournamentSnapshot,
  cutoffDateKey: string | null,
  spBacktestMode: SpBacktestMode = "prorated"
): ProjectedSnapshotResult {
  const days = extractTournamentDays(snapshot);
  const usesTier2ExactSp = snapshotHasTier2PerGamePenalties(snapshot);
  const effectiveSpMode: SpBacktestMode | "tier2-exact" = usesTier2ExactSp
    ? "tier2-exact"
    : spBacktestMode;

  const dayIndexByKey = new Map(days.map((d) => [d.dateKey, d.dayIndex]));
  const cutoffDay =
    cutoffDateKey !== null
      ? days.find((d) => d.dateKey === cutoffDateKey) ?? null
      : null;
  const isLive = cutoffDay === null;
  const cutoffIndex = isLive ? days.length - 1 : cutoffDay.dayIndex;

  // Mask games strictly after the cutoff day
  const projectedGames: ScrapedGame[] = isLive
    ? snapshot.games
    : snapshot.games.map((g) => {
        const gIdx = dayIndexByKey.get(getGameDateKey(g)) ?? 0;
        if (gIdx <= cutoffIndex) return g;
        return {
          ...g,
          status: "scheduled",
          statusRaw: "SCHEDULED",
          periodLabel: undefined,
          clockRemaining: undefined,
          homeScore: null,
          awayScore: null,
          periodScores: undefined,
          scoring: undefined,
          homePenalties: undefined,
          awayPenalties: undefined,
        };
      });

  const completedGamesThroughCutoff = projectedGames.filter(isGameCompleted).length;
  const remainingGamesAfterCutoff =
    projectedGames.length - completedGamesThroughCutoff;

  // Count total completed round-robin games per team in the full snapshot and through cutoff
  const totalRrGpByTeam = new Map<string, number>();
  for (const g of snapshot.games) {
    if (!g.isPlayoff && isGameCompleted(g)) {
      totalRrGpByTeam.set(
        g.homeTeamId,
        (totalRrGpByTeam.get(g.homeTeamId) ?? 0) + 1
      );
      totalRrGpByTeam.set(
        g.awayTeamId,
        (totalRrGpByTeam.get(g.awayTeamId) ?? 0) + 1
      );
    }
  }

  const gpSoFarByTeam = new Map<string, number>();
  for (const g of projectedGames) {
    if (!g.isPlayoff && isGameCompleted(g)) {
      gpSoFarByTeam.set(
        g.homeTeamId,
        (gpSoFarByTeam.get(g.homeTeamId) ?? 0) + 1
      );
      gpSoFarByTeam.set(
        g.awayTeamId,
        (gpSoFarByTeam.get(g.awayTeamId) ?? 0) + 1
      );
    }
  }

  const spEstimatedByTeam: Record<string, boolean> = {};

  // Project team SP according to data tier and backtest mode
  let projectedTeams: ScrapedTeamStanding[];
  if (usesTier2ExactSp || (isLive && spBacktestMode === "prorated")) {
    for (const t of snapshot.teams) {
      spEstimatedByTeam[t.teamId] = false;
    }
    projectedTeams = snapshot.teams;
  } else {
    projectedTeams = snapshot.teams.map((team) => {
      const totalRrGp = totalRrGpByTeam.get(team.teamId) ?? 0;
      const gpSoFar = gpSoFarByTeam.get(team.teamId) ?? 0;

      if (!snapshot.ruleSet.sportsmanship.enabled) {
        spEstimatedByTeam[team.teamId] = false;
        return { ...team, sp: 0 };
      }

      if (spBacktestMode === "zero") {
        spEstimatedByTeam[team.teamId] = false;
        return { ...team, sp: 0 };
      }

      if (spBacktestMode === "full") {
        spEstimatedByTeam[team.teamId] = false;
        return { ...team, sp: gpSoFar };
      }

      // "prorated" mode for Tier 1 cumulative SP
      const cumulativeRrSp =
        team.sp !== null ? Math.min(team.sp, totalRrGp) : 0;

      if (gpSoFar === 0 || totalRrGp === 0) {
        spEstimatedByTeam[team.teamId] = false;
        return { ...team, sp: 0 };
      }

      const estimatedSp = Math.min(
        cumulativeRrSp,
        gpSoFar,
        Math.round((cumulativeRrSp / totalRrGp) * gpSoFar)
      );
      const isPartialCumulative =
        cumulativeRrSp > 0 && cumulativeRrSp < totalRrGp;
      spEstimatedByTeam[team.teamId] =
        isPartialCumulative && gpSoFar < totalRrGp;

      return {
        ...team,
        sp: estimatedSp,
      };
    });
  }

  const projectedSnapshot: TournamentSnapshot =
    projectedGames === snapshot.games && projectedTeams === snapshot.teams
      ? snapshot
      : {
          ...snapshot,
          games: projectedGames,
          teams: projectedTeams,
        };

  return {
    snapshot: projectedSnapshot,
    cutoffDateKey: isLive ? null : cutoffDay.dateKey,
    cutoffLabel: isLive ? "Live" : cutoffDay.label,
    isLive,
    spMode: effectiveSpMode,
    usesTier2ExactSp,
    spEstimatedByTeam,
    completedGamesThroughCutoff,
    remainingGamesAfterCutoff,
  };
}

/**
 * Compares each team's standings on the current replay date against the immediately
 * preceding tournament day. rankDelta = prevRank - currRank (positive = moved up).
 */
export function computeReplayDayDiff(
  currentStandings: ComputedGroupStandings[],
  previousDayStandings: ComputedGroupStandings[] | null
): Record<string, TeamDayDelta> {
  const prevByTeam = new Map<string, ComputedTeamStanding>();
  if (previousDayStandings) {
    for (const grp of previousDayStandings) {
      for (const row of grp.rows) {
        prevByTeam.set(row.teamId, row);
      }
    }
  }

  const diffs: Record<string, TeamDayDelta> = {};
  for (const grp of currentStandings) {
    for (const row of grp.rows) {
      const prev = prevByTeam.get(row.teamId);
      diffs[row.teamId] = {
        teamId: row.teamId,
        previousRank: prev ? prev.rank : null,
        currentRank: row.rank,
        rankDelta: prev ? prev.rank - row.rank : 0,
        ptsDelta: prev ? row.pts - prev.pts : row.pts,
        gpDelta: prev ? row.gp - prev.gp : row.gp,
        spDelta: prev ? row.sp - prev.sp : row.sp,
      };
    }
  }

  return diffs;
}

/**
 * Builds a complete mathematical calculation audit for a team as of the projected snapshot,
 * detailing per-game raw vs. +6-capped GF/GA, game points, exact PTS and Goal Avg formulas,
 * SP estimation transparency, PIM source labeling, and tie-breaker step applied.
 */
export function buildTeamCalculationAudit(
  teamId: string,
  projectedSnapshot: TournamentSnapshot,
  groupStandings: ComputedGroupStandings,
  options?: {
    spMode?: SpBacktestMode | "tier2-exact";
    spIsEstimated?: boolean;
  }
): TeamCalculationAudit | null {
  const row = groupStandings.rows.find((r) => r.teamId === teamId);
  if (!row) return null;

  const group = projectedSnapshot.groups.find(
    (g) => g.id === groupStandings.groupId || g.teamIds.includes(teamId)
  );
  const teamSet = new Set(group?.teamIds ?? groupStandings.rows.map((r) => r.teamId));
  const { ruleSet } = projectedSnapshot;
  const maxDiff = ruleSet.goalAverage.maxGoalDiffPerGame;

  const completedGroupRr = projectedSnapshot.games.filter(
    (g) =>
      !g.isPlayoff &&
      isGameCompleted(g) &&
      teamSet.has(g.homeTeamId) &&
      teamSet.has(g.awayTeamId)
  );

  const hasTier2Penalties =
    completedGroupRr.length > 0 &&
    completedGroupRr.every((g) => Boolean(g.homePenalties && g.awayPenalties));

  const teamGames = completedGroupRr.filter(
    (g) => g.homeTeamId === teamId || g.awayTeamId === teamId
  );

  const auditRows: TeamAuditGameRow[] = teamGames.map((g) => {
    const isHome = g.homeTeamId === teamId;
    const rawGf = isHome ? g.homeScore! : g.awayScore!;
    const rawGa = isHome ? g.awayScore! : g.homeScore!;
    const { cappedGf, cappedGa } = computeCappedGoals(rawGf, rawGa, maxDiff);
    const capApplied = cappedGf !== rawGf || cappedGa !== rawGa;

    let result: "W" | "L" | "T" = "T";
    let gamePts = ruleSet.points.tie;
    if (rawGf > rawGa) {
      result = "W";
      gamePts = ruleSet.points.win;
    } else if (rawGf < rawGa) {
      result = "L";
      gamePts = ruleSet.points.loss;
    }

    const pen = isHome ? g.homePenalties : g.awayPenalties;
    const spAwarded =
      hasTier2Penalties && pen
        ? evaluateSportsmanshipPoint(
            pen.pim,
            pen.hasDisqualifyingPenalty,
            ruleSet
          )
        : null;
    const pim = hasTier2Penalties && pen ? pen.pim : null;

    return {
      gameId: g.id,
      gameNumber: g.gameNumber,
      dateLabel: g.dateLabel || g.isoDate,
      opponentId: isHome ? g.awayTeamId : g.homeTeamId,
      opponentName: isHome ? g.awayTeamName : g.homeTeamName,
      isHome,
      result,
      rawGf,
      rawGa,
      rawScore: `${rawGf}–${rawGa}`,
      cappedGf,
      cappedGa,
      cappedScore: `${cappedGf}–${cappedGa}`,
      capApplied,
      gamePts,
      spAwarded,
      pim,
    };
  });

  const spMode: SpBacktestMode | "tier2-exact" = hasTier2Penalties
    ? "tier2-exact"
    : (options?.spMode ?? "prorated");
  const spIsEstimated = hasTier2Penalties
    ? false
    : Boolean(options?.spIsEstimated);

  let spNote: string;
  if (spMode === "tier2-exact") {
    spNote = "Exact per-game SP computed from Tier 2 game penalty sheets.";
  } else if (spMode === "zero") {
    spNote = "Backtest override: Game Points Only (0 SP).";
  } else if (spMode === "full") {
    spNote = "Backtest override: Full SP (+1 per completed game).";
  } else if (spIsEstimated) {
    spNote =
      "Estimated by prorating cumulative Tier 1 SP across round-robin games played (per-game penalty dates unavailable in public Tier 1 data).";
  } else {
    spNote =
      "Exact cumulative Tier 1 SP (0 SP, full SP in every game, or all round-robin games completed).";
  }

  const pointsFormula = ruleSet.sportsmanship.enabled
    ? `${row.w}×${ruleSet.points.win} + ${row.t}×${ruleSet.points.tie} + ${row.sp}×${ruleSet.sportsmanship.points} = ${row.pts} PTS`
    : `${row.w}×${ruleSet.points.win} + ${row.t}×${ruleSet.points.tie} = ${row.pts} PTS`;

  const denom = row.cappedGf + row.cappedGa;
  const goalAvgFormula =
    denom > 0
      ? `${row.cappedGf} / (${row.cappedGf} + ${row.cappedGa}) = ${row.goalAvgFormatted}`
      : `0 / 0 = .000`;

  return {
    teamId: row.teamId,
    teamName: row.teamName,
    groupId: groupStandings.groupId,
    groupName: groupStandings.groupName,
    rank: row.rank,
    gp: row.gp,
    w: row.w,
    l: row.l,
    t: row.t,
    sp: row.sp,
    pts: row.pts,
    rawGf: row.rawGf,
    rawGa: row.rawGa,
    cappedGf: row.cappedGf,
    cappedGa: row.cappedGa,
    goalAvg: row.goalAvg,
    goalAvgFormatted: row.goalAvgFormatted,
    maxGoalDiffPerGame: maxDiff,
    pim: row.pim,
    pimLabel: hasTier2Penalties
      ? "Per-game PIM (Tier 2)"
      : "Final PIM (Tier 1)",
    spMode,
    spIsEstimated,
    spNote,
    pointsFormula,
    goalAvgFormula,
    tieBreakReason: row.tieBreakReason,
    isCoinTossPending: row.isCoinTossPending,
    games: auditRows,
  };
}
