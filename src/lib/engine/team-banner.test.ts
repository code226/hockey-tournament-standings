import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { projectSnapshotAsOfDate } from "@/lib/engine/date-replay";
import {
  computeAllGroupStandings,
  computeGroupStandings,
  inferCrossPoolPlayoffGames,
} from "@/lib/engine/standings";
import {
  classifyPlayoffBannerRound,
  findActiveBannerPlayoffGame,
  formatPlayoffBannerTitle,
  hasTournamentStarted,
  resolveMyTeamBannerState,
} from "@/lib/engine/team-banner";
import { U18C_GOLD_CLASSIC_RULES } from "@/lib/rules/presets";
import type {
  ScrapedGame,
  ScrapedTeamStanding,
  TournamentGroup,
  TournamentSnapshot,
} from "@/lib/types";

function makeTeam(id: string, name: string): ScrapedTeamStanding {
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
    sp: 0,
    pts: 0,
    gf: 0,
    ga: 0,
    diff: 0,
    pim: 0,
    pimPerGp: "0:00",
  };
}

function makeGame(
  id: string,
  homeId: string,
  awayId: string,
  homeScore: number | null,
  awayScore: number | null,
  status: ScrapedGame["status"] = "scheduled",
  extra?: Partial<ScrapedGame>
): ScrapedGame {
  return {
    id,
    gameNumber: id,
    dateLabel: "Sun 27",
    isoDate: "2026-12-27",
    timeLabel: "9:15 AM",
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

describe("My Team Hero Banner State Resolver", () => {
  const group: TournamentGroup = {
    id: "group-a",
    name: "Group A",
    teamIds: ["A", "B", "C", "D"],
  };
  const teams = [
    makeTeam("A", "Alpha Hawks"),
    makeTeam("B", "Bravo Comets"),
    makeTeam("C", "Charlie Vipers"),
    makeTeam("D", "Delta Rockets"),
  ];

  it("classifies Quarter-Final, Semi-Final, and Gold/Championship labels while excluding Bronze/Consolation", () => {
    expect(classifyPlayoffBannerRound("qf")).toBe("quarter-final");
    expect(classifyPlayoffBannerRound("Quarter Final 2")).toBe("quarter-final");
    expect(classifyPlayoffBannerRound("Quarter-Final")).toBe("quarter-final");
    expect(classifyPlayoffBannerRound("sf")).toBe("semi-final");
    expect(classifyPlayoffBannerRound("SEMI FINAL - 1st vs. 4th")).toBe("semi-final");
    expect(classifyPlayoffBannerRound("GOLD MEDAL GAME")).toBe("gold");
    expect(classifyPlayoffBannerRound("championship game")).toBe("gold");
    expect(classifyPlayoffBannerRound("Final")).toBe("gold");

    expect(classifyPlayoffBannerRound("BRONZE MEDAL GAME")).toBeNull();
    expect(classifyPlayoffBannerRound("Consolation Final")).toBeNull();
    expect(classifyPlayoffBannerRound("5th Place")).toBeNull();
    expect(classifyPlayoffBannerRound(null)).toBeNull();

    expect(formatPlayoffBannerTitle("quarter-final", "qf")).toBe("Quarter-Final");
    expect(formatPlayoffBannerTitle("semi-final", "SEMI FINAL - 1st vs. 4th")).toBe("Semi-Final");
    expect(formatPlayoffBannerTitle("gold", "GOLD MEDAL GAME")).toBe("Gold Medal Game");
    expect(formatPlayoffBannerTitle("gold", "championship game")).toBe("Championship Game");
  });

  it("returns 'Not started' with no rank when tournament games have not started yet", () => {
    const games = [
      makeGame("g1", "A", "B", null, null, "scheduled"),
      makeGame("g2", "C", "D", null, null, "scheduled"),
    ];
    expect(hasTournamentStarted(games)).toBe(false);

    const standings = computeGroupStandings(group, teams, games, U18C_GOLD_CLASSIC_RULES);
    const state = resolveMyTeamBannerState({
      teamRow: standings.rows[0],
      group,
      games,
      spEnabled: true,
      liveProjection: null,
    });

    expect(state.kind).toBe("not-started");
    if (state.kind === "not-started") {
      expect(state.headline).toBe("Not started");
      expect(state.tournamentStarted).toBe(false);
      expect(state.nextGame?.id).toBe("g1");
    }
  });

  it("returns 'Not started' for a team awaiting its first game even after other games start", () => {
    const games = [
      makeGame("g1", "C", "D", 4, 1, "final"),
      makeGame("g2", "A", "B", null, null, "scheduled"),
    ];
    expect(hasTournamentStarted(games)).toBe(true);

    const standings = computeGroupStandings(group, teams, games, U18C_GOLD_CLASSIC_RULES);
    const rowA = standings.rows.find((r) => r.teamId === "A")!;
    const state = resolveMyTeamBannerState({
      teamRow: rowA,
      group,
      games,
      spEnabled: true,
      liveProjection: null,
    });

    expect(state.kind).toBe("not-started");
    if (state.kind === "not-started") {
      expect(state.headline).toBe("Not started");
      expect(state.tournamentStarted).toBe(true);
    }
  });

  it("returns 'In progress' with no rank while the team plays its first game live, then shows rank once Game 1 finishes", () => {
    const liveGames = [
      makeGame("g1", "A", "B", 2, 1, "live", {
        periodLabel: "2nd",
        clockRemaining: "8:14",
      }),
      makeGame("g2", "C", "D", null, null, "scheduled"),
    ];
    expect(hasTournamentStarted(liveGames)).toBe(true);

    const liveStandings = computeGroupStandings(
      group,
      teams,
      liveGames,
      U18C_GOLD_CLASSIC_RULES
    );
    const liveRowA = liveStandings.rows.find((r) => r.teamId === "A")!;
    const liveState = resolveMyTeamBannerState({
      teamRow: liveRowA,
      group,
      games: liveGames,
      spEnabled: true,
      liveProjection: null,
    });

    expect(liveState.kind).toBe("in-progress");
    if (liveState.kind === "in-progress") {
      expect(liveState.headline).toBe("In progress");
      expect(liveState.liveGame.id).toBe("g1");
    }

    // Complete Game 1 -> rank appears!
    const completedGames = [
      makeGame("g1", "A", "B", 3, 1, "final"),
      makeGame("g2", "C", "D", null, null, "scheduled"),
    ];
    const doneStandings = computeGroupStandings(
      group,
      teams,
      completedGames,
      U18C_GOLD_CLASSIC_RULES
    );
    const doneRowA = doneStandings.rows.find((r) => r.teamId === "A")!;
    const doneState = resolveMyTeamBannerState({
      teamRow: doneRowA,
      group,
      games: completedGames,
      spEnabled: true,
      liveProjection: null,
    });

    expect(doneState.kind).toBe("rank");
    if (doneState.kind === "rank") {
      expect(doneState.rank).toBe(1);
      expect(doneState.rankOrdinal).toBe("1st");
    }
  });

  it("prioritizes live playoff game over completed earlier playoff round", () => {
    const games = [
      makeGame("rr1", "A", "B", 3, 1, "final"),
      makeGame("qf1", "A", "C", 5, 2, "final", {
        isPlayoff: true,
        playoffLabel: "Quarter-Final",
      }),
      makeGame("sf1", "A", "D", 2, 2, "live", {
        isPlayoff: true,
        playoffLabel: "Semi-Final",
        periodLabel: "3rd",
        clockRemaining: "4:10",
      }),
    ];
    const picked = findActiveBannerPlayoffGame("A", games);
    expect(picked?.game.id).toBe("sf1");
    expect(picked?.round).toBe("semi-final");

    const standings = computeGroupStandings(group, teams, games, U18C_GOLD_CLASSIC_RULES);
    const rowA = standings.rows.find((r) => r.teamId === "A")!;
    const state = resolveMyTeamBannerState({
      teamRow: rowA,
      group,
      games,
      spEnabled: true,
      liveProjection: null,
    });
    expect(state.kind).toBe("playoff-score");
    if (state.kind === "playoff-score") {
      expect(state.round).toBe("semi-final");
      expect(state.statusLabel).toBe("Live");
      expect(state.teamScore).toBe(2);
      expect(state.opponentScore).toBe(2);
      expect(state.outcome.tone).toBe("live");
    }
  });

  it("handles real Pirates Cup (204458) unstarted fixture as Not started", () => {
    const fp = path.join(process.cwd(), "data/schedule-204458.json");
    if (!fs.existsSync(fp)) return;
    const snap = JSON.parse(fs.readFileSync(fp, "utf-8")) as TournamentSnapshot;

    expect(hasTournamentStarted(snap.games)).toBe(false);
    const standings = computeAllGroupStandings(snap);
    const state = resolveMyTeamBannerState({
      teamRow: standings[0].rows[0],
      group: snap.groups[0],
      games: snap.games,
      spEnabled: snap.ruleSet.sportsmanship.enabled,
      liveProjection: null,
    });

    expect(state.kind).toBe("not-started");
  });

  it("shows Gold Medal / Semi-Final score banners on CMHA Gold Classic (202755) and keeps rank on non-playoff teams and pre-playoff replay days", () => {
    const fp = path.join(process.cwd(), "data/schedule-202755.json");
    if (!fs.existsSync(fp)) return;
    const snap = JSON.parse(fs.readFileSync(fp, "utf-8")) as TournamentSnapshot;
    const standings = computeAllGroupStandings(snap);

    const findTeam = (pattern: RegExp) => {
      for (const gs of standings) {
        const row = gs.rows.find((r) => pattern.test(r.teamName));
        if (row) {
          const grp = snap.groups.find((g) => g.id === gs.groupId);
          return { row, grp };
        }
      }
      throw new Error(`Team not found: ${pattern}`);
    };

    // Burnaby C2 won Gold Medal Game 3-2 over Coquitlam C4
    const burnaby = findTeam(/BURNABY MHA U18 C2/i);
    const burnabyState = resolveMyTeamBannerState({
      teamRow: burnaby.row,
      group: burnaby.grp,
      games: snap.games,
      spEnabled: true,
      liveProjection: null,
    });
    expect(burnabyState.kind).toBe("playoff-score");
    if (burnabyState.kind === "playoff-score") {
      expect(burnabyState.round).toBe("gold");
      expect(burnabyState.roundLabel).toBe("Gold Medal Game");
      expect(burnabyState.teamScore).toBe(3);
      expect(burnabyState.opponentScore).toBe(2);
      expect(burnabyState.outcome.tone).toBe("win");
    }

    // Coquitlam C5 lost Semi-Final 5-6 OT and played Bronze -> banner shows Semi-Final score
    const coqC5 = findTeam(/COQUITLAM MHA U18 C5/i);
    const coqC5State = resolveMyTeamBannerState({
      teamRow: coqC5.row,
      group: coqC5.grp,
      games: snap.games,
      spEnabled: true,
      liveProjection: null,
    });
    expect(coqC5State.kind).toBe("playoff-score");
    if (coqC5State.kind === "playoff-score") {
      expect(coqC5State.round).toBe("semi-final");
      expect(coqC5State.statusLabel).toBe("Final/OT");
      expect(coqC5State.teamScore).toBe(5);
      expect(coqC5State.opponentScore).toBe(6);
    }

    // Non-playoff team stays on Current rank
    const nonPlayoffRow = standings[0].rows[2];
    const nonPlayoffState = resolveMyTeamBannerState({
      teamRow: nonPlayoffRow,
      group: snap.groups[0],
      games: snap.games,
      spEnabled: true,
      liveProjection: null,
    });
    expect(nonPlayoffState.kind).toBe("rank");

    // Date-replay on Day 4 (Sat 14, all RR done, Day 5 playoffs masked scheduled) -> shows Current rank, NOT Gold Medal Game
    const day4 = projectSnapshotAsOfDate(snap, "2026-11-14");
    const day4Standings = computeAllGroupStandings(day4.snapshot);
    const burnabyDay4Row = day4Standings
      .flatMap((g) => g.rows)
      .find((r) => r.teamId === burnaby.row.teamId)!;
    const burnabyDay4State = resolveMyTeamBannerState({
      teamRow: burnabyDay4Row,
      group: burnaby.grp,
      games: day4.snapshot.games,
      spEnabled: true,
      liveProjection: null,
    });
    expect(burnabyDay4State.kind).toBe("rank");
  });

  it("handles Abbotsford U15 Rec (201544) Quarter-Final, Semi-Final, and Championship Game progression", () => {
    const fp = path.join(process.cwd(), "data/schedule-201544.json");
    if (!fs.existsSync(fp)) return;
    const snap = JSON.parse(fs.readFileSync(fp, "utf-8")) as TournamentSnapshot;
    const standings = computeAllGroupStandings(snap);
    const grp = snap.groups[0];

    // Clearwater won QF, SF, and Championship Game (4-3 OT) -> Championship Game
    const clearwater = standings[0].rows.find((r) => /CLEARWATER/i.test(r.teamName))!;
    const cwState = resolveMyTeamBannerState({
      teamRow: clearwater,
      group: grp,
      games: snap.games,
      spEnabled: true,
      liveProjection: null,
    });
    expect(cwState.kind).toBe("playoff-score");
    if (cwState.kind === "playoff-score") {
      expect(cwState.round).toBe("gold");
      expect(cwState.roundLabel).toBe("Championship Game");
      expect(cwState.teamScore).toBe(4);
      expect(cwState.opponentScore).toBe(3);
      expect(cwState.statusLabel).toBe("Final/OT");
    }

    // Abbotsford C3 won QF, lost SF (2-3) -> Semi-Final
    const abbyC3 = standings[0].rows.find((r) => /ABBOTSFORD MHA U15 C3/i.test(r.teamName))!;
    const abbyC3State = resolveMyTeamBannerState({
      teamRow: abbyC3,
      group: grp,
      games: snap.games,
      spEnabled: true,
      liveProjection: null,
    });
    expect(abbyC3State.kind).toBe("playoff-score");
    if (abbyC3State.kind === "playoff-score") {
      expect(abbyC3State.round).toBe("semi-final");
      expect(abbyC3State.teamScore).toBe(2);
      expect(abbyC3State.opponentScore).toBe(3);
    }

    // Abbotsford C1 lost QF (5-6 OT) -> Quarter-Final
    const abbyC1 = standings[0].rows.find((r) => /ABBOTSFORD MHA U15 C1/i.test(r.teamName))!;
    const abbyC1State = resolveMyTeamBannerState({
      teamRow: abbyC1,
      group: grp,
      games: snap.games,
      spEnabled: true,
      liveProjection: null,
    });
    expect(abbyC1State.kind).toBe("playoff-score");
    if (abbyC1State.kind === "playoff-score") {
      expect(abbyC1State.round).toBe("quarter-final");
      expect(abbyC1State.teamScore).toBe(5);
      expect(abbyC1State.opponentScore).toBe(6);
      expect(abbyC1State.statusLabel).toBe("Final/OT");
    }
  });

  it("handles Merritt U18 Rec (203850) Gold Medal, Semi-Final, non-playoff rank, and cross-pool inference", () => {
    const fp = path.join(process.cwd(), "data/schedule-203850.json");
    if (!fs.existsSync(fp)) return;
    const rawSnap = JSON.parse(fs.readFileSync(fp, "utf-8")) as TournamentSnapshot;

    // Also verify inferCrossPoolPlayoffGames recovers labels even if a cached/scraped snapshot had none
    const unlabeledSnap: TournamentSnapshot = {
      ...rawSnap,
      games: rawSnap.games.map((g) => ({
        ...g,
        isPlayoff: false,
        playoffLabel: null,
      })),
    };
    const inferred = inferCrossPoolPlayoffGames(unlabeledSnap);
    const inferredPlayoffs = inferred.games.filter((g) => g.isPlayoff);
    expect(inferredPlayoffs.length).toBe(4);
    expect(
      inferredPlayoffs.find((g) => g.gameNumber === "MU18RT18")?.playoffLabel
    ).toBe("Gold Medal Game");
    expect(
      inferredPlayoffs.find((g) => g.gameNumber === "MU18RT17")?.playoffLabel
    ).toBe("Bronze Medal Game");

    const standings = computeAllGroupStandings(inferred);
    const findTeam = (pattern: RegExp) => {
      for (const gs of standings) {
        const row = gs.rows.find((r) => pattern.test(r.teamName));
        if (row) {
          const grp = inferred.groups.find((g) => g.id === gs.groupId);
          return { row, grp };
        }
      }
      throw new Error(`Team not found: ${pattern}`);
    };

    // Merritt #1 beat Coquitlam C4 3-2 SO in Gold Medal Game
    const merritt1 = findTeam(/MERRITT MHA \(4\) U18 RECREATION #1/i);
    const merritt1State = resolveMyTeamBannerState({
      teamRow: merritt1.row,
      group: merritt1.grp,
      games: inferred.games,
      spEnabled: false,
      liveProjection: null,
    });
    expect(merritt1State.kind).toBe("playoff-score");
    if (merritt1State.kind === "playoff-score") {
      expect(merritt1State.round).toBe("gold");
      expect(merritt1State.roundLabel).toBe("Gold Medal Game");
      expect(merritt1State.teamScore).toBe(3);
      expect(merritt1State.opponentScore).toBe(2);
      expect(merritt1State.statusLabel).toBe("Final/SO");
      expect(merritt1State.outcome.tone).toBe("win");
    }

    // Coquitlam C4 lost Gold Medal Game 2-3 SO -> Silver medal banner
    const coqC4 = findTeam(/COQUITLAM MHA U18 C4/i);
    const coqC4State = resolveMyTeamBannerState({
      teamRow: coqC4.row,
      group: coqC4.grp,
      games: inferred.games,
      spEnabled: false,
      liveProjection: null,
    });
    expect(coqC4State.kind).toBe("playoff-score");
    if (coqC4State.kind === "playoff-score") {
      expect(coqC4State.round).toBe("gold");
      expect(coqC4State.teamScore).toBe(2);
      expect(coqC4State.opponentScore).toBe(3);
      expect(coqC4State.outcome.tone).toBe("loss");
    }

    // Abbotsford C2 lost Semi-Final then won Bronze -> Semi-Final banner
    const abbyC2 = findTeam(/ABBOTSFORD MHA U18 C2/i);
    const abbyC2State = resolveMyTeamBannerState({
      teamRow: abbyC2.row,
      group: abbyC2.grp,
      games: inferred.games,
      spEnabled: false,
      liveProjection: null,
    });
    expect(abbyC2State.kind).toBe("playoff-score");
    if (abbyC2State.kind === "playoff-score") {
      expect(abbyC2State.round).toBe("semi-final");
      expect(abbyC2State.teamScore).toBe(1);
      expect(abbyC2State.opponentScore).toBe(7);
    }

    // Kelowna played 5th-place consolation only -> stays on Current rank
    const kelowna = findTeam(/KELOWNA/i);
    const kelownaState = resolveMyTeamBannerState({
      teamRow: kelowna.row,
      group: kelowna.grp,
      games: inferred.games,
      spEnabled: false,
      liveProjection: null,
    });
    expect(kelownaState.kind).toBe("rank");

    // Date-replay on Day 2 (Sat Dec 5, before Sunday playoffs) -> Coquitlam C4 shows 1st rank, NOT Gold Medal Game
    const day2 = projectSnapshotAsOfDate(inferred, "2026-12-05");
    const day2Standings = computeAllGroupStandings(day2.snapshot);
    const coqDay2Row = day2Standings
      .flatMap((g) => g.rows)
      .find((r) => r.teamId === coqC4.row.teamId)!;
    const coqDay2State = resolveMyTeamBannerState({
      teamRow: coqDay2Row,
      group: coqC4.grp,
      games: day2.snapshot.games,
      spEnabled: false,
      liveProjection: null,
    });
    expect(coqDay2State.kind).toBe("rank");
  });
});
