import { describe, expect, it, vi } from "vitest";
import { scrapeSpordleSchedule } from "@/lib/scraper/spordle-api-scraper";
import type { TournamentSnapshot } from "@/lib/types";

const SAMPLE_U18T5041_LIST = {
  number: "U18T5041",
  date: "2026-11-15",
  startTime: "2026-11-15T14:45:00.000Z",
  endTime: "2026-11-15T16:15:00.000Z",
  timezone: "America/Vancouver",
  division: "U18",
  category: "C",
  seasonId: "2026-27",
  scheduleId: 202755,
  groupId: null,
  homeTeamId: 177926,
  awayTeamId: 223572,
  status: "Active",
  comments: "SEMI FINAL - 2nd vs. 3rd",
  isApproved: true,
  isCertified: true,
  id: 1007200,
  updatedAt: "2026-11-15T16:30:27.332Z",
  surface: {
    id: 158,
    name: "1",
    alias: "Main",
    timezone: "America/Vancouver",
    venue: {
      id: "31dc2c9f-b89f-4caa-bdda-4471daa85125",
      name: "Poirier Sport & Leisure Complex",
      city: "Coquitlam",
      region: "BC",
    },
  },
  schedule: {
    id: 202755,
    name: "CMHA GOLD CLASSIC",
    type: "Tournament",
    division: "U18",
    category: "C",
    startDate: "2026-11-11T00:00:00.000Z",
    endDate: "2026-11-15T00:00:00.000Z",
    seasonId: "2026-27",
    officeId: 274,
  },
  teamStats: [
    {
      gameId: 1007200,
      teamId: 223572,
      pim: 30,
      points: 1,
      goalFor: 5,
      goalAgainst: 6,
      gameResult: "loss",
      winLossType: "overtime",
      sportsmanship: 0,
      sportsmanshipPim: {
        totalPim: 30,
        regularTimePim: 8,
      },
      penaltyOccurrences: 7,
    },
    {
      gameId: 1007200,
      teamId: 177926,
      pim: 6,
      points: 2,
      goalFor: 6,
      goalAgainst: 5,
      gameResult: "win",
      winLossType: "overtime",
      sportsmanship: 1,
      sportsmanshipPim: {
        totalPim: 6,
        regularTimePim: 6,
      },
      penaltyOccurrences: 3,
    },
  ],
};

const SAMPLE_RR_SHOOTOUT_LIST = {
  ...SAMPLE_U18T5041_LIST,
  id: 1007197,
  number: "U18T5042",
  date: "2026-11-14",
  startTime: "2026-11-14T18:00:00.000Z",
  endTime: "2026-11-14T19:30:00.000Z",
  homeTeamId: 177912,
  awayTeamId: 177901,
  comments: null,
  surface: {
    id: 156,
    name: "1 Mars",
    alias: null,
    timezone: "America/Vancouver",
    venue: {
      name: "Planet Ice Coquitlam",
    },
  },
  teamStats: [
    {
      gameId: 1007197,
      teamId: 177912,
      pim: 4,
      points: 2,
      goalFor: 4,
      goalAgainst: 3,
      gameResult: "win",
      winLossType: "shootout",
      sportsmanship: 1,
      sportsmanshipPim: { totalPim: 4, regularTimePim: 4 },
      penaltyOccurrences: 2,
    },
    {
      gameId: 1007197,
      teamId: 177901,
      pim: 10,
      points: 1,
      goalFor: 3,
      goalAgainst: 4,
      gameResult: "loss",
      winLossType: "shootout",
      sportsmanship: 1,
      sportsmanshipPim: { totalPim: 10, regularTimePim: 10 },
      penaltyOccurrences: 5,
    },
  ],
};

const SAMPLE_DETAIL_1007200 = {
  id: 1007200,
  number: "U18T5041",
  homeTeamId: 177926,
  awayTeamId: 223572,
  homeTeam: {
    id: 177926,
    name: "BURNABY MHA U18 C2",
    shortName: "BURNABY U18 C2",
    logoUrl: "https://cdn.example.com/burnaby.jpg",
  },
  awayTeam: {
    id: 223572,
    name: "COQUITLAM MHA U18 C5",
    shortName: "COQUITLAM U18 C5",
    logoUrl: "https://cdn.example.com/coquitlam.png",
  },
  isLive: false,
  score: { "177926": 6, "223572": 5 },
  documents: [],
};

