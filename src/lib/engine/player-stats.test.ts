import { describe, expect, it } from "vitest";
import {
  computeTournamentPlayerStats,
  formatPlayerDisplayLabel,
  getPlayerAggregationKey,
  snapshotHasPlayerStats,
  sortGamePlayerStats,
  sortTournamentPlayerStats,
} from "@/lib/engine/player-stats";
import { U18C_GOLD_CLASSIC_RULES } from "@/lib/rules/presets";
import type { TournamentSnapshot } from "@/lib/types";

function makeSnapshot(): TournamentSnapshot {
  return {
    scheduleId: "test-99",
    title: "Test Tournament",
    seasonLabel: "2026-27",
    dateRangeLabel: "Nov 11 - 15",
    sourceUrl: "https://games.pcaha.ca/schedules/999999",
    scrapedAt: "2026-11-15T20:00:00.000Z",
    pollingIntervalSeconds: 300,
    ruleSet: U18C_GOLD_CLASSIC_RULES,
    groups: [
      { id: "group-a", name: "Group A", teamIds: ["t1", "t2"] },
    ],
    teams: [
      {
        teamId: "t1",
        teamName: "Comets",
        gp: 2,
        w: 2,
        rw: 2,
        otw: 0,
        sow: 0,
        t: 0,
        l: 0,
        rl: 0,
        otl: 0,
        sol: 0,
        sp: 2,
        pts: 6,
        gf: 8,
        ga: 3,
        diff: 5,
        pim: 10,
        pimPerGp: "5:00",
      },
      {
        teamId: "t2",
        teamName: "Vipers",
        gp: 2,
        w: 0,
        rw: 0,
        otw: 0,
        sow: 0,
        t: 0,
        l: 2,
        rl: 2,
        otl: 0,
        sol: 0,
        sp: 2,
        pts: 2,
        gf: 3,
        ga: 8,
        diff: -5,
        pim: 14,
        pimPerGp: "7:00",
      },
    ],
    games: [
      {
        id: "g1",
        gameNumber: "G1",
        dateLabel: "Sat 14",
        isoDate: "2026-11-14",
        timeLabel: "10:00 AM",
        status: "final",
        statusRaw: "FINAL",
        venue: "Arena",
        rink: "Rink 1",
        playoffLabel: null,
        isPlayoff: false,
        homeTeamId: "t1",
        homeTeamName: "Comets",
        homeScore: 4,
        awayTeamId: "t2",
        awayTeamName: "Vipers",
        awayScore: 2,
        homePlayerStats: [
          {
            playerId: "p-14",
            jerseyNumber: "#14",
            playerName: "Alex Chen",
            goals: 1,
            assists: 2,
            points: 3,
            pim: 2,
            penalties: [
              { period: "1st", time: "08:10", infraction: "Tripping", minutes: 2 },
            ],
          },
          {
            jerseyNumber: "7",
            goals: 2,
            assists: 0,
            points: 2,
            pim: 0,
          },
          {
            jerseyNumber: "",
            isBench: true,
            goals: 0,
            assists: 0,
            points: 0,
            pim: 2,
            penalties: [
              { period: "2nd", time: "05:00", infraction: "Too Many Players", minutes: 2 },
            ],
          },
        ],
        awayPlayerStats: [
          {
            playerId: "p-9",
            jerseyNumber: "9",
            playerName: "Jordan Patel",
            goals: 2,
            assists: 0,
            points: 2,
            pim: 4,
            penalties: [
              { period: "2nd", time: "11:20", infraction: "Hooking", minutes: 2 },
              { period: "3rd", time: "04:05", infraction: "Slashing", minutes: 2 },
            ],
          },
        ],
      },
      {
        id: "g2",
        gameNumber: "G2",
        dateLabel: "Sun 15",
        isoDate: "2026-11-15",
        timeLabel: "1:00 PM",
        status: "final_ot",
        statusRaw: "FINAL/OT",
        venue: "Arena",
        rink: "Rink 1",
        playoffLabel: "GOLD MEDAL",
        isPlayoff: true,
        homeTeamId: "t1",
        homeTeamName: "Comets",
        homeScore: 4,
        awayTeamId: "t2",
        awayTeamName: "Vipers",
        awayScore: 1,
        homePlayerStats: [
          {
            playerId: "p-14",
            jerseyNumber: "14",
            playerName: "Alex Chen",
            goals: 2,
            assists: 0,
            points: 2,
            pim: 4,
            penalties: [
              { period: "1st", time: "12:00", infraction: "Roughing", minutes: 2 },
              { period: "3rd", time: "02:30", infraction: "Holding", minutes: 2 },
            ],
          },
        ],
        awayPlayerStats: [
          {
            playerId: "p-9",
            jerseyNumber: "9",
            playerName: "Jordan Patel",
            goals: 1,
            assists: 0,
            points: 1,
            pim: 10,
            penalties: [
              { period: "3rd", time: "01:15", infraction: "Unsportsmanlike Conduct", durationLabel: "Misconduct", minutes: 10 },
            ],
          },
        ],
      },
      {
        id: "g3",
        gameNumber: "G3",
        dateLabel: "Mon 16",
        isoDate: "2026-11-16",
        timeLabel: "9:00 AM",
        status: "scheduled",
        statusRaw: "9:00 AM",
        venue: "Arena",
        rink: "Rink 1",
        playoffLabel: null,
        isPlayoff: false,
        homeTeamId: "t1",
        homeTeamName: "Comets",
        homeScore: null,
        awayTeamId: "t2",
        awayTeamName: "Vipers",
        awayScore: null,
        homePlayerStats: [
          {
            playerId: "p-14",
            jerseyNumber: "14",
            playerName: "Alex Chen",
            goals: 9,
            assists: 9,
            points: 18,
            pim: 0,
          },
        ],
      },
    ],
    syncMeta: {
      source: "spordle-api",
      dataTier: "tier2-full",
      stale: false,
      lastError: null,
      daysScraped: 2,
    },
  };
}

