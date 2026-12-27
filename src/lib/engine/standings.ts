import type {
  ComputedGroupStandings,
  ComputedTeamStanding,
  LastGameScenario,
  PlayoffBracketMatchup,
  ScrapedGame,
  ScrapedTeamStanding,
  TieBreakerCriterion,
  TournamentGroup,
  TournamentRuleSet,
  TournamentSnapshot,
} from "@/lib/types";

export function formatOrdinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

export function formatGoalAvg(avg: number): string {
  if (!Number.isFinite(avg) || avg <= 0) return ".000";
  if (avg >= 1) return "1.000";
  return avg.toFixed(3).replace(/^0/, "");
}

export function isGameCompleted(g: ScrapedGame): boolean {
  return (
    (g.status === "final" || g.status === "final_ot" || g.status === "final_so") &&
    g.homeScore !== null &&
    g.awayScore !== null
  );
}

/**
 * Applies CMHA +6 max goal differential cap per game for Goal Average computation.
 */
export function computeCappedGoals(
  goalsFor: number,
  goalsAgainst: number,
  maxDiff: number
): { cappedGf: number; cappedGa: number } {
  const diff = goalsFor - goalsAgainst;
  if (diff > maxDiff) {
    return { cappedGf: goalsAgainst + maxDiff, cappedGa: goalsAgainst };
  }
  if (diff < -maxDiff) {
    return { cappedGf: goalsFor, cappedGa: goalsFor + maxDiff };
  }
  return { cappedGf: goalsFor, cappedGa: goalsAgainst };
}

export function calculateGoalAverage(
  cappedGf: number,
  cappedGa: number
): number {
  const denom = cappedGf + cappedGa;
  if (denom <= 0) return 0;
  return cappedGf / denom;
}

export function evaluateSportsmanshipPoint(
  pim: number,
  hasDisqualifyingPenalty: boolean,
  ruleSet: TournamentRuleSet,
  sportsmanshipAwarded?: number
): number {
  if (!ruleSet.sportsmanship.enabled) return 0;
  if (typeof sportsmanshipAwarded === "number") {
    return sportsmanshipAwarded > 0 ? ruleSet.sportsmanship.points : 0;
  }
  if (hasDisqualifyingPenalty) return 0;
  return pim <= ruleSet.sportsmanship.maxPim ? ruleSet.sportsmanship.points : 0;
}

interface RawTeamStats {
  teamId: string;
  teamName: string;
  logoUrl?: string;
  gp: number;
  w: number;
  l: number;
  t: number;
  sp: number;
  pts: number;
  rawGf: number;
  rawGa: number;
  cappedGf: number;
  cappedGa: number;
  goalAvg: number;
  pim: number;
}

/**
 * Computes head-to-head points earned between two teams in round-robin games.
 * Returns positive if teamA beat teamB, negative if teamB beat teamA, 0 if split/tied/unplayed.
 */
function compareHeadToHead(
  teamAId: string,
  teamBId: string,
  rrGames: ScrapedGame[]
): { diff: number; summary: string | null } {
  let aPts = 0;
  let bPts = 0;
  let lastScoreSummary: string | null = null;

  for (const g of rrGames) {
    if (!isGameCompleted(g)) continue;
    const isAHome = g.homeTeamId === teamAId && g.awayTeamId === teamBId;
    const isAAway = g.awayTeamId === teamAId && g.homeTeamId === teamBId;
    if (!isAHome && !isAAway) continue;

    const aGoals = isAHome ? g.homeScore! : g.awayScore!;
    const bGoals = isAHome ? g.awayScore! : g.homeScore!;
    if (aGoals > bGoals) {
      aPts += 2;
      lastScoreSummary = `${aGoals}–${bGoals}`;
    } else if (bGoals > aGoals) {
      bPts += 2;
      lastScoreSummary = `${bGoals}–${aGoals}`;
    } else {
      aPts += 1;
      bPts += 1;
    }
  }

  return { diff: aPts - bPts, summary: lastScoreSummary };
}

