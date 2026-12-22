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
import { U18C_GOLD_CLASSIC_RULES } from "@/lib/rules/presets";
import type {
  ScrapedGame,
  ScrapedTeamStanding,
  TournamentSnapshot,
} from "@/lib/types";

function makeTeam(
  id: string,
  name: string,
  sp: number,
  pim: number
): ScrapedTeamStanding {
  return {
    teamId: id,
    teamName: name,
    gp: 0,
    w: 0,
    rw: 0,
    otw: 0,
    sow: 0,
    t: 0,
    l: 0,
    rl: 0,
    otl: 0,
    sol: 0,
    sp,
    pts: 0,
    gf: 0,
    ga: 0,
    diff: 0,
    pim,
    pimPerGp: "0:00",
  };
}

function makeGame(
  id: string,
  dateLabel: string,
  isoDate: string,
  homeId: string,
  awayId: string,
  homeScore: number | null,
  awayScore: number | null,
  extra?: Partial<ScrapedGame>
): ScrapedGame {
  return {
    id,
    gameNumber: id,
    dateLabel,
    isoDate,
    timeLabel: "12:00 pm",
    status: homeScore !== null && awayScore !== null ? "final" : "scheduled",
    statusRaw: homeScore !== null && awayScore !== null ? "FINAL" : "SCHEDULED",
    venue: "Tournament Arena",
    rink: "Rink 1",
    playoffLabel: null,
    isPlayoff: false,
    homeTeamId: homeId,
    homeTeamName: homeId,
    homeScore,
    awayTeamId: awayId,
    awayTeamName: awayId,
    awayScore,
    ...extra,
  };
}

function makeSyntheticSnapshot(
  games: ScrapedGame[],
  teams: ScrapedTeamStanding[],
  dataTier: "tier1-public" | "tier2-full" = "tier1-public"
): TournamentSnapshot {
  return {
    scheduleId: "test-replay",
    title: "Test Tournament",
    seasonLabel: "2026-27",
    dateRangeLabel: "Dec 30 - Jan 2",
    sourceUrl: "https://example.com",
    scrapedAt: "2026-12-21T00:00:00.000Z",
    pollingIntervalSeconds: 60,
    teams,
    games,
    groups: [
      {
        id: "group-a",
        name: "Group A",
        teamIds: teams.map((t) => t.teamId),
      },
    ],
    ruleSet: U18C_GOLD_CLASSIC_RULES,
    syncMeta: {
      source: "fixture",
      dataTier,
      stale: false,
      lastError: null,
      daysScraped: 3,
    },
  };
}

function loadGoldClassicSnapshot(): TournamentSnapshot {
  const fp = path.join(process.cwd(), "data/schedule-202755.json");
  return JSON.parse(fs.readFileSync(fp, "utf-8")) as TournamentSnapshot;
}

