import { describe, expect, it } from "vitest";
import {
  IDLE_FRONTEND_POLL_INTERVAL_SECONDS,
  LIVE_FRONTEND_POLL_INTERVAL_SECONDS,
  LIVE_SCRAPE_INTERVAL_SECONDS,
  SUPPORTED_TOURNAMENTS,
} from "@/lib/config/tournaments";
import { U15C_TOURNAMENT_RULES } from "@/lib/rules/presets";
import {
  computeNextClientPollDelayMs,
  evaluateTournamentActivity,
  getStartOfLocalDayUtcMs,
  parseDateRangeLabelBounds,
  resolveTournamentPollingPolicy,
} from "@/lib/schedules/tournament-activity";
import type { ScrapedGame, TournamentSnapshot } from "@/lib/types";

function makeGame(overrides?: Partial<ScrapedGame>): ScrapedGame {
  return {
    id: "G1",
    gameNumber: "U15T5001",
    dateLabel: "Sun 27",
    isoDate: "2026-12-27",
    startTimeIso: "2026-12-27T14:30:00.000Z",
    timeLabel: "6:30 AM",
    status: "scheduled",
    statusRaw: "Scheduled",
    venue: "Arena",
    rink: "Rink 1",
    playoffLabel: null,
    isPlayoff: false,
    awayTeamId: "1",
    awayTeamName: "Team A",
    awayScore: null,
    homeTeamId: "2",
    homeTeamName: "Team B",
    homeScore: null,
    ...overrides,
  };
}

function makeSnapshot(
  scheduleId: string,
  overrides?: Partial<TournamentSnapshot>
): TournamentSnapshot {
  return {
    scheduleId,
    title: `Tournament ${scheduleId}`,
    seasonLabel: "2026-27 Tournament",
    dateRangeLabel: "Dec 27 - 30",
    sourceUrl: `https://games.pcaha.ca/schedules/${scheduleId}`,
    scrapedAt: "2026-12-27T15:00:00.000Z",
    pollingIntervalSeconds: 300,
    teams: [],
    games: [],
    groups: [],
    ruleSet: U15C_TOURNAMENT_RULES,
    syncMeta: {
      source: "spordle-api",
      dataTier: "tier2-full",
      stale: false,
      lastError: null,
      daysScraped: 3,
    },
    ...overrides,
  };
}