function buildTeamStatsForGroup(
  group: TournamentGroup,
  allTeams: ScrapedTeamStanding[],
  rrGames: ScrapedGame[],
  ruleSet: TournamentRuleSet
): RawTeamStats[] {
  const teamSet = new Set(group.teamIds);
  const scrapedMap = new Map(allTeams.map((t) => [t.teamId, t]));
  const groupGames = rrGames.filter(
    (g) => teamSet.has(g.homeTeamId) && teamSet.has(g.awayTeamId)
  );

  const statsMap = new Map<string, RawTeamStats>();
  for (const teamId of group.teamIds) {
    const scraped = scrapedMap.get(teamId);
    statsMap.set(teamId, {
      teamId,
      teamName: scraped?.teamName ?? teamId,
      logoUrl: scraped?.logoUrl,
      gp: 0,
      w: 0,
      l: 0,
      t: 0,
      sp: 0,
      pts: 0,
      rawGf: 0,
      rawGa: 0,
      cappedGf: 0,
      cappedGa: 0,
      goalAvg: 0,
      pim: scraped?.pim ?? 0,
    });
  }

  const completedGroupGames = groupGames.filter(isGameCompleted);
  const allCompletedHaveTier2Penalties =
    completedGroupGames.length > 0 &&
    completedGroupGames.every((g) => Boolean(g.homePenalties && g.awayPenalties));

  for (const g of groupGames) {
    if (!isGameCompleted(g)) continue;
    const home = statsMap.get(g.homeTeamId);
    const away = statsMap.get(g.awayTeamId);
    if (!home || !away) continue;

    const hs = g.homeScore!;
    const as = g.awayScore!;
    home.gp += 1;
    away.gp += 1;
    home.rawGf += hs;
    home.rawGa += as;
    away.rawGf += as;
    away.rawGa += hs;

    const homeCap = computeCappedGoals(
      hs,
      as,
      ruleSet.goalAverage.maxGoalDiffPerGame
    );
    const awayCap = computeCappedGoals(
      as,
      hs,
      ruleSet.goalAverage.maxGoalDiffPerGame
    );
    home.cappedGf += homeCap.cappedGf;
    home.cappedGa += homeCap.cappedGa;
    away.cappedGf += awayCap.cappedGf;
    away.cappedGa += awayCap.cappedGa;

    if (hs > as) {
      home.w += 1;
      away.l += 1;
    } else if (as > hs) {
      away.w += 1;
      home.l += 1;
    } else {
      home.t += 1;
      away.t += 1;
    }

    if (allCompletedHaveTier2Penalties && g.homePenalties && g.awayPenalties) {
      home.sp += evaluateSportsmanshipPoint(
        g.homePenalties.pim,
        g.homePenalties.hasDisqualifyingPenalty,
        ruleSet,
        g.homePenalties.sportsmanshipAwarded
      );
      away.sp += evaluateSportsmanshipPoint(
        g.awayPenalties.pim,
        g.awayPenalties.hasDisqualifyingPenalty,
        ruleSet,
        g.awayPenalties.sportsmanshipAwarded
      );
    }
  }

  for (const st of statsMap.values()) {
    const scraped = scrapedMap.get(st.teamId);
    if (allCompletedHaveTier2Penalties) {
      st.pim = groupGames.reduce((acc, g) => {
        if (!isGameCompleted(g)) return acc;
        if (g.homeTeamId === st.teamId && g.homePenalties) {
          return acc + g.homePenalties.pim;
        }
        if (g.awayTeamId === st.teamId && g.awayPenalties) {
          return acc + g.awayPenalties.pim;
        }
        return acc;
      }, 0);
    } else if (scraped) {
      // Tier 1 public scrape: Spordle Standings gives authoritative cumulative SP and PIM.
      // Cap SP at round-robin GP (in case scraped Standings includes playoff games' SP).
      if (!ruleSet.sportsmanship.enabled) {
        st.sp = 0;
      } else if (scraped.sp !== null) {
        st.sp = Math.min(scraped.sp, st.gp);
      } else {
        st.sp = 0;
      }
      st.pim = scraped.pim;
    }

    st.pts =
      st.w * ruleSet.points.win +
      st.t * ruleSet.points.tie +
      st.l * ruleSet.points.loss +
      (ruleSet.sportsmanship.enabled ? st.sp * ruleSet.sportsmanship.points : 0);

    st.goalAvg = calculateGoalAverage(st.cappedGf, st.cappedGa);
  }

  return Array.from(statsMap.values());
}

