import {
  computeCappedGoals,
  evaluateSportsmanshipPoint,
  isGameCompleted,
} from "@/lib/engine/standings";
import type {
  ComputedGroupStandings,
  ComputedTeamStanding,
  ScrapedGame,
  SpBacktestMode,
  TeamCalculationAudit,
  TeamDayDelta,
  TeamGameAuditRow,
  TournamentReplayDay,
  TournamentSnapshot,
} from "@/lib/types";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Returns a stable key for grouping a game onto its tournament day.
 */
export function getGameDayKey(game: ScrapedGame): string {
  if (game.isoDate && ISO_DATE_RE.test(game.isoDate.trim())) {
    return game.isoDate.trim();
  }
  return game.dateLabel.trim() || "Tournament";
}

function daySortScore(key: string, label: string, firstSeenIndex: number): number {
  if (ISO_DATE_RE.test(key)) {
    const t = Date.parse(`${key}T00:00:00Z`);
    if (!Number.isNaN(t)) return t;
  }
  // Parse labels like "Wed 11", "Sat Dec 19", "Sun 15"
  const dayNumMatch = label.match(/\b(\d{1,2})\b/);
  if (dayNumMatch) {
    return parseInt(dayNumMatch[1], 10) * 1000 + firstSeenIndex;
  }
  return 1_000_000 + firstSeenIndex;
}

/**
 * Extracts distinct tournament days from games in chronological order.
 */
export function extractTournamentDays(
  games: ScrapedGame[]
): TournamentReplayDay[] {
  const byKey = new Map<
    string,
    TournamentReplayDay & { firstSeen: number }
  >();

  games.forEach((g, idx) => {
    const key = getGameDayKey(g);
    const existing = byKey.get(key);
    if (existing) {
      existing.gameCount += 1;
      if (g.isPlayoff) existing.playoffCount += 1;
      else existing.roundRobinCount += 1;
    } else {
      byKey.set(key, {
        key,
        label: g.dateLabel.trim() || key,
        gameCount: 1,
        roundRobinCount: g.isPlayoff ? 0 : 1,
        playoffCount: g.isPlayoff ? 1 : 0,
        firstSeen: idx,
      });
    }
  });

  return Array.from(byKey.values())
    .sort((a, b) => {
      const sa = daySortScore(a.key, a.label, a.firstSeen);
      const sb = daySortScore(b.key, b.label, b.firstSeen);
      return sa - sb;
    })
    .map(({ firstSeen: _omit, ...day }) => day);
}

export interface ProjectedReplayResult {
  snapshot: TournamentSnapshot;
  estimatedSpTeamIds: Set<string>;
  isReplaying: boolean;
  asOfLabel: string;
}

/**
 * Projects a tournament snapshot as of a selected tournament day (inclusive).
 * Games scheduled on later days are masked as upcoming ("scheduled") so the
 * production standings, tie-breaker, and "What the last game means" engine can
 * be backtested deterministically without modifying stored data.
 */