describe("Tournament Activity & Adaptive Polling Policy", () => {
  const piratesConfig = SUPPORTED_TOURNAMENTS.find((t) => t.scheduleId === "204458")!;

  it("computes exact local midnight UTC timestamps across DST transitions", () => {
    // Oct 23, 2026 in America/Los_Angeles is PDT (UTC-7) -> 07:00:00Z
    expect(
      new Date(
        getStartOfLocalDayUtcMs("2026-10-23", "America/Los_Angeles")!
      ).toISOString()
    ).toBe("2026-10-23T07:00:00.000Z");

    // Dec 27, 2026 in America/Los_Angeles is PST (UTC-8) -> 08:00:00Z
    expect(
      new Date(
        getStartOfLocalDayUtcMs("2026-12-27", "America/Los_Angeles")!
      ).toISOString()
    ).toBe("2026-12-27T08:00:00.000Z");
  });

  it("parses compact dateRangeLabel strings including cross-year ranges", () => {
    expect(parseDateRangeLabelBounds("Dec 27 - 30", 2026)).toEqual({
      startDate: "2026-12-27",
      endDate: "2026-12-30",
    });
    expect(parseDateRangeLabelBounds("Dec 29 - Jan 2", 2026)).toEqual({
      startDate: "2026-12-29",
      endDate: "2027-01-02",
    });
    expect(parseDateRangeLabelBounds("Oct 23", 2026)).toEqual({
      startDate: "2026-10-23",
      endDate: "2026-10-23",
    });
  });

  it("marks Pirates Cup upcoming before Dec 27 local time and in-progress on Dec 27-30", () => {
    const snap = makeSnapshot("204458", {
      games: [
        makeGame({ isoDate: "2026-12-27", status: "scheduled" }),
        makeGame({ id: "G2", isoDate: "2026-12-29", status: "scheduled" }),
      ],
    });

    const dec27StartMs = getStartOfLocalDayUtcMs("2026-12-27", "America/Vancouver")!;
    const dec31StartMs = getStartOfLocalDayUtcMs("2026-12-31", "America/Vancouver")!;

    // 30 minutes before Dec 27 local midnight -> still upcoming
    const beforeStart = evaluateTournamentActivity(
      { config: piratesConfig, snapshot: snap },
      dec27StartMs - 30 * 60_000
    );
    expect(beforeStart.status).toBe("upcoming");
    expect(beforeStart.inProgress).toBe(false);
    expect(beforeStart.startsAtIso).toBe(new Date(dec27StartMs).toISOString());

    // 5 minutes after Dec 27 local midnight -> in progress
    const day1 = evaluateTournamentActivity(
      { config: piratesConfig, snapshot: snap },
      dec27StartMs + 5 * 60_000
    );
    expect(day1.status).toBe("in-progress");
    expect(day1.inProgress).toBe(true);

    // 6 hours before Dec 31 local midnight (Dec 30 evening, even if only Dec 27-29 RR games are finalized) -> still in progress
    const completedRrSnap = makeSnapshot("204458", {
      games: [
        makeGame({ isoDate: "2026-12-27", status: "final", homeScore: 3, awayScore: 2 }),
        makeGame({ id: "G2", isoDate: "2026-12-29", status: "final", homeScore: 4, awayScore: 1 }),
      ],
    });
    const finalDay = evaluateTournamentActivity(
      { config: piratesConfig, snapshot: completedRrSnap },
      dec31StartMs - 6 * 3_600_000
    );
    expect(finalDay.status).toBe("in-progress");
    expect(finalDay.inProgress).toBe(true);

    // 5 minutes after Dec 31 local midnight when all games are final -> completed!
    const afterEnd = evaluateTournamentActivity(
      { config: piratesConfig, snapshot: completedRrSnap },
      dec31StartMs + 5 * 60_000
    );
    expect(afterEnd.status).toBe("completed");
    expect(afterEnd.inProgress).toBe(false);
  });

  it("keeps a brief post-end grace window only for unfinalized games, then stops", () => {
    const unfinalizedSnap = makeSnapshot("204458", {
      games: [makeGame({ isoDate: "2026-12-30", status: "scheduled" })],
    });
    const dec31StartMs = getStartOfLocalDayUtcMs("2026-12-31", "America/Vancouver")!;

    // 2 hours past endDate midnight (within 6h grace) -> stays in progress
    const withinGrace = evaluateTournamentActivity(
      { config: piratesConfig, snapshot: unfinalizedSnap },
      dec31StartMs + 2 * 3_600_000
    );
    expect(withinGrace.inProgress).toBe(true);

    // 7 hours past endDate midnight (past 6h grace) -> stops scraping
    const afterGrace = evaluateTournamentActivity(
      { config: piratesConfig, snapshot: unfinalizedSnap },
      dec31StartMs + 7 * 3_600_000
    );
    expect(afterGrace.status).toBe("completed");
    expect(afterGrace.inProgress).toBe(false);
  });

  it("always treats a tournament with an explicit live game as in progress", () => {
    const liveGameSnap = makeSnapshot("202755", {
      dateRangeLabel: "Nov 11 - 15",
      games: [makeGame({ isoDate: "2026-11-15", status: "live" })],
    });
    const goldConfig = SUPPORTED_TOURNAMENTS.find((t) => t.scheduleId === "202755")!;
    const activity = evaluateTournamentActivity(
      { config: goldConfig, snapshot: liveGameSnap },
      Date.parse("2026-12-28T20:00:00.000Z")
    );
    expect(activity.status).toBe("in-progress");
    expect(activity.inProgress).toBe(true);
  });

  it("switches to 5-min Spordle scrape + 1-min frontend poll when a supported tournament is live", () => {
    const entries = SUPPORTED_TOURNAMENTS.map((config) => ({
      config,
      snapshot: makeSnapshot(config.scheduleId, {
        startDate: config.startDate,
        endDate: config.endDate,
        games: [
          makeGame({
            isoDate: config.startDate!,
            status: config.scheduleId === "204458" ? "scheduled" : "final",
            homeScore: config.scheduleId === "204458" ? null : 3,
            awayScore: config.scheduleId === "204458" ? null : 2,
          }),
        ],
      }),
    }));

    // On Dec 28, Pirates Cup (204458) is live while Gold Classic (202755) is completed
    const { policy } = resolveTournamentPollingPolicy({
      currentScheduleId: "202755",
      entries,
      nowMs: Date.parse("2026-12-28T18:00:00.000Z"),
    });

    expect(policy.hasLiveTournament).toBe(true);
    expect(policy.isTournamentLive).toBe(false);
    expect(policy.tournamentStatus).toBe("completed");
    expect(policy.liveScheduleIds).toEqual(["204458"]);
    expect(policy.scrapingActive).toBe(true);
    expect(policy.scrapeIntervalSeconds).toBe(LIVE_SCRAPE_INTERVAL_SECONDS);
    expect(policy.frontendPollIntervalSeconds).toBe(
      LIVE_FRONTEND_POLL_INTERVAL_SECONDS
    );
    expect(
      computeNextClientPollDelayMs(policy, Date.parse("2026-12-28T18:00:00.000Z"))
    ).toBe(60_000);
  });

  it("stops Spordle scraping and reduces frontend polling to once a day when no tournament is live", () => {
    const entries = SUPPORTED_TOURNAMENTS.map((config) => ({
      config,
      snapshot: makeSnapshot(config.scheduleId, {
        startDate: config.startDate,
        endDate: config.endDate,
        games: [
          makeGame({
            isoDate: config.endDate!,
            status: "final",
            homeScore: 4,
            awayScore: 2,
          }),
        ],
      }),
    }));

    // Jan 5, 2027: all supported tournaments have finished
    const nowAfterAll = Date.parse("2027-01-05T18:00:00.000Z");
    const { policy } = resolveTournamentPollingPolicy({
      currentScheduleId: "204458",
      entries,
      nowMs: nowAfterAll,
    });

    expect(policy.hasLiveTournament).toBe(false);
    expect(policy.isTournamentLive).toBe(false);
    expect(policy.tournamentStatus).toBe("completed");
    expect(policy.liveScheduleIds).toEqual([]);
    expect(policy.scrapingActive).toBe(false);
    expect(policy.scrapeIntervalSeconds).toBeNull();
    expect(policy.frontendPollIntervalSeconds).toBe(
      IDLE_FRONTEND_POLL_INTERVAL_SECONDS
    );
    expect(policy.nextTournamentStartAt).toBeNull();
    expect(computeNextClientPollDelayMs(policy, nowAfterAll)).toBe(86_400_000);
  });

  it("clamps idle client wake-up to nextTournamentStartAt when a tournament starts within 24 hours", () => {
    const entries = SUPPORTED_TOURNAMENTS.map((config) => ({
      config,
      snapshot: makeSnapshot(config.scheduleId, {
        startDate: config.startDate,
        endDate: config.endDate,
        games: [
          makeGame({
            isoDate: config.startDate!,
            status: config.scheduleId === "204458" ? "scheduled" : "final",
            homeScore: config.scheduleId === "204458" ? null : 2,
            awayScore: config.scheduleId === "204458" ? null : 1,
          }),
        ],
      }),
    }));

    const dec27StartMs = getStartOfLocalDayUtcMs("2026-12-27", "America/Vancouver")!;

    // 1 hour before Pirates Cup starts
    const nowBeforeStart = dec27StartMs - 3_600_000;
    const { policy } = resolveTournamentPollingPolicy({
      currentScheduleId: "204458",
      entries,
      nowMs: nowBeforeStart,
    });

    expect(policy.hasLiveTournament).toBe(false);
    expect(policy.scrapingActive).toBe(false);
    expect(policy.frontendPollIntervalSeconds).toBe(86_400);
    expect(policy.nextTournamentStartAt).toBe(new Date(dec27StartMs).toISOString());

    // Wakes up 1 hour + 5s later right as Pirates Cup starts
    expect(computeNextClientPollDelayMs(policy, nowBeforeStart)).toBe(
      3_600_000 + 5_000
    );

    // 3 days before Pirates Cup: > 24h away, so strictly once a day (86,400,000 ms)
    const now3DaysBefore = dec27StartMs - 3 * 86_400_000;
    expect(computeNextClientPollDelayMs(policy, now3DaysBefore)).toBe(86_400_000);
  });
});