function resolveTiedBucket(
  bucket: RawTeamStats[],
  rrGames: ScrapedGame[],
  ruleSet: TournamentRuleSet,
  coinTossOrder?: string[]
): {
  ordered: RawTeamStats[];
  reasons: Map<string, string | null>;
  coinTossPendingIds: Set<string>;
} {
  const reasons = new Map<string, string | null>();
  const coinTossPendingIds = new Set<string>();

  if (bucket.length <= 1) {
    return { ordered: bucket, reasons, coinTossPendingIds };
  }

  const criteria: TieBreakerCriterion[] =
    bucket.length === 2
      ? ruleSet.tieBreakers.twoTeam
      : ruleSet.tieBreakers.multiTeam;

  // Two-team deterministic resolution
  if (bucket.length === 2) {
    const [a, b] = bucket;
    for (const c of criteria) {
      if (c === "headToHead") {
        const h2h = compareHeadToHead(a.teamId, b.teamId, rrGames);
        if (h2h.diff !== 0) {
          const winner = h2h.diff > 0 ? a : b;
          const loser = h2h.diff > 0 ? b : a;
          const scoreStr = h2h.summary ? ` (${h2h.summary})` : "";
          reasons.set(
            winner.teamId,
            `Won head-to-head vs. ${loser.teamName}${scoreStr}`
          );
          reasons.set(
            loser.teamId,
            `Lost head-to-head vs. ${winner.teamName}${scoreStr}`
          );
          return { ordered: [winner, loser], reasons, coinTossPendingIds };
        }
      } else if (c === "mostWins") {
        if (a.w !== b.w) {
          const winner = a.w > b.w ? a : b;
          const loser = a.w > b.w ? b : a;
          reasons.set(
            winner.teamId,
            `More wins (${winner.w} vs. ${loser.w})`
          );
          reasons.set(
            loser.teamId,
            `Fewer wins (${loser.w} vs. ${winner.w})`
          );
          return { ordered: [winner, loser], reasons, coinTossPendingIds };
        }
      } else if (c === "bestGoalAverage") {
        if (Math.abs(a.goalAvg - b.goalAvg) > 1e-9) {
          const winner = a.goalAvg > b.goalAvg ? a : b;
          const loser = a.goalAvg > b.goalAvg ? b : a;
          reasons.set(
            winner.teamId,
            `Higher goal avg (${formatGoalAvg(winner.goalAvg)} vs. ${formatGoalAvg(loser.goalAvg)})`
          );
          reasons.set(
            loser.teamId,
            `Lower goal avg (${formatGoalAvg(loser.goalAvg)} vs. ${formatGoalAvg(winner.goalAvg)})`
          );
          return { ordered: [winner, loser], reasons, coinTossPendingIds };
        }
      } else if (c === "fewestPim") {
        if (a.pim !== b.pim) {
          const winner = a.pim < b.pim ? a : b;
          const loser = a.pim < b.pim ? b : a;
          reasons.set(
            winner.teamId,
            `Fewer PIM (${winner.pim} vs. ${loser.pim})`
          );
          reasons.set(
            loser.teamId,
            `More PIM (${loser.pim} vs. ${winner.pim})`
          );
          return { ordered: [winner, loser], reasons, coinTossPendingIds };
        }
      } else if (c === "coinToss") {
        if (coinTossOrder && coinTossOrder.length > 0) {
          const ia = coinTossOrder.indexOf(a.teamId);
          const ib = coinTossOrder.indexOf(b.teamId);
          if (ia !== -1 && ib !== -1 && ia !== ib) {
            const winner = ia < ib ? a : b;
            const loser = ia < ib ? b : a;
            reasons.set(winner.teamId, "Coin toss winner");
            reasons.set(loser.teamId, "Coin toss runner-up");
            return { ordered: [winner, loser], reasons, coinTossPendingIds };
          }
        }
        coinTossPendingIds.add(a.teamId);
        coinTossPendingIds.add(b.teamId);
        reasons.set(a.teamId, "Tied — Coin toss pending");
        reasons.set(b.teamId, "Tied — Coin toss pending");
        const alpha = [a, b].sort((x, y) => x.teamName.localeCompare(y.teamName));
        return { ordered: alpha, reasons, coinTossPendingIds };
      }
    }
  }

  // 3+ teams tied: apply multiTeam criteria strictly in order (Goal Avg -> Fewest PIM -> Coin Toss)
  const ordered = [...bucket].sort((a, b) => {
    for (const c of criteria) {
      if (c === "bestGoalAverage") {
        if (Math.abs(a.goalAvg - b.goalAvg) > 1e-9) {
          return b.goalAvg - a.goalAvg;
        }
      } else if (c === "fewestPim") {
        if (a.pim !== b.pim) return a.pim - b.pim;
      } else if (c === "coinToss" && coinTossOrder) {
        const ia = coinTossOrder.indexOf(a.teamId);
        const ib = coinTossOrder.indexOf(b.teamId);
        if (ia !== -1 && ib !== -1 && ia !== ib) return ia - ib;
      }
    }
    return a.teamName.localeCompare(b.teamName);
  });

  for (const t of ordered) {
    const othersSameAvg = ordered.filter(
      (o) => o.teamId !== t.teamId && Math.abs(o.goalAvg - t.goalAvg) <= 1e-9
    );
    if (othersSameAvg.length === 0) {
      reasons.set(
        t.teamId,
        `${bucket.length}-way tie broken by goal avg (${formatGoalAvg(t.goalAvg)})`
      );
    } else {
      const othersSamePim = othersSameAvg.filter((o) => o.pim === t.pim);
      if (othersSamePim.length === 0) {
        reasons.set(
          t.teamId,
          `${bucket.length}-way tie broken by fewest PIM (${t.pim})`
        );
      } else if (
        coinTossOrder &&
        coinTossOrder.includes(t.teamId)
      ) {
        reasons.set(t.teamId, `${bucket.length}-way tie broken by coin toss`);
      } else {
        coinTossPendingIds.add(t.teamId);
        reasons.set(t.teamId, `${bucket.length}-way tie — Coin toss pending`);
      }
    }
  }

  return { ordered, reasons, coinTossPendingIds };
}