export function projectSnapshotAsOfDate(
  snapshot: TournamentSnapshot,
  cutoffDateKey: string | null,
  spBacktestMode: SpBacktestMode = "prorated"
): ProjectedReplayResult {
  const days = extractTournamentDays(snapshot.games);
  const cutoffIdx =
    cutoffDateKey === null
      ? -1
      : days.findIndex((d) => d.key === cutoffDateKey);

  const isTier1 = snapshot.syncMeta.dataTier === "tier1-public";
  const spEnabled = snapshot.ruleSet.sportsmanship.enabled;
  const estimatedSpTeamIds = new Set<string>();

  // If Live (no date cutoff) and default SP mode (or SP excluded), return unmodified snapshot
  if (cutoffIdx === -1 && (!spEnabled || spBacktestMode === "prorated")) {
    return {
      snapshot,
      estimatedSpTeamIds,
      isReplaying: false,
      asOfLabel: "Live / All games",
    };
  }

  const dayIndexByKey = new Map(days.map((d, i) => [d.key, i]));

  // Count total completed round-robin games per team across the full snapshot
  const totalRrGpByTeam = new Map<string, number>();
  for (const g of snapshot.games) {
    if (g.isPlayoff || !isGameCompleted(g)) continue;
    totalRrGpByTeam.set(
      g.homeTeamId,
      (totalRrGpByTeam.get(g.homeTeamId) ?? 0) + 1
    );
    totalRrGpByTeam.set(
      g.awayTeamId,
      (totalRrGpByTeam.get(g.awayTeamId) ?? 0) + 1
    );
  }

  const overrideTier2Sp = (
    pen: ScrapedGame["homePenalties"]
  ): ScrapedGame["homePenalties"] => {
    if (!spEnabled || !pen || spBacktestMode === "prorated") return pen;
    return {
      ...pen,
      sportsmanshipAwarded: spBacktestMode === "zero" ? 0 : 1,
    };
  };

  const projectedGames: ScrapedGame[] = snapshot.games.map((g) => {
    const gIdx = dayIndexByKey.get(getGameDayKey(g)) ?? 0;
    if (cutoffIdx !== -1 && gIdx > cutoffIdx) {
      return {
        ...g,
        status: "scheduled",
        statusRaw: "UPCOMING",
        periodLabel: undefined,
        clockRemaining: undefined,
        homeScore: null,
        awayScore: null,
        periodScores: undefined,
        scoring: undefined,
        homePenalties: undefined,
        awayPenalties: undefined,
        homePlayerStats: undefined,
        awayPlayerStats: undefined,
      };
    }

    if (
      spEnabled &&
      spBacktestMode !== "prorated" &&
      (g.homePenalties || g.awayPenalties)
    ) {
      return {
        ...g,
        homePenalties: overrideTier2Sp(g.homePenalties),
        awayPenalties: overrideTier2Sp(g.awayPenalties),
      };
    }
    return g;
  });

  // Count completed round-robin games up to cutoff per team
  const gpSoFarByTeam = new Map<string, number>();
  for (const g of projectedGames) {
    if (g.isPlayoff || !isGameCompleted(g)) continue;
    gpSoFarByTeam.set(
      g.homeTeamId,
      (gpSoFarByTeam.get(g.homeTeamId) ?? 0) + 1
    );
    gpSoFarByTeam.set(
      g.awayTeamId,
      (gpSoFarByTeam.get(g.awayTeamId) ?? 0) + 1
    );
  }

  const projectedTeams = snapshot.teams.map((t) => {
    if (!spEnabled) {
      return { ...t, sp: 0 };
    }

    const totalRrGp = totalRrGpByTeam.get(t.teamId) ?? 0;
    const gpSoFar = gpSoFarByTeam.get(t.teamId) ?? 0;

    if (spBacktestMode === "zero") {
      return { ...t, sp: 0 };
    }
    if (spBacktestMode === "full") {
      return { ...t, sp: gpSoFar };
    }

    if (!isTier1) return t;

    const fullRrSp = Math.min(t.sp ?? 0, totalRrGp);

    // "prorated": exact when 0/N, N/N, or at end of round robin; deterministic prorate otherwise
    if (gpSoFar === 0) {
      return { ...t, sp: 0 };
    }
    if (totalRrGp === 0 || gpSoFar >= totalRrGp) {
      return { ...t, sp: fullRrSp };
    }
    if (fullRrSp === 0) {
      return { ...t, sp: 0 };
    }
    if (fullRrSp >= totalRrGp) {
      return { ...t, sp: gpSoFar };
    }

    // Partial cumulative SP (0 < fullRrSp < totalRrGp) mid-tournament
    estimatedSpTeamIds.add(t.teamId);
    const est = Math.min(
      fullRrSp,
      Math.max(0, Math.round((fullRrSp / totalRrGp) * gpSoFar))
    );
    return { ...t, sp: est };
  });

  const asOfLabel =
    cutoffIdx === -1 ? "Live / All games" : `Through ${days[cutoffIdx].label}`;

  return {
    snapshot: {
      ...snapshot,
      teams: projectedTeams,
      games: projectedGames,
    },
    estimatedSpTeamIds,
    isReplaying: cutoffIdx !== -1 || (spEnabled && spBacktestMode !== "prorated"),
    asOfLabel,
  };
}

/**
 * Computes per-team rank, points, and GP deltas compared against the previous tournament day.
 */
export function computeReplayDayDiff(
  currentGroups: ComputedGroupStandings[],
  previousGroups: ComputedGroupStandings[] | null
): Map<string, TeamDayDelta> {
  const result = new Map<string, TeamDayDelta>();
  const prevRowByTeam = new Map<string, ComputedTeamStanding>();

  if (previousGroups) {
    for (const grp of previousGroups) {
      for (const row of grp.rows) {
        prevRowByTeam.set(row.teamId, row);
      }
    }
  }

  for (const grp of currentGroups) {
    for (const row of grp.rows) {
      const prev = prevRowByTeam.get(row.teamId);
      if (!prev) {
        result.set(row.teamId, {
          teamId: row.teamId,
          rankDelta: 0,
          ptsDelta: row.pts,
          gpDelta: row.gp,
          prevRank: null,
          prevPts: null,
        });
      } else {
        result.set(row.teamId, {
          teamId: row.teamId,
          rankDelta: prev.rank - row.rank,
          ptsDelta: row.pts - prev.pts,
          gpDelta: row.gp - prev.gp,
          prevRank: prev.rank,
          prevPts: prev.pts,
        });
      }
    }
  }

  return result;
}

