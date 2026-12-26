import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  buildTeamCalculationAudit,
  computeReplayDayDiff,
  extractTournamentDays,
  projectSnapshotAsOfDate,
} from "@/lib/engine/date-replay";
import {
  computeAllGroupStandings,
  computeLastGameScenarios,
  isGameCompleted,
} from "@/lib/engine/standings";
import type { TournamentSnapshot } from "@/lib/types";

function loadGoldClassic(): TournamentSnapshot {
  const fp = path.join(process.cwd(), "data/schedule-202755.json");
  return JSON.parse(fs.readFileSync(fp, "utf-8")) as TournamentSnapshot;
}

describe("Date Replay & Backtesting Engine (Gold Classic 202755)", () => {
  it("extracts all 5 tournament days in strict chronological order (Wed 11 -> Sun 15)", () => {
    const snap = loadGoldClassic();
    const days = extractTournamentDays(snap.games);

    expect(days.map((d) => d.label)).toEqual([
      "Wed 11",
      "Thu 12",
      "Fri 13",
      "Sat 14",
      "Sun 15",
    ]);
    expect(days.reduce((sum, d) => sum + d.gameCount, 0)).toBe(44);
    expect(days[4].playoffCount).toBe(4);
    expect(days[0].playoffCount).toBe(0);
  });

  it("masks future games as scheduled when projecting as of Fri 13 and unlocks 'What the last game means' scenarios", () => {
    const snap = loadGoldClassic();
    const days = extractTournamentDays(snap.games);
    const friKey = days.find((d) => d.label === "Fri 13")!.key;

    const proj = projectSnapshotAsOfDate(snap, friKey, "prorated");
    expect(proj.isReplaying).toBe(true);
    expect(proj.asOfLabel).toBe("Through Fri 13");

    const satSunGames = proj.snapshot.games.filter(
      (g) => g.dateLabel === "Sat 14" || g.dateLabel === "Sun 15"
    );
    expect(satSunGames.length).toBeGreaterThan(0);
    expect(satSunGames.every((g) => g.status === "scheduled")).toBe(true);
    expect(satSunGames.every((g) => g.homeScore === null && g.awayScore === null)).toBe(true);

    const wedToFriCompleted = proj.snapshot.games.filter(
      (g) =>
        (g.dateLabel === "Wed 11" ||
          g.dateLabel === "Thu 12" ||
          g.dateLabel === "Fri 13") &&
        isGameCompleted(g)
    );
    expect(wedToFriCompleted.length).toBe(
      days[0].gameCount + days[1].gameCount + days[2].gameCount
    );

    // Every Gold Group team still has Saturday round-robin play remaining on Friday night
    const goldGroup = proj.snapshot.groups[0];
    const scenarioResult = computeLastGameScenarios(
      goldGroup.teamIds[0],
      goldGroup,
      proj.snapshot.teams,
      proj.snapshot.games,
      proj.snapshot.ruleSet
    );
    expect(scenarioResult.title).toBe("What the last game means");
    expect(scenarioResult.scenarios.length).toBeGreaterThan(0);
  });

  it("computes accurate day-over-day rank, points, and GP deltas across Thu 12 -> Fri 13", () => {
    const snap = loadGoldClassic();
    const days = extractTournamentDays(snap.games);
    const thuProj = projectSnapshotAsOfDate(snap, days[1].key, "prorated");
    const friProj = projectSnapshotAsOfDate(snap, days[2].key, "prorated");

    const thuStandings = computeAllGroupStandings(thuProj.snapshot);
    const friStandings = computeAllGroupStandings(friProj.snapshot);
    const deltas = computeReplayDayDiff(friStandings, thuStandings);

    expect(deltas.size).toBe(20);
    // At least one team played on Friday and gained GP and points
    const anyPlayedFri = Array.from(deltas.values()).some(
      (d) => d.gpDelta > 0 && d.ptsDelta > 0
    );
    expect(anyPlayedFri).toBe(true);

    // Verify rankDelta sign convention: prevRank - currRank
    for (const grp of friStandings) {
      const thuGrp = thuStandings.find((g) => g.groupId === grp.groupId)!;
      for (const row of grp.rows) {
        const prevRow = thuGrp.rows.find((r) => r.teamId === row.teamId)!;
        const delta = deltas.get(row.teamId)!;
        expect(delta.rankDelta).toBe(prevRow.rank - row.rank);
        expect(delta.ptsDelta).toBe(row.pts - prevRow.pts);
        expect(delta.gpDelta).toBe(row.gp - prevRow.gp);
      }
    }
  });

  it("supports Tier 1 SP backtest modes (prorated, zero, full) and uses exact Tier 2 SP by default", () => {
    const snap = loadGoldClassic();
    const days = extractTournamentDays(snap.games);
    const friKey = days[2].key;

    // Tier 2 snapshot (202755 via Spordle API): exact per-game SP -> zero estimated teams
    const tier2Default = projectSnapshotAsOfDate(snap, friKey, "prorated");
    expect(tier2Default.estimatedSpTeamIds.size).toBe(0);

    // Zero SP mode sets all SP to 0 (pure W*2 + T*1)
    const zeroProj = projectSnapshotAsOfDate(snap, friKey, "zero");
    const zeroStandings = computeAllGroupStandings(zeroProj.snapshot);
    for (const grp of zeroStandings) {
      for (const row of grp.rows) {
        expect(row.sp).toBe(0);
        expect(row.pts).toBe(row.w * 2 + row.t);
      }
    }

    // Full SP mode awards +1 SP per completed game
    const fullProj = projectSnapshotAsOfDate(snap, friKey, "full");
    const fullStandings = computeAllGroupStandings(fullProj.snapshot);
    for (const grp of fullStandings) {
      for (const row of grp.rows) {
        expect(row.sp).toBe(row.gp);
        expect(row.pts).toBe(row.w * 2 + row.t + row.gp);
      }
    }

    // Tier 1 partial cumulative SP marks intermediate days as estimated
    const tier1Snap: TournamentSnapshot = {
      ...snap,
      games: snap.games.map((g) => ({
        ...g,
        homePenalties: undefined,
        awayPenalties: undefined,
      })),
      syncMeta: {
        ...snap.syncMeta,
        source: "pcaha-public-scrape",
        dataTier: "tier1-public",
      },
    };
    const tier1Proj = projectSnapshotAsOfDate(tier1Snap, friKey, "prorated");
    expect(tier1Proj.estimatedSpTeamIds.size).toBeGreaterThan(0);
  });

  it("builds a complete Calculation Audit with +6 cap breakdown and exact formulas", () => {
    const snap = loadGoldClassic();
    const standings = computeAllGroupStandings(snap);

    // Find a blowout game (|homeScore - awayScore| > 6) in round robin
    const blowout = snap.games.find(
      (g) =>
        !g.isPlayoff &&
        isGameCompleted(g) &&
        Math.abs(g.homeScore! - g.awayScore!) > 6
    );
    expect(blowout).toBeDefined();

    const teamId = blowout!.homeTeamId;
    const grp = standings.find((g) => g.rows.some((r) => r.teamId === teamId))!;
    const row = grp.rows.find((r) => r.teamId === teamId)!;

    const audit = buildTeamCalculationAudit(teamId, snap, grp.groupName, row, {
      asOfLabel: "Live / All games",
      spBacktestMode: "prorated",
      estimatedSpTeamIds: new Set(),
    });

    expect(audit.games.some((g) => g.capApplied)).toBe(true);
    expect(audit.pointsFormula).toContain(`= ${row.pts} PTS`);
    expect(audit.goalAvgFormula).toContain(`= ${row.goalAvgFormatted}`);
    expect(audit.sportsmanshipEnabled).toBe(true);
    expect(audit.spIsEstimated).toBe(false);
    expect(audit.pimNote).toContain("Tier 2");
  });

  it("bypasses SP proration and SP backtest overrides and reports excluded SP in audit when sportsmanship rule is disabled", () => {
    const snap = loadGoldClassic();
    const days = extractTournamentDays(snap.games);
    const friKey = days[2].key;

    // Tier 1 snapshot with sportsmanship rule disabled
    const tier1NoSpSnap: TournamentSnapshot = {
      ...snap,
      ruleSet: {
        ...snap.ruleSet,
        sportsmanship: {
          ...snap.ruleSet.sportsmanship,
          enabled: false,
        },
      },
      games: snap.games.map((g) => ({
        ...g,
        homePenalties: undefined,
        awayPenalties: undefined,
      })),
      syncMeta: {
        ...snap.syncMeta,
        source: "pcaha-public-scrape",
        dataTier: "tier1-public",
      },
    };

    // Even if caller passes "full" or "prorated", SP stays 0 and nothing is marked estimated
    const projProrated = projectSnapshotAsOfDate(tier1NoSpSnap, friKey, "prorated");
    expect(projProrated.estimatedSpTeamIds.size).toBe(0);

    const projFull = projectSnapshotAsOfDate(tier1NoSpSnap, friKey, "full");
    expect(projFull.estimatedSpTeamIds.size).toBe(0);

    const standings = computeAllGroupStandings(projFull.snapshot);
    for (const grp of standings) {
      for (const row of grp.rows) {
        expect(row.sp).toBe(0);
        expect(row.pts).toBe(row.w * 2 + row.t);
      }
    }

    const sampleGroup = standings[0];
    const sampleRow = sampleGroup.rows[0];
    const audit = buildTeamCalculationAudit(
      sampleRow.teamId,
      projFull.snapshot,
      sampleGroup.groupName,
      sampleRow,
      {
        asOfLabel: projFull.asOfLabel,
        spBacktestMode: "full",
        estimatedSpTeamIds: projFull.estimatedSpTeamIds,
      }
    );

    expect(audit.sportsmanshipEnabled).toBe(false);
    expect(audit.spIsEstimated).toBe(false);
    expect(audit.pointsFormula).toBe(
      `${sampleRow.w}W×2 + ${sampleRow.t}T×1 = ${sampleRow.pts} PTS`
    );
    expect(audit.pointsFormula).not.toContain("SP");
    expect(audit.games.every((g) => g.spNote === "Excluded")).toBe(true);
  });

  it("masks homePlayerStats and awayPlayerStats on games after the replay cutoff date", () => {
    const snap = loadGoldClassic();
    const days = extractTournamentDays(snap.games);
    const friKey = days.find((d) => d.label === "Fri 13")!.key;

    const snapWithPlayerStats: TournamentSnapshot = {
      ...snap,
      games: snap.games.map((g) => ({
        ...g,
        homePlayerStats: [
          { jerseyNumber: "10", playerName: "Sample Home", goals: 1, assists: 0, points: 1, pim: 0 },
        ],
        awayPlayerStats: [
          { jerseyNumber: "12", playerName: "Sample Away", goals: 0, assists: 1, points: 1, pim: 2 },
        ],
      })),
    };

    const proj = projectSnapshotAsOfDate(snapWithPlayerStats, friKey, "prorated");
    const maskedFuture = proj.snapshot.games.filter(
      (g) => g.dateLabel === "Sat 14" || g.dateLabel === "Sun 15"
    );
    expect(maskedFuture.length).toBeGreaterThan(0);
    expect(
      maskedFuture.every(
        (g) => g.homePlayerStats === undefined && g.awayPlayerStats === undefined
      )
    ).toBe(true);

    const retainedPast = proj.snapshot.games.filter(
      (g) => g.dateLabel === "Wed 11" || g.dateLabel === "Thu 12" || g.dateLabel === "Fri 13"
    );
    expect(
      retainedPast.every(
        (g) => (g.homePlayerStats?.length ?? 0) === 1 && (g.awayPlayerStats?.length ?? 0) === 1
      )
    ).toBe(true);
  });
});