export function computeGroupStandings(
  group: TournamentGroup,
  allTeams: ScrapedTeamStanding[],
  allGames: ScrapedGame[],
  ruleSet: TournamentRuleSet,
  coinTossOrder?: string[]
): ComputedGroupStandings {
  const teamSet = new Set(group.teamIds);
  const rrGames = allGames.filter(
    (g) => !g.isPlayoff && teamSet.has(g.homeTeamId) && teamSet.has(g.awayTeamId)
  );
  const completedCount = rrGames.filter(isGameCompleted).length;

  const rawStats = buildTeamStatsForGroup(group, allTeams, rrGames, ruleSet);

  // Partition by total points descending
  const ptsBuckets = new Map<number, RawTeamStats[]>();
  for (const st of rawStats) {
    const arr = ptsBuckets.get(st.pts) ?? [];
    arr.push(st);
    ptsBuckets.set(st.pts, arr);
  }
  const sortedPtsKeys = Array.from(ptsBuckets.keys()).sort((a, b) => b - a);

  const finalRows: ComputedTeamStanding[] = [];
  let rankCounter = 1;

  if (completedCount === 0) {
    const ordered = [...rawStats].sort((a, b) =>
      a.teamName.localeCompare(b.teamName)
    );
    for (const st of ordered) {
      finalRows.push({
        rank: rankCounter++,
        teamId: st.teamId,
        teamName: st.teamName,
        logoUrl: st.logoUrl,
        gp: st.gp,
        w: st.w,
        l: st.l,
        t: st.t,
        sp: st.sp,
        pts: st.pts,
        rawGf: st.rawGf,
        rawGa: st.rawGa,
        cappedGf: st.cappedGf,
        cappedGa: st.cappedGa,
        goalAvg: st.goalAvg,
        goalAvgFormatted: formatGoalAvg(st.goalAvg),
        pim: st.pim,
        tieBreakReason: null,
        isCoinTossPending: false,
        clinched: false,
        eliminated: false,
      });
    }
  } else {
    for (const pts of sortedPtsKeys) {
      const bucket = ptsBuckets.get(pts)!;
      const { ordered, reasons, coinTossPendingIds } = resolveTiedBucket(
        bucket,
        rrGames,
        ruleSet,
        coinTossOrder
      );
      for (const st of ordered) {
        finalRows.push({
          rank: rankCounter++,
          teamId: st.teamId,
          teamName: st.teamName,
          logoUrl: st.logoUrl,
          gp: st.gp,
          w: st.w,
          l: st.l,
          t: st.t,
          sp: st.sp,
          pts: st.pts,
          rawGf: st.rawGf,
          rawGa: st.rawGa,
          cappedGf: st.cappedGf,
          cappedGa: st.cappedGa,
          goalAvg: st.goalAvg,
          goalAvgFormatted: formatGoalAvg(st.goalAvg),
          pim: st.pim,
          tieBreakReason: reasons.get(st.teamId) ?? null,
          isCoinTossPending: coinTossPendingIds.has(st.teamId),
          clinched: false,
          eliminated: false,
        });
      }
    }
  }

  // Remaining round-robin games per team
  const remainingByTeam = new Map<string, number>();
  for (const id of group.teamIds) remainingByTeam.set(id, 0);
  for (const g of rrGames) {
    if (!isGameCompleted(g)) {
      remainingByTeam.set(
        g.homeTeamId,
        (remainingByTeam.get(g.homeTeamId) ?? 0) + 1
      );
      remainingByTeam.set(
        g.awayTeamId,
        (remainingByTeam.get(g.awayTeamId) ?? 0) + 1
      );
    }
  }

  const maxPtsPerGame =
    ruleSet.points.win +
    (ruleSet.sportsmanship.enabled ? ruleSet.sportsmanship.points : 0);

  let clinchedTeamId: string | null = null;
  let clinchedMessage: string | null = null;

  if (finalRows.length >= 2 && completedCount > 0) {
    const leader = finalRows[0];
    const allRemainingZero = rrGames.length > 0 && completedCount === rrGames.length;
    const highestPossibleChaserPts = Math.max(
      ...finalRows
        .slice(1)
        .map((r) => r.pts + (remainingByTeam.get(r.teamId) ?? 0) * maxPtsPerGame)
    );

    if (
      (allRemainingZero && !leader.isCoinTossPending) ||
      leader.pts > highestPossibleChaserPts
    ) {
      leader.clinched = true;
      clinchedTeamId = leader.teamId;
      clinchedMessage = `${leader.teamName} have clinched ${group.name} and advance to the semi-finals.`;
      for (const r of finalRows.slice(1)) {
        r.eliminated = true;
      }
    }
  }

  return {
    groupId: group.id,
    groupName: group.name,
    rows: finalRows,
    clinchedTeamId,
    clinchedMessage,
    roundRobinGamesTotal: rrGames.length,
    roundRobinGamesCompleted: completedCount,
  };
}