describe("Player Stats Engine", () => {
  it("formats player labels cleanly for named, jersey-only, and bench entries", () => {
    expect(formatPlayerDisplayLabel("14", "Alex Chen")).toBe("#14 Alex Chen");
    expect(formatPlayerDisplayLabel("#14", "  Alex Chen ")).toBe("#14 Alex Chen");
    expect(formatPlayerDisplayLabel("14")).toBe("#14");
    expect(formatPlayerDisplayLabel("#7", "")).toBe("#7");
    expect(formatPlayerDisplayLabel("", "Team Bench", true)).toBe("Team Bench");
    expect(getPlayerAggregationKey("t1", { playerId: "123", jerseyNumber: "14" })).toBe(
      "t1::id:123"
    );
    expect(getPlayerAggregationKey("t1", { jerseyNumber: "#7" })).toBe("t1::jersey:7");
  });

  it("aggregates multi-game player points and penalties, ignoring scheduled games and bench by default", () => {
    const snap = makeSnapshot();
    expect(snapshotHasPlayerStats(snap)).toBe(true);

    const rows = computeTournamentPlayerStats(snap);
    expect(rows).toHaveLength(3);

    // #14 Alex Chen: G1 (1G, 2A, 2 PIM) + G2 (2G, 0A, 4 PIM) = 2 GP, 3G, 2A, 5 PTS, 6 PIM (ignores G3 scheduled)
    expect(rows[0]).toMatchObject({
      displayLabel: "#14 Alex Chen",
      teamId: "t1",
      groupId: "group-a",
      groupName: "Group A",
      gp: 2,
      goals: 3,
      assists: 2,
      points: 5,
      pim: 6,
      penaltyCount: 3,
    });

    // #9 Jordan Patel: G1 (2G, 0A, 4 PIM) + G2 (1G, 0A, 10 PIM) = 2 GP, 3G, 0A, 3 PTS, 14 PIM
    expect(rows[1]).toMatchObject({
      displayLabel: "#9 Jordan Patel",
      teamId: "t2",
      gp: 2,
      goals: 3,
      assists: 0,
      points: 3,
      pim: 14,
      penaltyCount: 3,
    });

    // #7 jersey-only: G1 (2G, 0A, 0 PIM) = 1 GP, 2G, 0A, 2 PTS, 0 PIM
    expect(rows[2]).toMatchObject({
      displayLabel: "#7",
      teamId: "t1",
      gp: 1,
      goals: 2,
      assists: 0,
      points: 2,
      pim: 0,
    });
  });

  it("supports round-robin scope filtering and deterministic column sorting", () => {
    const snap = makeSnapshot();
    const rrRows = computeTournamentPlayerStats(snap, { scope: "round-robin" });

    // Only G1 counted: #14 (3 PTS), #7 (2 PTS, 0 PIM) ahead of #9 (2 PTS, 4 PIM) due to PIM ASC tiebreaker
    expect(rrRows.map((r) => r.displayLabel)).toEqual([
      "#14 Alex Chen",
      "#7",
      "#9 Jordan Patel",
    ]);

    const byPimDesc = sortTournamentPlayerStats(rrRows, "pim", "desc");
    expect(byPimDesc[0].displayLabel).toBe("#9 Jordan Patel");
    expect(byPimDesc[0].pim).toBe(4);

    const byGoalsAsc = sortTournamentPlayerStats(rrRows, "goals", "asc");
    expect(byGoalsAsc[0].displayLabel).toBe("#14 Alex Chen");
    expect(byGoalsAsc[0].goals).toBe(1);
  });

  it("sorts per-game player stats with skaters by points/PIM and bench last", () => {
    const snap = makeSnapshot();
    const sorted = sortGamePlayerStats(snap.games[0].homePlayerStats!);
    expect(sorted.map((p) => formatPlayerDisplayLabel(p.jerseyNumber, p.playerName, p.isBench))).toEqual([
      "#14 Alex Chen",
      "#7",
      "Team Bench",
    ]);
  });

  it("handles snapshots with no player stats gracefully", () => {
    const snap = makeSnapshot();
    snap.games.forEach((g) => {
      g.homePlayerStats = undefined;
      g.awayPlayerStats = undefined;
    });
    expect(snapshotHasPlayerStats(snap)).toBe(false);
    expect(computeTournamentPlayerStats(snap)).toEqual([]);
  });
});
