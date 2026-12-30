import { describe, expect, it } from "vitest";
import { hasHeroTeamFinishedTournament } from "@/lib/feedback/hero-team-completion";
import { U18C_GOLD_CLASSIC_RULES } from "@/lib/rules/presets";
import type { ScrapedGame, TournamentSnapshot } from "@/lib/types";

function makeGame(overrides: Partial<ScrapedGame>): ScrapedGame {
  return {
    id: overrides.id ?? "g-1",
    gameNumber: overrides.gameNumber ?? "G1",
    dateLabel: "Nov 12",
    isoDate: "2026-11-12",
    timeLabel: "10:00 AM",
    status: "final",
    statusRaw: "Final",
    venue: "Poirier",
    rink: "Rink 1",
    playoffLabel: null,
    isPlayoff: false,
    awayTeamId: "t1",
    awayTeamName: "Team 1",
    awayScore: 2,
    homeTeamId: "t2",
    homeTeamName: "Team 2",
    homeScore: 3,
    ...overrides,
  };
}

function makeSnapshot(
  games: ScrapedGame[],
  overrides?: Partial<TournamentSnapshot>
): TournamentSnapshot {
  return {
    scheduleId: "202755",
    title: "CMHA Gold Classic",
    seasonLabel: "2026-27",
    dateRangeLabel: "Nov 11 - 15",
    sourceUrl: "https://games.pcaha.ca/schedules/202755",
    scrapedAt: "2026-11-15T20:00:00.000Z",
    pollingIntervalSeconds: 300,
    teams: [],
    games,
    groups: [
      { id: "gold", name: "Gold Group", teamIds: ["t1", "t2", "t3"] },
      { id: "blue", name: "Blue Group", teamIds: ["t4", "t5", "t6"] },
    ],
    ruleSet: U18C_GOLD_CLASSIC_RULES,
    syncMeta: {
      source: "fixture",
      dataTier: "tier2-full",
      stale: false,
      lastError: null,
      daysScraped: 4,
    },
    ...overrides,
  };
}