export function computeAllGroupStandings(
  snapshot: TournamentSnapshot
): ComputedGroupStandings[] {
  return snapshot.groups.map((grp) =>
    computeGroupStandings(
      grp,
      snapshot.teams,
      snapshot.games,
      snapshot.ruleSet,
      snapshot.coinTossOverrides?.[grp.id]
    )
  );
}

/**
 * Computes a live rank projection message when the team currently has an in-progress game.
 */
export function computeLiveRankProjection(
  teamId: string,
  group: TournamentGroup,
  allTeams: ScrapedTeamStanding[],
  allGames: ScrapedGame[],
  ruleSet: TournamentRuleSet
): string | null {
  const liveGame = allGames.find(
    (g) =>
      !g.isPlayoff &&
      g.status === "live" &&
      g.homeScore !== null &&
      g.awayScore !== null &&
      (g.homeTeamId === teamId || g.awayTeamId === teamId)
  );
  if (!liveGame) return null;

  const currentStandings = computeGroupStandings(
    group,
    allTeams,
    allGames,
    ruleSet
  );
  const currentRow = currentStandings.rows.find((r) => r.teamId === teamId);
  if (!currentRow || currentRow.gp === 0) return null;

  // Simulate the live game finishing with its current score (assuming SP on track if under cap)
  const simulatedGames = allGames.map((g) => {
    if (g.id !== liveGame.id) return g;
    return {
      ...g,
      status: "final" as const,
      homePenalties: g.homePenalties ?? {
        pim: 4,
        hasDisqualifyingPenalty: false,
      },
      awayPenalties: g.awayPenalties ?? {
        pim: 4,
        hasDisqualifyingPenalty: false,
      },
    };
  });

  // For Tier 1 teams without penalties on earlier games, bump SP +1 on projected final
  const simulatedTeams = allTeams.map((t) => {
    if (t.teamId !== liveGame.homeTeamId && t.teamId !== liveGame.awayTeamId) {
      return t;
    }
    return {
      ...t,
      sp: (t.sp ?? 0) + (ruleSet.sportsmanship.enabled ? 1 : 0),
    };
  });

  const projected = computeGroupStandings(
    group,
    simulatedTeams,
    simulatedGames,
    ruleSet
  );
  const projectedRow = projected.rows.find((r) => r.teamId === teamId);
  if (!projectedRow) return null;

  if (projectedRow.rank < currentRow.rank) {
    return `If the live game ends as it stands, ${currentRow.teamName} move to ${formatOrdinal(projectedRow.rank)}.`;
  }
  if (projectedRow.rank > currentRow.rank) {
    return `If the live game ends as it stands, ${currentRow.teamName} drop to ${formatOrdinal(projectedRow.rank)}.`;
  }
  return `If the live game ends as it stands, ${currentRow.teamName} stay ${formatOrdinal(projectedRow.rank)}.`;
}

export function applySportsmanshipRule(
  snapshot: TournamentSnapshot,
  enabled: boolean
): TournamentSnapshot {
  if (snapshot.ruleSet.sportsmanship.enabled === enabled) {
    return snapshot;
  }
  return {
    ...snapshot,
    ruleSet: {
      ...snapshot.ruleSet,
      sportsmanship: {
        ...snapshot.ruleSet.sportsmanship,
        enabled,
      },
    },
  };
}

/**
 * Computes "What the last game means" scenarios for a team's remaining/live round-robin game,
 * or summarizes how the team finished if all round-robin games are complete.
 */