const SAMPLE_DETAIL_1007197 = {
  id: 1007197,
  number: "U18T5042",
  homeTeamId: 177912,
  awayTeamId: 177901,
  homeTeam: {
    id: 177912,
    name: "COQUITLAM MHA U18 C4",
    logoUrl: "https://cdn.example.com/coquitlam.png",
  },
  awayTeam: {
    id: 177901,
    name: "NORTH VANCOUVER MHA U18 C5",
    logoUrl: "https://cdn.example.com/northvan.png",
  },
  isLive: false,
  score: { "177912": 4, "177901": 3 },
  documents: [],
};

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("Spordle API Scraper", () => {
  it("fails fast when required server API key env vars are missing", async () => {
    const prevKey = process.env.SPORDLE_API_KEY;
    const prevPub = process.env.SPORDLE_PUB_API_KEY;
    delete process.env.SPORDLE_API_KEY;
    delete process.env.SPORDLE_PUB_API_KEY;

    try {
      await expect(scrapeSpordleSchedule("202755")).rejects.toThrow(
        /SPORDLE_API_KEY/
      );
      await expect(
        scrapeSpordleSchedule("202755", { apiKey: "key-1" })
      ).rejects.toThrow(/SPORDLE_PUB_API_KEY/);
    } finally {
      if (prevKey !== undefined) process.env.SPORDLE_API_KEY = prevKey;
      if (prevPub !== undefined) process.env.SPORDLE_PUB_API_KEY = prevPub;
    }
  });

  it("resolves PCAHA URL, paginates /api/games, hydrates teams, and maps OT/SO + U18T5041 SP disqualification", async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.startsWith("https://api.play.spordle.com/api/games")) {
        const parsed = new URL(url);
        const filter = JSON.parse(parsed.searchParams.get("filter") || "{}");
        if (filter.skip === 0) {
          return makeJsonResponse([SAMPLE_RR_SHOOTOUT_LIST]);
        }
        if (filter.skip === 1) {
          return makeJsonResponse([SAMPLE_U18T5041_LIST]);
        }
        return makeJsonResponse([]);
      }
      if (url.includes("/api/sp/games/1007200")) {
        return makeJsonResponse(SAMPLE_DETAIL_1007200);
      }
      if (url.includes("/api/sp/games/1007197")) {
        return makeJsonResponse(SAMPLE_DETAIL_1007197);
      }
      return makeJsonResponse({ error: "not found" }, 404);
    });

    const snapshot = await scrapeSpordleSchedule(
      "https://games.pcaha.ca/schedules/202755",
      {
        apiKey: "test-api-key",
        pubApiKey: "test-pub-key",
        pageLimit: 1,
        fetchImpl: fetchMock as unknown as typeof fetch,
      }
    );

    expect(snapshot.scheduleId).toBe("202755");
    expect(snapshot.sourceUrl).toBe("https://games.pcaha.ca/schedules/202755");
    expect(snapshot.title).toBe("CMHA GOLD CLASSIC");
    expect(snapshot.dateRangeLabel).toBe("Nov 11 - 15");
    expect(snapshot.pollingIntervalSeconds).toBe(300);
    expect(snapshot.syncMeta.source).toBe("spordle-api");
    expect(snapshot.syncMeta.dataTier).toBe("tier2-full");
    expect(snapshot.syncMeta.daysScraped).toBe(2);
    expect(snapshot.games.length).toBe(2);

    // Check U18T5041 OT game + authoritative SP=0 disqualification (regularTimePim 8 <= 12, totalPim 30)
    const semi = snapshot.games.find((g) => g.gameNumber === "U18T5041")!;
    expect(semi.spordleGameId).toBe(1007200);
    expect(semi.status).toBe("final_ot");
    expect(semi.statusRaw).toBe("FINAL/OT");
    expect(semi.isoDate).toBe("2026-11-15");
    expect(semi.dateLabel).toBe("Sun 15");
    expect(semi.timeLabel).toMatch(/6:45\s*AM/i);
    expect(semi.venue).toBe("Poirier Sport & Leisure Complex");
    expect(semi.rink).toBe("Rink 1 (Main)");
    expect(semi.isPlayoff).toBe(true);
    expect(semi.playoffLabel).toBe("SEMI FINAL - 2nd vs. 3rd");
    expect(semi.homeTeamName).toBe("BURNABY MHA U18 C2");
    expect(semi.awayTeamName).toBe("COQUITLAM MHA U18 C5");
    expect(semi.homeLogoUrl).toBe("https://cdn.example.com/burnaby.jpg");
    expect(semi.awayLogoUrl).toBe("https://cdn.example.com/coquitlam.png");
    expect(semi.homeScore).toBe(6);
    expect(semi.awayScore).toBe(5);
    expect(semi.awayPenalties).toEqual({
      pim: 30,
      regularTimePim: 8,
      penaltyOccurrences: 7,
      sportsmanshipAwarded: 0,
      hasDisqualifyingPenalty: true,
      disqualifyingNote: "Disqualifying penalty (0 SP per Spordle)",
    });
    expect(semi.homePenalties).toEqual({
      pim: 6,
      regularTimePim: 6,
      penaltyOccurrences: 3,
      sportsmanshipAwarded: 1,
      hasDisqualifyingPenalty: false,
      disqualifyingNote: undefined,
    });

    // Check shootout game mapping
    const soGame = snapshot.games.find((g) => g.gameNumber === "U18T5042")!;
    expect(soGame.status).toBe("final_so");
    expect(soGame.statusRaw).toBe("FINAL/SO");
    expect(soGame.venue).toBe("Planet Ice Coquitlam");
    expect(soGame.rink).toBe("1 Mars");
    expect(soGame.isPlayoff).toBe(false);

    // Check aggregated team standings
    const burnaby = snapshot.teams.find((t) => t.teamId === "177926")!;
    expect(burnaby.gp).toBe(1);
    expect(burnaby.otw).toBe(1);
    expect(burnaby.sp).toBe(1);
    expect(burnaby.pim).toBe(6);
  });

  it("reuses cached team metadata on subsequent polls with zero pub-api hydration calls", async () => {
    const previousSnapshot: TournamentSnapshot = {
      scheduleId: "202755",
      title: "CMHA GOLD CLASSIC",
      seasonLabel: "2026-27 Tournament",
      dateRangeLabel: "Nov 11 - 15",
      sourceUrl: "https://games.pcaha.ca/schedules/202755",
      scrapedAt: "2026-11-15T17:00:00.000Z",
      pollingIntervalSeconds: 300,
      teams: [
        {
          teamId: "177926",
          teamName: "BURNABY MHA U18 C2",
          logoUrl: "https://cdn.example.com/burnaby.jpg",
          gp: 1, w: 1, rw: 0, otw: 1, sow: 0, t: 0, l: 0, rl: 0, otl: 0, sol: 0,
          sp: 1, pts: 3, gf: 6, ga: 5, diff: 1, pim: 6, pimPerGp: "6:00",
        },
        {
          teamId: "223572",
          teamName: "COQUITLAM MHA U18 C5",
          logoUrl: "https://cdn.example.com/coquitlam.png",
          gp: 1, w: 0, rw: 0, otw: 0, sow: 0, t: 0, l: 1, rl: 0, otl: 1, sol: 0,
          sp: 0, pts: 1, gf: 5, ga: 6, diff: -1, pim: 30, pimPerGp: "30:00",
        },
      ],
      games: [
        {
          id: "U18T5041-223572-177926",
          spordleGameId: 1007200,
          gameNumber: "U18T5041",
          dateLabel: "Sun 15",
          isoDate: "2026-11-15",
          updatedAt: "2026-11-15T16:30:27.332Z",
          timeLabel: "6:45 AM",
          status: "final_ot",
          statusRaw: "FINAL/OT",
          venue: "Poirier Sport & Leisure Complex",
          rink: "Rink 1 (Main)",
          playoffLabel: "SEMI FINAL - 2nd vs. 3rd",
          isPlayoff: true,
          awayTeamId: "223572",
          awayTeamName: "COQUITLAM MHA U18 C5",
          awayLogoUrl: "https://cdn.example.com/coquitlam.png",
          awayScore: 5,
          homeTeamId: "177926",
          homeTeamName: "BURNABY MHA U18 C2",
          homeLogoUrl: "https://cdn.example.com/burnaby.jpg",
          homeScore: 6,
          homePlayerStats: [
            {
              playerId: "36657",
              jerseyNumber: "17",
              playerName: "Avyn Garcha",
              goals: 1,
              assists: 1,
              points: 2,
              pim: 0,
            },
          ],
          awayPlayerStats: [
            {
              playerId: "35679",
              jerseyNumber: "10",
              playerName: "Brayden Stephen",
              goals: 0,
              assists: 0,
              points: 0,
              pim: 12,
            },
          ],
        },
      ],
      groups: [],
      ruleSet: (await import("@/lib/rules/presets")).U18C_GOLD_CLASSIC_RULES,
      syncMeta: {
        source: "spordle-api",
        dataTier: "tier2-full",
        stale: false,
        lastError: null,
        daysScraped: 1,
      },
    };

    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.startsWith("https://api.play.spordle.com/api/games")) {
        return makeJsonResponse([SAMPLE_U18T5041_LIST]);
      }
      throw new Error(`Unexpected detail call: ${url}`);
    });

    const snapshot = await scrapeSpordleSchedule("202755", {
      apiKey: "test-api-key",
      pubApiKey: "test-pub-key",
      previousSnapshot,
      now: new Date("2026-11-16T00:00:00.000Z"),
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(snapshot.games[0].homeTeamName).toBe("BURNABY MHA U18 C2");
    expect(snapshot.games[0].awayLogoUrl).toBe("https://cdn.example.com/coquitlam.png");
    expect(snapshot.games[0].homePlayerStats?.[0]?.playerName).toBe("Avyn Garcha");
  });

  it("hydrates active-window games and maps isLive + score map", async () => {
    const liveGameListItem = {
      ...SAMPLE_U18T5041_LIST,
      id: 2000001,
      number: "U18T9999",
      date: "2026-12-20",
      startTime: "2026-12-20T18:00:00.000Z",
      endTime: "2026-12-20T19:30:00.000Z",
      comments: null,
      teamStats: [],
    };

    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.startsWith("https://api.play.spordle.com/api/games")) {
        return makeJsonResponse([liveGameListItem]);
      }
      if (url.endsWith("/api/sp/games/2000001/boxscore")) {
        return makeJsonResponse({ goals: [], penalties: [], shootout: [] });
      }
      if (url.includes("/api/sp/games/2000001")) {
        return makeJsonResponse({
          ...SAMPLE_DETAIL_1007200,
          id: 2000001,
          isLive: true,
          score: { "177926": 3, "223572": 2 },
        });
      }
      return makeJsonResponse({}, 404);
    });

    const snapshot = await scrapeSpordleSchedule("202755", {
      apiKey: "test-api-key",
      pubApiKey: "test-pub-key",
      now: new Date("2026-12-20T18:45:00.000Z"),
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(snapshot.games[0].status).toBe("live");
    expect(snapshot.games[0].statusRaw).toBe("LIVE");
    expect(snapshot.games[0].homeScore).toBe(3);
    expect(snapshot.games[0].awayScore).toBe(2);
  });

  it("returns a valid empty snapshot for pre-tournament schedules with 0 games", async () => {
    const fetchMock = vi.fn(async () => makeJsonResponse([]));
    const snapshot = await scrapeSpordleSchedule("202755", {
      apiKey: "test-api-key",
      pubApiKey: "test-pub-key",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(snapshot.games).toEqual([]);
    expect(snapshot.teams).toEqual([]);
    expect(snapshot.groups).toEqual([]);
    expect(snapshot.title).toBe("CMHA Gold Classic");
    expect(snapshot.syncMeta.source).toBe("spordle-api");
    expect(snapshot.syncMeta.dataTier).toBe("tier2-full");
  });

  it("throws descriptive errors on HTTP failures or malformed payloads", async () => {
    const errFetch = vi.fn(async () => makeJsonResponse({ message: "Unauthorized" }, 401));
    await expect(
      scrapeSpordleSchedule("202755", {
        apiKey: "bad-key",
        pubApiKey: "bad-pub",
        fetchImpl: errFetch as unknown as typeof fetch,
      })
    ).rejects.toThrow(/HTTP 401/);

    const badSchemaFetch = vi.fn(async () => makeJsonResponse({ notAnArray: true }));
    await expect(
      scrapeSpordleSchedule("202755", {
        apiKey: "test-key",
        pubApiKey: "test-pub",
        fetchImpl: badSchemaFetch as unknown as typeof fetch,
      })
    ).rejects.toThrow(/schema validation failed/i);
  });

  it("hydrates /boxscore player goals, assists, and official PIM parity across all penalty durations with graceful fallback", async () => {
    const { mapSpordleGameBoxscore, resolveSpordlePenaltyMinutes } = await import(
      "@/lib/scraper/spordle-api-scraper"
    );

    expect(resolveSpordlePenaltyMinutes({ name: "Minor", description: null })).toBe(2);
    expect(resolveSpordlePenaltyMinutes({ name: "Double Minor", description: null })).toBe(4);
    expect(resolveSpordlePenaltyMinutes({ name: "Major", description: "5 min" })).toBe(5);
    expect(resolveSpordlePenaltyMinutes({ name: "Match", description: "5 min" })).toBe(5);
    expect(resolveSpordlePenaltyMinutes({ name: "Misconduct", description: "10 min" })).toBe(10);
    expect(resolveSpordlePenaltyMinutes({ name: "Game Misconduct", description: null })).toBe(10);
    expect(resolveSpordlePenaltyMinutes({ name: "Gross Misconduct", description: null })).toBe(10);

    const mapped = mapSpordleGameBoxscore(
      {
        gameNumber: "U18T5041",
        teams: [],
        shootout: [],
        goals: [
          {
            gameTime: { period: "1", minutes: 5, seconds: 35, elapsedMinutes: 9, elapsedSeconds: 25 },
            teamId: 177926,
            participant: { participantId: 45976, number: 16, fullName: "QIHANG SUN" },
            assists: [
              { participantId: 45442, number: 10, fullName: "BRANDON AKIRA WONG" },
              { participantId: 36657, number: 17, fullName: "AVYN GARCHA" },
            ],
          },
          {
            gameTime: { period: "OT", minutes: 3, seconds: 25, periodOT: 1, elapsedMinutes: 1, elapsedSeconds: 35 },
            teamId: 177926,
            participant: { participantId: 36657, number: 17, fullName: "AVYN GARCHA" },
            assists: [{ participantId: 40525, number: 11, fullName: "NICO MALET VEALE" }],
          },
        ],
        penalties: [
          {
            gameTime: { period: "1", minutes: 8, seconds: 4, elapsedMinutes: 6, elapsedSeconds: 56 },
            teamId: 223572,
            infraction: "Tripping",
            duration: { name: "Minor", description: null },
            participant: { participantId: 35679, number: 10, fullName: "BRAYDEN STEPHEN" },
            isBenchPenalty: false,
          },
          {
            gameTime: { period: "OT", minutes: 3, seconds: 25, periodOT: 1, elapsedMinutes: 1, elapsedSeconds: 35 },
            teamId: 223572,
            infraction: "Unsportsmanlike Conduct",
            duration: { name: "Misconduct", description: "10 min" },
            participant: { participantId: 35679, number: 10, fullName: "BRAYDEN STEPHEN" },
            isBenchPenalty: false,
          },
          {
            gameTime: { period: "2", minutes: 10, seconds: 0, elapsedMinutes: 10, elapsedSeconds: 0 },
            teamId: 223572,
            infraction: "Too Many Players",
            duration: { name: "Minor", description: null },
            participant: null,
            isBenchPenalty: true,
          },
        ],
      },
      "177926",
      "223572",
      { homeTeamName: "BURNABY MHA U18 C2", awayTeamName: "COQUITLAM MHA U18 C5" }
    );

    expect(mapped.homePlayerStats?.[0]).toMatchObject({
      playerId: "36657",
      jerseyNumber: "17",
      playerName: "Avyn Garcha",
      goals: 1,
      assists: 1,
      points: 2,
      pim: 0,
    });
    expect(mapped.awayPlayerStats?.[0]).toMatchObject({
      playerId: "35679",
      jerseyNumber: "10",
      playerName: "Brayden Stephen",
      pim: 12,
    });
    expect(mapped.awayPlayerStats?.[0]?.penalties).toHaveLength(2);
    expect(mapped.awayPlayerStats?.[1]).toMatchObject({
      isBench: true,
      playerName: "Team Bench",
      pim: 2,
    });
    expect(mapped.periodScores).toEqual([
      { period: "1", home: 1, away: 0 },
      { period: "2", home: 0, away: 0 },
      { period: "3", home: 0, away: 0 },
      { period: "OT", home: 1, away: 0 },
    ]);
    expect(mapped.scoring).toHaveLength(2);

    // Non-fatal fallback when /boxscore returns 404
    const fallbackFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.startsWith("https://api.play.spordle.com/api/games")) {
        return makeJsonResponse([SAMPLE_U18T5041_LIST]);
      }
      if (url.endsWith("/boxscore")) {
        return makeJsonResponse({ error: "not found" }, 404);
      }
      if (url.includes("/api/sp/games/1007200")) {
        return makeJsonResponse(SAMPLE_DETAIL_1007200);
      }
      return makeJsonResponse({}, 404);
    });

    const fallbackSnap = await scrapeSpordleSchedule("202755", {
      apiKey: "test-api-key",
      pubApiKey: "test-pub-key",
      fetchImpl: fallbackFetch as unknown as typeof fetch,
    });
    expect(fallbackSnap.games).toHaveLength(1);
    expect(fallbackSnap.games[0].homePlayerStats).toBeUndefined();
    expect(fallbackSnap.games[0].awayPlayerStats).toBeUndefined();
  });
});