describe("hasHeroTeamFinishedTournament", () => {
  it("returns false when no hero team is pinned or team has no games", () => {
    const snapshot = makeSnapshot([makeGame({ id: "g1" })]);
    expect(
      hasHeroTeamFinishedTournament({ snapshot, pinnedTeamId: null })
    ).toBe(false);
    expect(
      hasHeroTeamFinishedTournament({ snapshot, pinnedTeamId: "unknown" })
    ).toBe(false);
  });

  it("returns false when hero team has 0 completed games or still has scheduled/live games", () => {
    const scheduledSnap = makeSnapshot([
      makeGame({ id: "g1", status: "scheduled", homeScore: null, awayScore: null }),
    ]);
    expect(
      hasHeroTeamFinishedTournament({ snapshot: scheduledSnap, pinnedTeamId: "t1" })
    ).toBe(false);

    const midTourneySnap = makeSnapshot([
      makeGame({ id: "g1", homeTeamId: "t1", awayTeamId: "t2", status: "final" }),
      makeGame({ id: "g2", homeTeamId: "t1", awayTeamId: "t3", status: "live" }),
    ]);
    expect(
      hasHeroTeamFinishedTournament({ snapshot: midTourneySnap, pinnedTeamId: "t1" })
    ).toBe(false);
  });

  it("returns false when hero team finished RR games but playoff schedule is not posted yet in an ongoing tournament", () => {
    const snap = makeSnapshot([
      makeGame({ id: "g1", homeTeamId: "t1", awayTeamId: "t2", status: "final" }),
      makeGame({ id: "g2", homeTeamId: "t1", awayTeamId: "t3", status: "final" }),
      makeGame({ id: "g3", homeTeamId: "t2", awayTeamId: "t3", status: "final" }),
    ]);
    expect(
      hasHeroTeamFinishedTournament({
        snapshot: snap,
        pinnedTeamId: "t1",
        tournamentStatus: "in-progress",
      })
    ).toBe(false);
  });

  it("returns true for festival mode as soon as all hero team games are completed", () => {
    const snap = makeSnapshot(
      [
        makeGame({ id: "g1", homeTeamId: "t1", awayTeamId: "t2", status: "final" }),
        makeGame({ id: "g2", homeTeamId: "t2", awayTeamId: "t3", status: "scheduled", homeScore: null, awayScore: null }),
      ],
      {
        ruleSet: {
          ...U18C_GOLD_CLASSIC_RULES,
          standingsMode: "festival",
        },
      }
    );
    expect(
      hasHeroTeamFinishedTournament({ snapshot: snap, pinnedTeamId: "t1" })
    ).toBe(true);
  });

  it("returns true when hero team is eliminated after round-robin once playoffs are posted and owning group RR is done", () => {
    const snap = makeSnapshot([
      makeGame({ id: "rr1", homeTeamId: "t1", awayTeamId: "t2", status: "final" }),
      makeGame({ id: "rr2", homeTeamId: "t1", awayTeamId: "t3", status: "final" }),
      makeGame({ id: "rr3", homeTeamId: "t2", awayTeamId: "t3", status: "final" }),
      makeGame({
        id: "sf1",
        isPlayoff: true,
        playoffLabel: "Semi-Final",
        homeTeamId: "t2",
        awayTeamId: "t4",
        status: "scheduled",
        homeScore: null,
        awayScore: null,
      }),
    ]);

    // t1 did not make playoffs -> finished
    expect(
      hasHeroTeamFinishedTournament({ snapshot: snap, pinnedTeamId: "t1" })
    ).toBe(true);
    // t2 has a scheduled Semi-Final -> not finished
    expect(
      hasHeroTeamFinishedTournament({ snapshot: snap, pinnedTeamId: "t2" })
    ).toBe(false);
  });

  it("returns false when hero team won Semi-Final and Gold Medal game has not been played yet", () => {
    const snap = makeSnapshot([
      makeGame({ id: "rr1", homeTeamId: "t1", awayTeamId: "t2", status: "final" }),
      makeGame({
        id: "sf1",
        isPlayoff: true,
        playoffLabel: "Semi-Final",
        homeTeamId: "t1",
        awayTeamId: "t4",
        homeScore: 4,
        awayScore: 2,
        status: "final",
      }),
    ]);
    expect(
      hasHeroTeamFinishedTournament({
        snapshot: snap,
        pinnedTeamId: "t1",
        tournamentStatus: "in-progress",
      })
    ).toBe(false);
  });

  it("handles Semi-Final loser correctly with and without an uncompleted Bronze Medal game", () => {
    const withPendingBronze = makeSnapshot([
      makeGame({
        id: "sf1",
        isPlayoff: true,
        playoffLabel: "Semi-Final",
        homeTeamId: "t1",
        awayTeamId: "t4",
        homeScore: 1,
        awayScore: 3,
        status: "final",
      }),
      makeGame({
        id: "bronze",
        isPlayoff: true,
        playoffLabel: "Bronze Medal Game",
        homeTeamId: "tbd1",
        awayTeamId: "tbd2",
        status: "scheduled",
        homeScore: null,
        awayScore: null,
      }),
    ]);
    expect(
      hasHeroTeamFinishedTournament({
        snapshot: withPendingBronze,
        pinnedTeamId: "t1",
        tournamentStatus: "in-progress",
      })
    ).toBe(false);

    const noBronzeCompletedTourney = makeSnapshot([
      makeGame({
        id: "sf1",
        isPlayoff: true,
        playoffLabel: "Semi-Final",
        homeTeamId: "t1",
        awayTeamId: "t4",
        homeScore: 1,
        awayScore: 3,
        status: "final",
      }),
      makeGame({
        id: "gold",
        isPlayoff: true,
        playoffLabel: "Gold Medal Game",
        homeTeamId: "t4",
        awayTeamId: "t5",
        homeScore: 5,
        awayScore: 4,
        status: "final_ot",
      }),
    ]);
    expect(
      hasHeroTeamFinishedTournament({
        snapshot: noBronzeCompletedTourney,
        pinnedTeamId: "t1",
      })
    ).toBe(true);
  });

  it("returns true when hero team completes Gold Medal or Bronze Medal game", () => {
    const snap = makeSnapshot([
      makeGame({
        id: "sf1",
        isPlayoff: true,
        playoffLabel: "Semi-Final",
        homeTeamId: "t1",
        awayTeamId: "t4",
        homeScore: 4,
        awayScore: 2,
        status: "final",
      }),
      makeGame({
        id: "gold",
        isPlayoff: true,
        playoffLabel: "Gold Medal Game",
        homeTeamId: "t1",
        awayTeamId: "t5",
        homeScore: 3,
        awayScore: 2,
        status: "final_so",
      }),
      makeGame({
        id: "bronze",
        isPlayoff: true,
        playoffLabel: "Bronze Medal Game",
        homeTeamId: "t4",
        awayTeamId: "t6",
        homeScore: 2,
        awayScore: 1,
        status: "final",
      }),
    ]);
    expect(
      hasHeroTeamFinishedTournament({ snapshot: snap, pinnedTeamId: "t1" })
    ).toBe(true);
    expect(
      hasHeroTeamFinishedTournament({ snapshot: snap, pinnedTeamId: "t4" })
    ).toBe(true);
  });

  it("handles Quarter-Final winner (false) vs Quarter-Final loser without consolation (true)", () => {
    const snap = makeSnapshot([
      makeGame({
        id: "qf1",
        isPlayoff: true,
        playoffLabel: "QF",
        homeTeamId: "t1",
        awayTeamId: "t4",
        homeScore: 5,
        awayScore: 2,
        status: "final",
      }),
    ]);
    expect(
      hasHeroTeamFinishedTournament({
        snapshot: snap,
        pinnedTeamId: "t1",
        tournamentStatus: "in-progress",
      })
    ).toBe(false);
    expect(
      hasHeroTeamFinishedTournament({
        snapshot: snap,
        pinnedTeamId: "t4",
        tournamentStatus: "in-progress",
      })
    ).toBe(true);
  });

  it("returns true when all games are completed and tournament status is completed", () => {
    const snap = makeSnapshot([
      makeGame({ id: "rr1", homeTeamId: "t1", awayTeamId: "t2", status: "final" }),
    ]);
    expect(
      hasHeroTeamFinishedTournament({
        snapshot: snap,
        pinnedTeamId: "t1",
        tournamentStatus: "completed",
      })
    ).toBe(true);
  });
});