export function computeLastGameScenarios(
  teamId: string,
  group: TournamentGroup,
  allTeams: ScrapedTeamStanding[],
  allGames: ScrapedGame[],
  ruleSet: TournamentRuleSet
): { title: string; scenarios: LastGameScenario[] } {
  const teamSet = new Set(group.teamIds);
  const groupRR = allGames.filter(
    (g) => !g.isPlayoff && teamSet.has(g.homeTeamId) && teamSet.has(g.awayTeamId)
  );
  const teamRR = groupRR.filter(
    (g) => g.homeTeamId === teamId || g.awayTeamId === teamId
  );
  const completedTeamGames = teamRR.filter(isGameCompleted);
  if (completedTeamGames.length === 0) {
    return { title: "What the last game means", scenarios: [] };
  }
  const remainingTeamGames = teamRR.filter((g) => !isGameCompleted(g));
  const spEnabled = ruleSet.sportsmanship.enabled;

  // If round robin is complete, summarize final placement & tie-break status cleanly
  if (remainingTeamGames.length === 0) {
    const standings = computeGroupStandings(group, allTeams, allGames, ruleSet);
    const row = standings.rows.find((r) => r.teamId === teamId);
    if (!row) return { title: "Round robin summary", scenarios: [] };

    const scenarios: LastGameScenario[] = [
      {
        label: "Round-robin finish",
        outcome: row.clinched
          ? `${formatOrdinal(row.rank)} · Advanced to semi-finals`
          : `${formatOrdinal(row.rank)} in ${group.name}`,
        tone: row.clinched ? "positive" : "neutral",
      },
    ];
    if (spEnabled) {
      scenarios.push({
        label: "Sportsmanship points",
        outcome: `${row.sp} of ${row.gp} games earned`,
        tone: row.sp === row.gp && row.gp > 0 ? "positive" : "neutral",
      });
    }
    if (row.tieBreakReason) {
      scenarios.push({
        label: "Tie-breaker applied",
        outcome: row.tieBreakReason,
        tone: row.rank === 1 ? "positive" : "neutral",
      });
    }
    return { title: "Round robin summary", scenarios };
  }

  // Simulate the next/last remaining game across Win/Tie and Loss (with SP split when enabled)
  const targetGame = remainingTeamGames[0];
  const isHome = targetGame.homeTeamId === teamId;

  const simulateResult = (
    myGoals: number,
    oppGoals: number,
    mySp: boolean,
    oppSp: boolean
  ): ComputedTeamStanding | undefined => {
    const simGames = allGames.map((g) => {
      if (g.id !== targetGame.id) return g;
      return {
        ...g,
        status: "final" as const,
        homeScore: isHome ? myGoals : oppGoals,
        awayScore: isHome ? oppGoals : myGoals,
      };
    });
    const simTeams = spEnabled
      ? allTeams.map((t) => {
          if (t.teamId === teamId) {
            return { ...t, sp: (t.sp ?? 0) + (mySp ? 1 : 0) };
          }
          const oppId = isHome ? targetGame.awayTeamId : targetGame.homeTeamId;
          if (t.teamId === oppId) {
            return { ...t, sp: (t.sp ?? 0) + (oppSp ? 1 : 0) };
          }
          return t;
        })
      : allTeams;
    const st = computeGroupStandings(group, simTeams, simGames, ruleSet);
    return st.rows.find((r) => r.teamId === teamId);
  };

  const winRow = simulateResult(3, 1, spEnabled, spEnabled);
  const tieRow = simulateResult(2, 2, spEnabled, spEnabled);
  const lossSpRow = spEnabled ? simulateResult(1, 3, true, true) : undefined;
  const lossNoSpRow = simulateResult(1, 3, false, spEnabled);

  const formatOutcome = (row?: ComputedTeamStanding): string => {
    if (!row) return "TBD";
    if (row.tieBreakReason?.toLowerCase().includes("head-to-head")) {
      return `${formatOrdinal(row.rank)} on head-to-head`;
    }
    return `Finish ${formatOrdinal(row.rank)}`;
  };

  const winOrTieSame = winRow && tieRow && winRow.rank === tieRow.rank;
  const scenarios: LastGameScenario[] = [];

  if (winOrTieSame) {
    scenarios.push({
      label: "Win or tie",
      outcome: formatOutcome(winRow),
      tone: winRow!.rank <= 2 ? "positive" : "neutral",
    });
  } else {
    scenarios.push({
      label: "Win",
      outcome: formatOutcome(winRow),
      tone: (winRow?.rank ?? 9) <= 2 ? "positive" : "neutral",
    });
    scenarios.push({
      label: "Tie",
      outcome: formatOutcome(tieRow),
      tone: (tieRow?.rank ?? 9) <= 2 ? "positive" : "neutral",
    });
  }

  if (spEnabled) {
    scenarios.push({
      label: "Loss, plus sportsmanship point",
      outcome: formatOutcome(lossSpRow),
      tone: (lossSpRow?.rank ?? 9) <= 2 ? "positive" : "neutral",
    });
    scenarios.push({
      label: "Loss, no sportsmanship point",
      outcome:
        lossNoSpRow && lossNoSpRow.rank < group.teamIds.length
          ? `${formatOrdinal(lossNoSpRow.rank)} or ${formatOrdinal(lossNoSpRow.rank + 1)}`
          : formatOutcome(lossNoSpRow),
      tone: "neutral",
    });
  } else {
    scenarios.push({
      label: "Loss",
      outcome: formatOutcome(lossNoSpRow),
      tone: "neutral",
    });
  }

  return { title: "What the last game means", scenarios };
}