describe("Date-Replay & Calculation Audit Engine", () => {
  it("extracts chronological dates across ISO dates, month rollovers, and weekday labels", () => {
    const teams = [makeTeam("A", "Alpha", 2, 10), makeTeam("B", "Bravo", 2, 10)];

    // ISO dates out of order
    const isoSnap = makeSyntheticSnapshot(
      [
        makeGame("g2", "Sun Dec 20", "2026-12-20", "A", "B", 3, 1),
        makeGame("g1", "Sat Dec 19", "2026-12-19", "B", "A", 2, 2),
      ],
      teams
    );
    expect(extractTournamentDays(isoSnap).map((d) => d.dateKey)).toEqual([
      "2026-12-19",
      "2026-12-20",
    ]);

    // Month + Year rollover ("Dec 30" -> "Jan 2")
    const rolloverSnap = makeSyntheticSnapshot(
      [
        makeGame("g3", "Jan 2", "Jan 2", "A", "B", 4, 1),
        makeGame("g1", "Dec 30", "Dec 30", "A", "B", 2, 1),
        makeGame("g2", "Dec 31", "Dec 31", "B", "A", 1, 1),
      ],
      teams
    );
    expect(extractTournamentDays(rolloverSnap).map((d) => d.label)).toEqual([
      "Dec 30",
      "Dec 31",
      "Jan 2",
    ]);

    // Weekday + day rollover ("Mon 30" -> "Thu 2")
    const dayNumRollover = makeSyntheticSnapshot(
      [
        makeGame("g3", "Thu 2", "Thu 2", "A", "B", 4, 1),
        makeGame("g1", "Mon 30", "Mon 30", "A", "B", 2, 1),
        makeGame("g2", "Tue 31", "Tue 31", "B", "A", 1, 1),
      ],
      teams
    );
    expect(extractTournamentDays(dayNumRollover).map((d) => d.label)).toEqual([
      "Mon 30",
      "Tue 31",
      "Thu 2",
    ]);
  });

  it("uses exact per-game Tier 2 SP and PIM automatically when per-game penalty sheets exist", () => {
    const teams = [
      makeTeam("A", "Alpha", 99, 99), // ignored when Tier 2 penalties exist
      makeTeam("B", "Bravo", 0, 99),
    ];
    const games = [
      makeGame("g1", "Thu 12", "2026-11-12", "A", "B", 3, 2, {
        homePenalties: { pim: 8, hasDisqualifyingPenalty: false }, // +1 SP
        awayPenalties: { pim: 16, hasDisqualifyingPenalty: false }, // 0 SP
      }),
      makeGame("g2", "Fri 13", "2026-11-13", "B", "A", 4, 1, {
        homePenalties: { pim: 6, hasDisqualifyingPenalty: false }, // +1 SP
        awayPenalties: { pim: 10, hasDisqualifyingPenalty: true, disqualifyingNote: "Misconduct" }, // 0 SP
      }),
    ];
    const snap = makeSyntheticSnapshot(games, teams, "tier2-full");

    // Even if caller passes "zero", Tier 2 exact per-game penalties take precedence
    const thuProj = projectSnapshotAsOfDate(snap, "2026-11-12", "zero");
    expect(thuProj.usesTier2ExactSp).toBe(true);
    expect(thuProj.spMode).toBe("tier2-exact");
    expect(thuProj.spEstimatedByTeam["A"]).toBe(false);
    expect(thuProj.spEstimatedByTeam["B"]).toBe(false);

    const thuStandings = computeAllGroupStandings(thuProj.snapshot);
    const alphaThu = thuStandings[0].rows.find((r) => r.teamId === "A")!;
    const bravoThu = thuStandings[0].rows.find((r) => r.teamId === "B")!;
    expect(alphaThu.sp).toBe(1);
    expect(alphaThu.pts).toBe(3);
    expect(alphaThu.pim).toBe(8);
    expect(bravoThu.sp).toBe(0);
    expect(bravoThu.pts).toBe(0);
    expect(bravoThu.pim).toBe(16);

    const audit = buildTeamCalculationAudit("A", thuProj.snapshot, thuStandings[0], {
      spMode: thuProj.spMode,
      spIsEstimated: thuProj.spEstimatedByTeam["A"],
    })!;
    expect(audit.pimLabel).toBe("Per-game PIM (Tier 2)");
    expect(audit.games[0].spAwarded).toBe(1);
    expect(audit.games[0].pim).toBe(8);
  });

  it("computes day-over-day rank climb, points delta, and GP delta accurately", () => {
    const teams = [
      makeTeam("A", "Alpha", 2, 10),
      makeTeam("B", "Bravo", 2, 10),
      makeTeam("C", "Charlie", 2, 10),
    ];
    const games = [
      makeGame("g1", "Thu 12", "2026-11-12", "A", "B", 3, 1),
      makeGame("g2", "Fri 13", "2026-11-13", "C", "A", 4, 1),
      makeGame("g3", "Fri 13", "2026-11-13", "C", "B", 5, 1),
    ];
    const snap = makeSyntheticSnapshot(games, teams, "tier1-public");

    const thuProj = projectSnapshotAsOfDate(snap, "2026-11-12", "zero");
    const friProj = projectSnapshotAsOfDate(snap, "2026-11-13", "zero");
    const thuStandings = computeAllGroupStandings(thuProj.snapshot);
    const friStandings = computeAllGroupStandings(friProj.snapshot);

    // On Thu 12 (0 SP): Alpha 2 PTS (1st), Bravo 0 PTS (2nd), Charlie 0 PTS (3rd)
    expect(thuStandings[0].rows.map((r) => r.teamId)).toEqual(["A", "B", "C"]);
    // On Fri 13 (0 SP): Charlie wins both games -> 4 PTS (1st, climbed from 3rd -> +2!)
    expect(friStandings[0].rows.map((r) => r.teamId)).toEqual(["C", "A", "B"]);

    const diff = computeReplayDayDiff(friStandings, thuStandings);
    expect(diff["C"]).toMatchObject({
      previousRank: 3,
      currentRank: 1,
      rankDelta: 2,
      ptsDelta: 4,
      gpDelta: 2,
    });
    expect(diff["A"]).toMatchObject({
      previousRank: 1,
      currentRank: 2,
      rankDelta: -1,
      ptsDelta: 0,
      gpDelta: 1,
    });
  });

  it("backtests Gold Classic (202755) chronologically across Wed 11 through Sun 15", () => {
    const snap = loadGoldClassicSnapshot();
    const days = extractTournamentDays(snap);

    expect(days.map((d) => d.label)).toEqual([
      "Wed 11",
      "Thu 12",
      "Fri 13",
      "Sat 14",
      "Sun 15",
    ]);
    expect(days.map((d) => d.gameCount)).toEqual([5, 7, 11, 17, 4]);

    // Stepping back to Fri 13 masks Sat 14 & Sun 15 games as scheduled with null scores
    const friProj = projectSnapshotAsOfDate(snap, "Fri 13", "prorated");
    expect(friProj.isLive).toBe(false);
    expect(friProj.completedGamesThroughCutoff).toBe(23); // 5 + 7 + 11
    expect(friProj.remainingGamesAfterCutoff).toBe(21); // 17 + 4

    const satAndSunGames = friProj.snapshot.games.filter(
      (g) => g.dateLabel === "Sat 14" || g.dateLabel === "Sun 15"
    );
    expect(satAndSunGames.length).toBe(21);
    expect(
      satAndSunGames.every(
        (g) =>
          g.status === "scheduled" &&
          g.homeScore === null &&
          g.awayScore === null &&
          !isGameCompleted(g)
      )
    ).toBe(true);

    // Stepping forward to Sun 15 or resetting to Live reproduces exact final standings
    const liveStandings = computeAllGroupStandings(snap);
    const sunStandings = computeAllGroupStandings(
      projectSnapshotAsOfDate(snap, "Sun 15", "prorated").snapshot
    );
    const resetLiveStandings = computeAllGroupStandings(
      projectSnapshotAsOfDate(snap, null, "prorated").snapshot
    );
    expect(sunStandings).toEqual(liveStandings);
    expect(resetLiveStandings).toEqual(liveStandings);
  });

  it("applies Tier 1 SP backtest modes (Prorated, 0 SP, Full SP) and Est. SP flags on Gold Classic", () => {
    const snap = loadGoldClassicSnapshot();

    // Coquitlam MHA U18 C2 (177911) earned 2 SP across 4 RR games -> partial cumulative SP
    // Burnaby MHA U18 C2 (177926) earned 4/4 RR SP -> exact on every day
    const friProrated = projectSnapshotAsOfDate(snap, "Fri 13", "prorated");
    expect(friProrated.spEstimatedByTeam["177911"]).toBe(true);
    expect(friProrated.spEstimatedByTeam["177926"]).toBe(false);

    // On Sat 14 all 4 RR games are finished -> partial team is no longer estimated
    const satProrated = projectSnapshotAsOfDate(snap, "Sat 14", "prorated");
    expect(satProrated.spEstimatedByTeam["177911"]).toBe(false);

    // Game Points Only (0 SP) mode: every team's SP is 0 and PTS === W*2 + T*1
    const friZero = projectSnapshotAsOfDate(snap, "Fri 13", "zero");
    const friZeroStandings = computeAllGroupStandings(friZero.snapshot);
    for (const grp of friZeroStandings) {
      for (const row of grp.rows) {
        expect(row.sp).toBe(0);
        expect(row.pts).toBe(row.w * 2 + row.t);
        expect(friZero.spEstimatedByTeam[row.teamId]).toBe(false);
      }
    }

    // Full SP (+1/game) mode: every team's SP === gp
    const friFull = projectSnapshotAsOfDate(snap, "Fri 13", "full");
    const friFullStandings = computeAllGroupStandings(friFull.snapshot);
    for (const grp of friFullStandings) {
      for (const row of grp.rows) {
        expect(row.sp).toBe(row.gp);
        expect(row.pts).toBe(row.w * 2 + row.t + row.gp);
      }
    }
  });

  it("audits +6 Goal Average cap on Burnaby's 10-1 blowout and computes Saturday scenarios on Fri 13", () => {
    const snap = loadGoldClassicSnapshot();
    const friProj = projectSnapshotAsOfDate(snap, "Fri 13", "prorated");
    const friStandings = computeAllGroupStandings(friProj.snapshot);

    const goldGroup = friProj.snapshot.groups.find((g) =>
      g.teamIds.includes("177926")
    )!;
    const goldStandings = friStandings.find((g) => g.groupId === goldGroup.id)!;

    const audit = buildTeamCalculationAudit(
      "177926",
      friProj.snapshot,
      goldStandings,
      {
        spMode: friProj.spMode,
        spIsEstimated: friProj.spEstimatedByTeam["177926"],
      }
    )!;

    expect(audit.teamName).toBe("BURNABY MHA U18 C2");
    expect(audit.games.length).toBe(3);
    expect(audit.pointsFormula).toBe("3×2 + 0×1 + 3×1 = 9 PTS");
    expect(audit.goalAvgFormula).toBe("23 / (23 + 7) = .767");
    expect(audit.pimLabel).toBe("Final PIM (Tier 1)");

    // Blowout game on Fri 13: 10-1 raw -> 7-1 capped (+6 cap applied)
    const blowout = audit.games.find((g) => g.rawScore === "10–1")!;
    expect(blowout).toBeDefined();
    expect(blowout.cappedScore).toBe("7–1");
    expect(blowout.capApplied).toBe(true);

    // Saturday round-robin game remains unplayed on Fri 13 -> "What the last game means" appears
    const scenarioBlock = computeLastGameScenarios(
      "177926",
      goldGroup,
      friProj.snapshot.teams,
      friProj.snapshot.games,
      friProj.snapshot.ruleSet
    );
    expect(scenarioBlock.title).toBe("What the last game means");
    expect(scenarioBlock.scenarios.length).toBeGreaterThanOrEqual(3);
  });
});