/**
 * Builds a complete, human-auditable calculation breakdown for a team at the active replay date.
 */
export function buildTeamCalculationAudit(
  teamId: string,
  projectedSnapshot: TournamentSnapshot,
  groupName: string,
  row: ComputedTeamStanding,
  options: {
    asOfLabel: string;
    spBacktestMode: SpBacktestMode;
    estimatedSpTeamIds: Set<string>;
  }
): TeamCalculationAudit {
  const { ruleSet } = projectedSnapshot;
  const maxDiff = ruleSet.goalAverage.maxGoalDiffPerGame;
  const isTier1 = projectedSnapshot.syncMeta.dataTier === "tier1-public";

  const games: TeamGameAuditRow[] = [];

  for (const g of projectedSnapshot.games) {
    if (g.isPlayoff || !isGameCompleted(g)) continue;
    const isHome = g.homeTeamId === teamId;
    const isAway = g.awayTeamId === teamId;
    if (!isHome && !isAway) continue;

    const goalsFor = isHome ? g.homeScore! : g.awayScore!;
    const goalsAgainst = isHome ? g.awayScore! : g.homeScore!;
    const opponentName = isHome ? g.awayTeamName : g.homeTeamName;

    const { cappedGf, cappedGa } = computeCappedGoals(
      goalsFor,
      goalsAgainst,
      maxDiff
    );
    const capApplied = cappedGf !== goalsFor || cappedGa !== goalsAgainst;

    let result: "W" | "L" | "T" = "T";
    let gamePts = ruleSet.points.tie;
    if (goalsFor > goalsAgainst) {
      result = "W";
      gamePts = ruleSet.points.win;
    } else if (goalsFor < goalsAgainst) {
      result = "L";
      gamePts = ruleSet.points.loss;
    }

    const pen = isHome ? g.homePenalties : g.awayPenalties;
    let spNote = "Tier 1 cumulative";
    if (!ruleSet.sportsmanship.enabled) {
      spNote = "Excluded";
    } else if (options.spBacktestMode === "zero") {
      spNote = "0 SP (disabled)";
    } else if (options.spBacktestMode === "full") {
      spNote = "+1 SP (full mode)";
    } else if (pen) {
      const spPts = evaluateSportsmanshipPoint(
        pen.pim,
        pen.hasDisqualifyingPenalty,
        ruleSet,
        pen.sportsmanshipAwarded
      );
      spNote =
        spPts > 0
          ? `+${spPts} SP (${pen.pim} PIM)`
          : `0 SP (${pen.hasDisqualifyingPenalty ? pen.disqualifyingNote || "Disqualifying" : `${pen.pim} PIM`})`;
    } else if (!options.estimatedSpTeamIds.has(teamId)) {
      spNote = row.sp === row.gp ? "+1 SP (exact)" : "0 SP (exact)";
    } else {
      spNote = "Prorated (Tier 1)";
    }

    games.push({
      gameId: g.id,
      gameNumber: g.gameNumber,
      dateLabel: g.dateLabel,
      opponentName,
      isHome,
      goalsFor,
      goalsAgainst,
      cappedGf,
      cappedGa,
      capApplied,
      result,
      gamePts,
      spNote,
    });
  }

  const spEnabled = ruleSet.sportsmanship.enabled;
  const spPart = spEnabled
    ? ` + ${row.sp}SP×${ruleSet.sportsmanship.points}`
    : "";
  const pointsFormula = `${row.w}W×${ruleSet.points.win} + ${row.t}T×${ruleSet.points.tie}${spPart} = ${row.pts} PTS`;
  const denom = row.cappedGf + row.cappedGa;
  const goalAvgFormula =
    denom > 0
      ? `${row.cappedGf} ÷ (${row.cappedGf} + ${row.cappedGa}) = ${row.goalAvgFormatted}`
      : `0 ÷ 0 = .000`;

  return {
    teamId,
    teamName: row.teamName,
    groupName,
    asOfLabel: options.asOfLabel,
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
    goalAvgFormatted: row.goalAvgFormatted,
    pim: row.pim,
    pointsFormula,
    goalAvgFormula,
    tieBreakReason: row.tieBreakReason,
    sportsmanshipEnabled: spEnabled,
    spIsEstimated: spEnabled && options.estimatedSpTeamIds.has(teamId),
    spBacktestMode: options.spBacktestMode,
    pimNote: isTier1
      ? "Final tournament PIM (Tier 1 public scrape)"
      : "Exact per-game PIM (Tier 2 Spordle API)",
    games,
  };
}