export function classifyPlayoffRound(
  label: string | null | undefined
): PlayoffBracketMatchup["round"] {
  if (!label) return "semi-final";
  if (/\b(qf|quarter[\s-]*finals?)\b/i.test(label)) return "quarter-final";
  if (/bronze/i.test(label)) return "bronze";
  if (/gold|championship/i.test(label)) return "gold";
  return "semi-final";
}

/**
 * Extracts actual scraped playoff games (Semi-Finals, Bronze Medal, Gold Medal)
 * or projects them from round-robin group winners when playoff games aren't scheduled yet.
 */
export function buildPlayoffBracket(
  snapshot: TournamentSnapshot,
  groupStandings: ComputedGroupStandings[]
): PlayoffBracketMatchup[] {
  const playoffGames = snapshot.games.filter((g) => g.isPlayoff);

  if (playoffGames.length > 0) {
    const orderWeight = {
      "quarter-final": 0,
      "semi-final": 1,
      bronze: 2,
      gold: 3,
    };
    return playoffGames
      .map((g) => ({
        id: g.id,
        round: classifyPlayoffRound(g.playoffLabel),
        label: g.playoffLabel ?? "Playoff",
        homeTeamName: g.homeTeamName,
        homeScore: g.homeScore,
        awayTeamName: g.awayTeamName,
        awayScore: g.awayScore,
        status: g.status,
        dateLabel: g.dateLabel,
        timeLabel: g.timeLabel,
        venue: `${g.venue} · ${g.rink}`,
        gameId: g.id,
      }))
      .sort((a, b) => orderWeight[a.round] - orderWeight[b.round]);
  }

  if (groupStandings.every((gs) => gs.roundRobinGamesCompleted === 0)) {
    return [];
  }

  // Project Semi-Finals from group leaders (1st vs 4th, 2nd vs 3rd)
  const winners = groupStandings
    .map((gs) => gs.rows[0])
    .filter((r): r is ComputedTeamStanding => Boolean(r))
    .sort((a, b) => {
      if (b.pts !== a.pts) return b.pts - a.pts;
      if (b.w !== a.w) return b.w - a.w;
      if (Math.abs(b.goalAvg - a.goalAvg) > 1e-9) return b.goalAvg - a.goalAvg;
      return a.pim - b.pim;
    });

  if (winners.length < 4) return [];

  return [
    {
      id: "proj-sf-1",
      round: "semi-final",
      label: "Semi-Final 1 · 1st vs 4th",
      homeSeed: 1,
      homeTeamName: winners[0].teamName,
      homeScore: null,
      awaySeed: 4,
      awayTeamName: winners[3].teamName,
      awayScore: null,
      status: "scheduled",
    },
    {
      id: "proj-sf-2",
      round: "semi-final",
      label: "Semi-Final 2 · 2nd vs 3rd",
      homeSeed: 2,
      homeTeamName: winners[1].teamName,
      homeScore: null,
      awaySeed: 3,
      awayTeamName: winners[2].teamName,
      awayScore: null,
      status: "scheduled",
    },
    {
      id: "proj-bronze",
      round: "bronze",
      label: "Bronze Medal Game (Higher RR Seed = Home)",
      homeTeamName: "Loser SF 1",
      homeScore: null,
      awayTeamName: "Loser SF 2",
      awayScore: null,
      status: "scheduled",
    },
    {
      id: "proj-gold",
      round: "gold",
      label: "Gold Medal Final (Higher RR Seed = Home)",
      homeTeamName: "Winner SF 1",
      homeScore: null,
      awayTeamName: "Winner SF 2",
      awayScore: null,
      status: "scheduled",
    },
  ];
}

/**
 * For multi-pool tournaments where Spordle leaves elimination/medal games
 * unlabeled (`isPlayoff: false, playoffLabel: null`), infers Semi-Final,
 * Bronze Medal Game, and Gold Medal Game labels from cross-pool games among
 * the top-2 round-robin seeds of each pool (e.g., Merritt 203850 or Pirates Cup 204458).
 *
 * Returns the original snapshot unchanged if playoff games are already labeled,
 * if the tournament has fewer than 2 pools, or if no cross-pool games exist.
 */
