import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  applySportsmanshipRule,
  buildPlayoffBracket,
  calculateGoalAverage,
  computeAllGroupStandings,
  computeCappedGoals,
  computeGroupStandings,
  computeLastGameScenarios,
  computeLiveRankProjection,
  evaluateSportsmanshipPoint,
  formatGoalAvg,
} from "@/lib/engine/standings";
import { U18C_GOLD_CLASSIC_RULES } from "@/lib/rules/presets";
import type {
  ScrapedGame,
  ScrapedTeamStanding,
  TournamentGroup,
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
  homeId: string,
  awayId: string,
  homeScore: number | null,
  awayScore: number | null,
  status: ScrapedGame["status"] = "final",
  extra?: Partial<ScrapedGame>
): ScrapedGame {
  return {
    id,
    gameNumber: id,
    dateLabel: "Sat 14",
    isoDate: "2026-11-14",
    timeLabel: "12:00 pm",
    status,
    statusRaw: status.toUpperCase(),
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

describe("Tournament Rules & Standings Engine (2026 U18C Gold Classic Rules)", () => {
  it("computes exact PDF Goal Average example: 6 GF, 4 GA -> .600", () => {
    const cap = computeCappedGoals(6, 4, 6);
    expect(cap).toEqual({ cappedGf: 6, cappedGa: 4 });
    const avg = calculateGoalAverage(cap.cappedGf, cap.cappedGa);
    expect(avg).toBeCloseTo(0.6, 5);
    expect(formatGoalAvg(avg)).toBe(".600");
  });

  it("enforces the +6 maximum goal differential cap per game", () => {
    // 10-1 blowout -> winner credited with 7 GF (1 + 6), loser credited with 7 GA
    expect(computeCappedGoals(10, 1, 6)).toEqual({ cappedGf: 7, cappedGa: 1 });
    expect(computeCappedGoals(1, 10, 6)).toEqual({ cappedGf: 1, cappedGa: 7 });
  });

  it("evaluates Sportsmanship Point with 12 PIM cap and disqualifying penalty exclusion", () => {
    expect(evaluateSportsmanshipPoint(12, false, U18C_GOLD_CLASSIC_RULES)).toBe(1);
    expect(evaluateSportsmanshipPoint(14, false, U18C_GOLD_CLASSIC_RULES)).toBe(0);
    // 10 PIM Misconduct still disqualifies SP even though 10 <= 12
    expect(evaluateSportsmanshipPoint(10, true, U18C_GOLD_CLASSIC_RULES)).toBe(0);
  });

  it("resolves 2-team tie via Head-to-Head before Goal Average", () => {
    const group: TournamentGroup = {
      id: "group-a",
      name: "Group A",
      teamIds: ["A", "B", "C"],
    };
    // Both A and B have 1W-1L + 2 SP = 4 PTS. A beat B 2-1, even though B has higher Goal Avg!
    const teams = [
      makeTeam("A", "Alpha", 2, 10),
      makeTeam("B", "Bravo", 2, 8),
      makeTeam("C", "Charlie", 2, 12),
    ];
    const games = [
      makeGame("g1", "A", "B", 2, 1), // A beats B
      makeGame("g2", "B", "C", 6, 0), // B crushes C (big goal avg)
      makeGame("g3", "C", "A", 4, 1), // C beats A
    ];
    // Wait: all 3 teams have 4 PTS here -> test 2-team tie by giving C 0 SP
    teams[2].sp = 0; // C has 2 PTS; A and B tied at 4 PTS
    const standings = computeGroupStandings(
      group,
      teams,
      games,
      U18C_GOLD_CLASSIC_RULES
    );
    expect(standings.rows[0].teamId).toBe("A");
    expect(standings.rows[0].tieBreakReason).toContain("head-to-head");
    expect(standings.rows[1].teamId).toBe("B");
  });

  it("resolves 3-team tie by skipping H2H and Most Wins -> Best Goal Average -> Fewest PIM", () => {
    const group: TournamentGroup = {
      id: "group-a",
      name: "Group A",
      teamIds: ["A", "B", "C"],
    };
    // 3-way tie at 4 PTS (each 1W-1L + 2 SP)
    const teams = [
      makeTeam("A", "Alpha", 2, 20),
      makeTeam("B", "Bravo", 2, 10),
      makeTeam("C", "Charlie", 2, 16),
    ];
    const games = [
      makeGame("g1", "A", "B", 3, 2),
      makeGame("g2", "B", "C", 5, 1), // Bravo gets best goal avg (7/(7+4)=.636)
      makeGame("g3", "C", "A", 2, 1),
    ];
    const standings = computeGroupStandings(
      group,
      teams,
      games,
      U18C_GOLD_CLASSIC_RULES
    );
    expect(standings.rows[0].teamId).toBe("B");
    expect(standings.rows[0].tieBreakReason).toContain("3-way tie broken by goal avg");
  });

  it("computes live rank projection and 'What the last game means' scenarios", () => {
    const group: TournamentGroup = {
      id: "group-a",
      name: "Group A",
      teamIds: ["rockets", "hawks", "comets", "vipers"],
    };
    const teams = [
      makeTeam("rockets", "Rockets", 3, 24),
      makeTeam("hawks", "Hawks", 3, 24),
      makeTeam("comets", "Comets", 2, 12),
      makeTeam("vipers", "Vipers", 0, 30),
    ];
    const games = [
      makeGame("g1", "comets", "hawks", 4, 2, "final"),
      makeGame("g2", "rockets", "vipers", 3, 3, "final"),
      makeGame("g3", "comets", "rockets", 2, 5, "final"),
      makeGame("g4", "hawks", "vipers", 6, 1, "final"),
      makeGame("g5", "hawks", "rockets", 1, 4, "final"),
      makeGame("g6", "comets", "vipers", 2, 1, "live"),
    ];

    const standings = computeGroupStandings(
      group,
      teams,
      games,
      U18C_GOLD_CLASSIC_RULES
    );
    expect(standings.rows.map((r) => [r.teamName, r.pts])).toEqual([
      ["Rockets", 8],
      ["Hawks", 5],
      ["Comets", 4],
      ["Vipers", 1],
    ]);
    expect(standings.clinchedTeamId).toBe("rockets");

    const projection = computeLiveRankProjection(
      "comets",
      group,
      teams,
      games,
      U18C_GOLD_CLASSIC_RULES
    );
    expect(projection).toBe(
      "If the live game ends as it stands, Comets move to 2nd."
    );

    const { scenarios } = computeLastGameScenarios(
      "comets",
      group,
      teams,
      games,
      U18C_GOLD_CLASSIC_RULES
    );
    expect(scenarios[0]).toMatchObject({
      label: "Win or tie",
      outcome: "Finish 2nd",
    });
    expect(scenarios[1]).toMatchObject({
      label: "Loss, plus sportsmanship point",
      outcome: "2nd on head-to-head",
    });
  });

  it("verifies live-scraped PCAHA 202755 schedule partitions into 4 pools and reproduces all 4 real semi-finalists", () => {
    const fp = path.join(process.cwd(), "data/schedule-202755.json");
    if (!fs.existsSync(fp)) return;
    const snap = JSON.parse(fs.readFileSync(fp, "utf-8")) as TournamentSnapshot;

    expect(snap.games.length).toBe(44);
    expect(snap.games.filter((g) => g.isPlayoff).length).toBe(4);
    expect(snap.groups.length).toBe(4);
    expect(snap.groups.every((g) => g.teamIds.length === 5)).toBe(true);

    const standings = computeAllGroupStandings(snap);
    const groupWinners = standings.map((g) => g.rows[0].teamName).sort();
    expect(groupWinners).toEqual([
      "BURNABY MHA U18 C2",
      "COQUITLAM MHA U18 C4",
      "COQUITLAM MHA U18 C5",
      "NORTH VANCOUVER MHA U18 C5",
    ]);

    const bracket = buildPlayoffBracket(snap, standings);
    expect(bracket.length).toBe(4);
    const goldGame = bracket.find((m) => m.round === "gold");
    expect(goldGame?.awayTeamName).toBe("BURNABY MHA U18 C2");
    expect(goldGame?.homeTeamName).toBe("COQUITLAM MHA U18 C4");
    expect(goldGame?.awayScore).toBe(3);
    expect(goldGame?.homeScore).toBe(2);
  });

  it("honors authoritative Spordle sportsmanshipAwarded on Tier 2 per-game penalties", () => {
    // Disqualifying penalty under PIM cap (e.g., regularTimePim 8 <= 12, but Spordle awarded 0 SP)
    expect(
      evaluateSportsmanshipPoint(8, false, U18C_GOLD_CLASSIC_RULES, 0)
    ).toBe(0);
    // Authoritative 1 SP awarded even if OT/total PIM exceeded cap
    expect(
      evaluateSportsmanshipPoint(14, false, U18C_GOLD_CLASSIC_RULES, 1)
    ).toBe(1);

    const group: TournamentGroup = {
      id: "g",
      name: "Group A",
      teamIds: ["a", "b"],
    };
    const teams = [makeTeam("a", "Team A", 0, 0), makeTeam("b", "Team B", 0, 0)];
    const games = [
      makeGame("g1", "a", "b", 4, 2, "final", {
        homePenalties: {
          pim: 6,
          regularTimePim: 6,
          sportsmanshipAwarded: 1,
          hasDisqualifyingPenalty: false,
        },
        awayPenalties: {
          pim: 30,
          regularTimePim: 8,
          sportsmanshipAwarded: 0,
          hasDisqualifyingPenalty: true,
        },
      }),
    ];
    const computed = computeGroupStandings(
      group,
      teams,
      games,
      U18C_GOLD_CLASSIC_RULES
    );
    expect(computed.rows[0].teamId).toBe("a");
    expect(computed.rows[0].sp).toBe(1);
    expect(computed.rows[0].pts).toBe(3); // 2 W + 1 SP
    expect(computed.rows[0].pim).toBe(6);
    expect(computed.rows[1].teamId).toBe("b");
    expect(computed.rows[1].sp).toBe(0);
    expect(computed.rows[1].pts).toBe(0);
    expect(computed.rows[1].pim).toBe(30);
  });

  it("recalculates points, team rankings, and sets sp=0 across Tier 1 & Tier 2 when sportsmanship rule is excluded", () => {
    const noSpRules = {
      ...U18C_GOLD_CLASSIC_RULES,
      sportsmanship: {
        ...U18C_GOLD_CLASSIC_RULES.sportsmanship,
        enabled: false,
      },
    };
    const group: TournamentGroup = {
      id: "group-a",
      name: "Group A",
      teamIds: ["A", "B", "C", "D"],
    };
    // Team A: 2W-1L + 3 SP (7 PTS with SP, 4 PTS without SP)
    // Team B: 2W-0L-1T + 0 SP (5 PTS with SP, 5 PTS without SP)
    const teams = [
      makeTeam("A", "Alpha", 3, 12),
      makeTeam("B", "Bravo", 0, 28),
      makeTeam("C", "Charlie", 2, 16),
      makeTeam("D", "Delta", 1, 20),
    ];
    const games = [
      makeGame("g1", "A", "C", 3, 1), // A wins
      makeGame("g2", "A", "D", 4, 2), // A wins
      makeGame("g3", "A", "B", 1, 2), // B wins
      makeGame("g4", "B", "C", 3, 1), // B wins
      makeGame("g5", "B", "D", 2, 2), // Tie
      makeGame("g6", "C", "D", 2, 1), // C wins
    ];

    const withSp = computeGroupStandings(
      group,
      teams,
      games,
      U18C_GOLD_CLASSIC_RULES
    );
    expect(withSp.rows[0].teamId).toBe("A");
    expect(withSp.rows[0].pts).toBe(7);
    expect(withSp.rows[1].teamId).toBe("B");
    expect(withSp.rows[1].pts).toBe(5);

    const withoutSp = computeGroupStandings(group, teams, games, noSpRules);
    expect(withoutSp.rows[0].teamId).toBe("B");
    expect(withoutSp.rows[0].pts).toBe(5);
    expect(withoutSp.rows[0].sp).toBe(0);
    expect(withoutSp.rows[0].pim).toBe(28); // PIM preserved for tie-breakers
    expect(withoutSp.rows[1].teamId).toBe("A");
    expect(withoutSp.rows[1].pts).toBe(4);
    expect(withoutSp.rows[1].sp).toBe(0);
    expect(withoutSp.rows.every((r) => r.sp === 0)).toBe(true);
  });

  it("adjusts clinching threshold to maxPtsPerGame=2 when sportsmanship rule is excluded", () => {
    const noSpRules = {
      ...U18C_GOLD_CLASSIC_RULES,
      sportsmanship: {
        ...U18C_GOLD_CLASSIC_RULES.sportsmanship,
        enabled: false,
      },
    };
    const group: TournamentGroup = {
      id: "group-a",
      name: "Group A",
      teamIds: ["A", "B", "C"],
    };
    // Leader A finished 2W (4 pts without SP, 4 pts with 0 SP).
    // Chaser B has 1T (1 pt) and 1 game left vs C (0 pts, 1 game left).
    // Trail = 3 pts with 1 game left:
    //   With SP (max 3 pts/game): B can reach 4 pts -> NOT clinched.
    //   Without SP (max 2 pts/game): B can reach at most 3 pts -> A CLINCHED!
    const teams = [
      makeTeam("A", "Alpha", 0, 10),
      makeTeam("B", "Bravo", 0, 10),
      makeTeam("C", "Charlie", 0, 10),
    ];
    const games = [
      makeGame("g1", "A", "B", 3, 1, "final"),
      makeGame("g2", "A", "C", 2, 0, "final"),
      makeGame("g3", "B", "C", 2, 2, "final"),
      makeGame("g4", "B", "C", null, null, "scheduled"),
    ];

    const withSp = computeGroupStandings(
      group,
      teams,
      games,
      U18C_GOLD_CLASSIC_RULES
    );
    expect(withSp.clinchedTeamId).toBeNull();

    const withoutSp = computeGroupStandings(group, teams, games, noSpRules);
    expect(withoutSp.clinchedTeamId).toBe("A");
    expect(withoutSp.rows[0].clinched).toBe(true);
  });

  it("omits Sportsmanship points summary row and emits a single Loss scenario when SP is excluded", () => {
    const noSpRules = {
      ...U18C_GOLD_CLASSIC_RULES,
      sportsmanship: {
        ...U18C_GOLD_CLASSIC_RULES.sportsmanship,
        enabled: false,
      },
    };
    const group: TournamentGroup = {
      id: "group-a",
      name: "Group A",
      teamIds: ["rockets", "hawks", "comets", "vipers"],
    };
    const teams = [
      makeTeam("rockets", "Rockets", 3, 24),
      makeTeam("hawks", "Hawks", 3, 24),
      makeTeam("comets", "Comets", 2, 12),
      makeTeam("vipers", "Vipers", 0, 30),
    ];
    const games = [
      makeGame("g1", "comets", "hawks", 4, 2, "final"),
      makeGame("g2", "rockets", "vipers", 3, 3, "final"),
      makeGame("g3", "comets", "rockets", 2, 5, "final"),
      makeGame("g4", "hawks", "vipers", 6, 1, "final"),
      makeGame("g5", "hawks", "rockets", 1, 4, "final"),
      makeGame("g6", "comets", "vipers", 2, 1, "live"),
    ];

    // Remaining/live game -> single "Loss" row, no SP-split Loss rows
    const liveScenarios = computeLastGameScenarios(
      "comets",
      group,
      teams,
      games,
      noSpRules
    );
    expect(liveScenarios.title).toBe("What the last game means");
    expect(liveScenarios.scenarios.some((s) => s.label === "Loss")).toBe(true);
    expect(
      liveScenarios.scenarios.some((s) => s.label.toLowerCase().includes("sportsmanship"))
    ).toBe(false);

    // Completed round-robin -> omit "Sportsmanship points" summary row
    const completedSummary = computeLastGameScenarios(
      "rockets",
      group,
      teams,
      games,
      noSpRules
    );
    expect(completedSummary.title).toBe("Round robin summary");
    expect(
      completedSummary.scenarios.some((s) => s.label === "Sportsmanship points")
    ).toBe(false);
    expect(
      completedSummary.scenarios.some((s) => s.label === "Round-robin finish")
    ).toBe(true);
  });

  it("applies applySportsmanshipRule without mutating the original snapshot", () => {
    const fp = path.join(process.cwd(), "data/schedule-202755.json");
    if (!fs.existsSync(fp)) return;
    const snap = JSON.parse(fs.readFileSync(fp, "utf-8")) as TournamentSnapshot;

    expect(applySportsmanshipRule(snap, true)).toBe(snap);
    const excluded = applySportsmanshipRule(snap, false);
    expect(excluded).not.toBe(snap);
    expect(excluded.ruleSet.sportsmanship.enabled).toBe(false);
    expect(snap.ruleSet.sportsmanship.enabled).toBe(true);
  });

  it("suppresses coin-toss tie-breaks, live rank projections, and last-game scenarios when 0 games have completed", () => {
    const group: TournamentGroup = {
      id: "group-a",
      name: "Group A",
      teamIds: ["A", "B", "C", "D"],
    };
    const teams = [
      makeTeam("A", "Alpha", 0, 0),
      makeTeam("B", "Bravo", 0, 0),
      makeTeam("C", "Charlie", 0, 0),
      makeTeam("D", "Delta", 0, 0),
    ];
    const scheduledGames = [
      makeGame("g1", "A", "B", null, null, "scheduled"),
      makeGame("g2", "C", "D", null, null, "scheduled"),
    ];

    const standings = computeGroupStandings(
      group,
      teams,
      scheduledGames,
      U18C_GOLD_CLASSIC_RULES
    );
    expect(standings.roundRobinGamesCompleted).toBe(0);
    expect(standings.rows.every((r) => r.tieBreakReason === null)).toBe(true);
    expect(standings.rows.every((r) => r.isCoinTossPending === false)).toBe(true);
    expect(
      computeLastGameScenarios("A", group, teams, scheduledGames, U18C_GOLD_CLASSIC_RULES)
        .scenarios
    ).toEqual([]);

    // First game live (still 0 completed games) -> no live rank projection and no scenarios yet
    const liveFirstGame = [
      makeGame("g1", "A", "B", 2, 1, "live"),
      makeGame("g2", "C", "D", null, null, "scheduled"),
    ];
    expect(
      computeLiveRankProjection("A", group, teams, liveFirstGame, U18C_GOLD_CLASSIC_RULES)
    ).toBeNull();
    expect(
      computeLastGameScenarios("A", group, teams, liveFirstGame, U18C_GOLD_CLASSIC_RULES)
        .scenarios
    ).toEqual([]);
  });
});