export function inferCrossPoolPlayoffGames(
  snapshot: TournamentSnapshot
): TournamentSnapshot {
  if (snapshot.groups.length < 2) return snapshot;
  if (snapshot.games.some((g) => g.isPlayoff)) return snapshot;

  const groupByTeam = new Map<string, string>();
  for (const grp of snapshot.groups) {
    for (const id of grp.teamIds) {
      groupByTeam.set(id, grp.id);
    }
  }

  const hasCrossPool = snapshot.games.some((g) => {
    const hg = groupByTeam.get(g.homeTeamId);
    const ag = groupByTeam.get(g.awayTeamId);
    return Boolean(hg && ag && hg !== ag);
  });
  if (!hasCrossPool) return snapshot;

  const standings = computeAllGroupStandings(snapshot);
  if (standings.some((gs) => gs.roundRobinGamesCompleted === 0)) {
    return snapshot;
  }

  // Top-2 round-robin seeds per pool in a 2-pool format (or top-1 per pool in 4-pool format)
  const advancingPerPool = snapshot.groups.length === 2 ? 2 : 1;
  const advancingSeedIds = new Set<string>();
  for (const gs of standings) {
    for (const row of gs.rows.slice(0, advancingPerPool)) {
      advancingSeedIds.add(row.teamId);
    }
  }
  if (advancingSeedIds.size < 4) return snapshot;

  // Sort candidate games chronologically (preserving schedule order as tie-breaker)
  const indexed = snapshot.games.map((g, idx) => ({ g, idx }));
  indexed.sort((a, b) => {
    const ta = a.g.startTimeIso ? Date.parse(a.g.startTimeIso) : NaN;
    const tb = b.g.startTimeIso ? Date.parse(b.g.startTimeIso) : NaN;
    if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) {
      return ta - tb;
    }
    const da = a.g.isoDate.localeCompare(b.g.isoDate);
    if (da !== 0) return da;
    return a.idx - b.idx;
  });

  const inferredLabels = new Map<string, string>();
  const semiFinalPlayed = new Set<string>();
  const semiFinalWinners = new Set<string>();
  const semiFinalLosers = new Set<string>();
  let lastSemiOrderPos = -1;

  // Pass 1: Identify Semi-Finals (first cross-pool game per advancing seed)
  indexed.forEach(({ g }, pos) => {
    const hg = groupByTeam.get(g.homeTeamId);
    const ag = groupByTeam.get(g.awayTeamId);
    if (!hg || !ag || hg === ag) return;
    if (!advancingSeedIds.has(g.homeTeamId) || !advancingSeedIds.has(g.awayTeamId)) {
      return;
    }
    if (semiFinalPlayed.has(g.homeTeamId) || semiFinalPlayed.has(g.awayTeamId)) {
      return;
    }

    inferredLabels.set(g.id, "Semi-Final");
    semiFinalPlayed.add(g.homeTeamId);
    semiFinalPlayed.add(g.awayTeamId);
    lastSemiOrderPos = Math.max(lastSemiOrderPos, pos);

    if (isGameCompleted(g) && g.homeScore !== null && g.awayScore !== null) {
      if (g.homeScore > g.awayScore) {
        semiFinalWinners.add(g.homeTeamId);
        semiFinalLosers.add(g.awayTeamId);
      } else if (g.awayScore > g.homeScore) {
        semiFinalWinners.add(g.awayTeamId);
        semiFinalLosers.add(g.homeTeamId);
      }
    }
  });

  if (inferredLabels.size === 0) return snapshot;

  // Pass 2: Identify Gold Medal Game (winner vs winner) and Bronze Medal Game (loser vs loser)
  // after Semi-Finals (supports both cross-pool and same-pool finals after upsets)
  indexed.forEach(({ g }, pos) => {
    if (pos <= lastSemiOrderPos || inferredLabels.has(g.id)) return;
    if (
      semiFinalWinners.size === 2 &&
      semiFinalWinners.has(g.homeTeamId) &&
      semiFinalWinners.has(g.awayTeamId)
    ) {
      inferredLabels.set(g.id, "Gold Medal Game");
    } else if (
      semiFinalLosers.size === 2 &&
      semiFinalLosers.has(g.homeTeamId) &&
      semiFinalLosers.has(g.awayTeamId)
    ) {
      inferredLabels.set(g.id, "Bronze Medal Game");
    }
  });

  return {
    ...snapshot,
    games: snapshot.games.map((g) => {
      const label = inferredLabels.get(g.id);
      if (!label) return g;
      return {
        ...g,
        isPlayoff: true,
        playoffLabel: label,
      };
    }),
  };
}

