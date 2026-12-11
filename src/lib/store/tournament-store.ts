import fs from "fs";
import path from "path";
import type { TournamentSnapshot } from "@/lib/types";
import { CANDY_CANE_U9_RULES } from "@/lib/rules/presets";
import { scrapePcahaPublicSchedule } from "@/lib/scraper/pcaha-public-scraper";

const DATA_DIR = path.join(process.cwd(), "data");
const TMP_DATA_DIR = path.join("/tmp", "hockey-standings-data");
const MIN_SYNC_COOLDOWN_MS = 15_000;

const memoryCache = new Map<string, TournamentSnapshot>();
const lastSyncAttempt = new Map<string, number>();

export interface TournamentSummary {
  scheduleId: string;
  title: string;
  dateRangeLabel: string;
  teamCount: number;
  gameCount: number;
  source: string;
  scrapedAt: string;
}

/**
 * Interactive mid-tournament demo fixture matching the Candy Cane Tournament preview
 * (useful before Dec 19 games appear on schedule 203665).
 */
export function getCandyCaneLivePreviewFixture(): TournamentSnapshot {
  return {
    scheduleId: "candy-cane-preview",
    title: "Candy Cane Tournament (Live Preview)",
    seasonLabel: "2026-27 Tournament",
    dateRangeLabel: "Dec 19 - 22",
    sourceUrl: "https://games.pcaha.ca/schedules/203665",
    scrapedAt: new Date().toISOString(),
    pollingIntervalSeconds: 60,
    ruleSet: CANDY_CANE_U9_RULES,
    groups: [
      {
        id: "group-a",
        name: "Group A",
        teamIds: ["rockets", "hawks", "comets", "vipers"],
      },
      {
        id: "group-b",
        name: "Group B",
        teamIds: ["bears", "wolves", "eagles", "sharks"],
      },
    ],
    teams: [
      { teamId: "rockets", teamName: "Rockets", gp: 3, w: 2, rw: 2, otw: 0, sow: 0, t: 1, l: 0, rl: 0, otl: 0, sol: 0, sp: 3, pts: 8, gf: 12, ga: 6, diff: 6, pim: 24, pimPerGp: "8:00" },
      { teamId: "hawks", teamName: "Hawks", gp: 3, w: 1, rw: 1, otw: 0, sow: 0, t: 0, l: 2, rl: 2, otl: 0, sol: 0, sp: 3, pts: 5, gf: 9, ga: 9, diff: 0, pim: 24, pimPerGp: "8:00" },
      { teamId: "comets", teamName: "Comets", gp: 2, w: 1, rw: 1, otw: 0, sow: 0, t: 0, l: 1, rl: 1, otl: 0, sol: 0, sp: 2, pts: 4, gf: 6, ga: 7, diff: -1, pim: 12, pimPerGp: "6:00" },
      { teamId: "vipers", teamName: "Vipers", gp: 2, w: 0, rw: 0, otw: 0, sow: 0, t: 1, l: 1, rl: 1, otl: 0, sol: 0, sp: 0, pts: 1, gf: 4, ga: 9, diff: -5, pim: 30, pimPerGp: "15:00" },
      { teamId: "bears", teamName: "Bears", gp: 3, w: 3, rw: 3, otw: 0, sow: 0, t: 0, l: 0, rl: 0, otl: 0, sol: 0, sp: 3, pts: 9, gf: 14, ga: 4, diff: 10, pim: 14, pimPerGp: "4:40" },
      { teamId: "wolves", teamName: "Wolves", gp: 3, w: 2, rw: 2, otw: 0, sow: 0, t: 0, l: 1, rl: 1, otl: 0, sol: 0, sp: 2, pts: 6, gf: 10, ga: 7, diff: 3, pim: 22, pimPerGp: "7:20" },
      { teamId: "eagles", teamName: "Eagles", gp: 3, w: 1, rw: 1, otw: 0, sow: 0, t: 0, l: 2, rl: 2, otl: 0, sol: 0, sp: 3, pts: 5, gf: 7, ga: 11, diff: -4, pim: 16, pimPerGp: "5:20" },
      { teamId: "sharks", teamName: "Sharks", gp: 3, w: 0, rw: 0, otw: 0, sow: 0, t: 0, l: 3, rl: 3, otl: 0, sol: 0, sp: 2, pts: 2, gf: 4, ga: 13, diff: -9, pim: 26, pimPerGp: "8:40" },
    ],
    games: [
      {
        id: "game-6",
        gameNumber: "Game 6",
        dateLabel: "Sun Dec 20",
        isoDate: "2026-12-20",
        timeLabel: "Sun 12:00 pm",
        status: "live",
        statusRaw: "LIVE",
        periodLabel: "2nd period",
        clockRemaining: "8:14 left",
        venue: "Tournament Arena",
        rink: "Rink 2",
        playoffLabel: null,
        isPlayoff: false,
        homeTeamId: "comets",
        homeTeamName: "Comets",
        homeScore: 2,
        awayTeamId: "vipers",
        awayTeamName: "Vipers",
        awayScore: 1,
        periodScores: [
          { period: "1", home: 1, away: 0 },
          { period: "2", home: 1, away: 1 },
          { period: "3", home: null, away: null },
        ],
        homePenalties: { pim: 4, hasDisqualifyingPenalty: false },
        awayPenalties: { pim: 8, hasDisqualifyingPenalty: false },
        scoring: [
          { period: "1st", time: "12:03", teamName: "Comets", scorerJersey: "#14", assists: ["#7", "#22"] },
          { period: "2nd", time: "03:41", teamName: "Vipers", scorerJersey: "#9", assists: ["#18"] },
          { period: "2nd", time: "11:20", teamName: "Comets", scorerJersey: "#21", assists: ["#14"] },
        ],
      },
      {
        id: "game-5",
        gameNumber: "Game 5",
        dateLabel: "Sun Dec 20",
        isoDate: "2026-12-20",
        timeLabel: "Sun 9:30 am",
        status: "final",
        statusRaw: "FINAL",
        venue: "Tournament Arena",
        rink: "Rink 1",
        playoffLabel: null,
        isPlayoff: false,
        homeTeamId: "hawks",
        homeTeamName: "Hawks",
        homeScore: 1,
        awayTeamId: "rockets",
        awayTeamName: "Rockets",
        awayScore: 4,
      },
      {
        id: "game-4",
        gameNumber: "Game 4",
        dateLabel: "Sat Dec 19",
        isoDate: "2026-12-19",
        timeLabel: "Sat 5:00 pm",
        status: "final",
        statusRaw: "FINAL",
        venue: "Tournament Arena",
        rink: "Rink 2",
        playoffLabel: null,
        isPlayoff: false,
        homeTeamId: "hawks",
        homeTeamName: "Hawks",
        homeScore: 6,
        awayTeamId: "vipers",
        awayTeamName: "Vipers",
        awayScore: 1,
      },
      {
        id: "game-3",
        gameNumber: "Game 3",
        dateLabel: "Sat Dec 19",
        isoDate: "2026-12-19",
        timeLabel: "Sat 2:15 pm",
        status: "final",
        statusRaw: "FINAL",
        venue: "Tournament Arena",
        rink: "Rink 1",
        playoffLabel: null,
        isPlayoff: false,
        homeTeamId: "comets",
        homeTeamName: "Comets",
        homeScore: 2,
        awayTeamId: "rockets",
        awayTeamName: "Rockets",
        awayScore: 5,
      },
      {
        id: "game-2",
        gameNumber: "Game 2",
        dateLabel: "Sat Dec 19",
        isoDate: "2026-12-19",
        timeLabel: "Sat 10:45 am",
        status: "final",
        statusRaw: "FINAL",
        venue: "Tournament Arena",
        rink: "Rink 2",
        playoffLabel: null,
        isPlayoff: false,
        homeTeamId: "rockets",
        homeTeamName: "Rockets",
        homeScore: 3,
        awayTeamId: "vipers",
        awayTeamName: "Vipers",
        awayScore: 3,
      },
      {
        id: "game-1",
        gameNumber: "Game 1",
        dateLabel: "Sat Dec 19",
        isoDate: "2026-12-19",
        timeLabel: "Sat 8:30 am",
        status: "final",
        statusRaw: "FINAL",
        venue: "Tournament Arena",
        rink: "Rink 1",
        playoffLabel: null,
        isPlayoff: false,
        homeTeamId: "comets",
        homeTeamName: "Comets",
        homeScore: 4,
        awayTeamId: "hawks",
        awayTeamName: "Hawks",
        awayScore: 2,
      },
      // Group B games
      { id: "gb-1", gameNumber: "Game 11", dateLabel: "Sat Dec 19", isoDate: "2026-12-19", timeLabel: "Sat 9:00 am", status: "final", statusRaw: "FINAL", venue: "Tournament Arena", rink: "Rink 3", playoffLabel: null, isPlayoff: false, homeTeamId: "bears", homeTeamName: "Bears", homeScore: 5, awayTeamId: "wolves", awayTeamName: "Wolves", awayScore: 2 },
      { id: "gb-2", gameNumber: "Game 12", dateLabel: "Sat Dec 19", isoDate: "2026-12-19", timeLabel: "Sat 11:15 am", status: "final", statusRaw: "FINAL", venue: "Tournament Arena", rink: "Rink 3", playoffLabel: null, isPlayoff: false, homeTeamId: "eagles", homeTeamName: "Eagles", homeScore: 4, awayTeamId: "sharks", awayTeamName: "Sharks", awayScore: 2 },
      { id: "gb-3", gameNumber: "Game 13", dateLabel: "Sat Dec 19", isoDate: "2026-12-19", timeLabel: "Sat 3:00 pm", status: "final", statusRaw: "FINAL", venue: "Tournament Arena", rink: "Rink 3", playoffLabel: null, isPlayoff: false, homeTeamId: "bears", homeTeamName: "Bears", homeScore: 4, awayTeamId: "eagles", awayTeamName: "Eagles", awayScore: 1 },
      { id: "gb-4", gameNumber: "Game 14", dateLabel: "Sat Dec 19", isoDate: "2026-12-19", timeLabel: "Sat 5:30 pm", status: "final", statusRaw: "FINAL", venue: "Tournament Arena", rink: "Rink 3", playoffLabel: null, isPlayoff: false, homeTeamId: "wolves", homeTeamName: "Wolves", homeScore: 4, awayTeamId: "sharks", awayTeamName: "Sharks", awayScore: 1 },
      { id: "gb-5", gameNumber: "Game 15", dateLabel: "Sun Dec 20", isoDate: "2026-12-20", timeLabel: "Sun 10:00 am", status: "final", statusRaw: "FINAL", venue: "Tournament Arena", rink: "Rink 3", playoffLabel: null, isPlayoff: false, homeTeamId: "bears", homeTeamName: "Bears", homeScore: 5, awayTeamId: "sharks", awayTeamName: "Sharks", awayScore: 1 },
      { id: "gb-6", gameNumber: "Game 16", dateLabel: "Sun Dec 20", isoDate: "2026-12-20", timeLabel: "Sun 12:15 pm", status: "final", statusRaw: "FINAL", venue: "Tournament Arena", rink: "Rink 3", playoffLabel: null, isPlayoff: false, homeTeamId: "wolves", homeTeamName: "Wolves", homeScore: 4, awayTeamId: "eagles", awayTeamName: "Eagles", awayScore: 2 },
    ],
    syncMeta: {
      source: "fixture",
      dataTier: "tier2-full",
      stale: false,
      lastError: null,
      daysScraped: 2,
    },
  };
}

function filePathForSchedule(scheduleId: string, dir = DATA_DIR): string {
  const safe = scheduleId.replace(/[^a-zA-Z0-9_-]/g, "");
  return path.join(dir, `schedule-${safe}.json`);
}

export function loadTournamentSnapshot(
  scheduleId: string
): TournamentSnapshot | null {
  if (scheduleId === "candy-cane-preview") {
    return getCandyCaneLivePreviewFixture();
  }
  const cached = memoryCache.get(scheduleId);
  if (cached) return cached;

  // Prefer fresh runtime snapshot in /tmp (Vercel serverless writable dir), then bundled data/
  for (const dir of [TMP_DATA_DIR, DATA_DIR]) {
    const fp = filePathForSchedule(scheduleId, dir);
    if (fs.existsSync(fp)) {
      try {
        const parsed = JSON.parse(
          fs.readFileSync(fp, "utf-8")
        ) as TournamentSnapshot;
        memoryCache.set(scheduleId, parsed);
        return parsed;
      } catch {
        // try next directory
      }
    }
  }
  return null;
}

export function saveTournamentSnapshot(snapshot: TournamentSnapshot): void {
  memoryCache.set(snapshot.scheduleId, snapshot);
  const serialized = JSON.stringify(snapshot, null, 2);
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(filePathForSchedule(snapshot.scheduleId, DATA_DIR), serialized);
  } catch {
    // Fallback to /tmp on read-only serverless filesystems (e.g., Vercel)
    try {
      fs.mkdirSync(TMP_DATA_DIR, { recursive: true });
      fs.writeFileSync(
        filePathForSchedule(snapshot.scheduleId, TMP_DATA_DIR),
        serialized
      );
    } catch {
      // Keep hot in-memory cache even if disk writes are disabled
    }
  }
}

export function listAvailableTournaments(): TournamentSummary[] {
  const list: TournamentSummary[] = [];
  if (fs.existsSync(DATA_DIR)) {
    const files = fs
      .readdirSync(DATA_DIR)
      .filter((f) => f.startsWith("schedule-") && f.endsWith(".json"))
      .sort();
    for (const file of files) {
      try {
        const snap = JSON.parse(
          fs.readFileSync(path.join(DATA_DIR, file), "utf-8")
        ) as TournamentSnapshot;
        list.push({
          scheduleId: snap.scheduleId,
          title: snap.title,
          dateRangeLabel: snap.dateRangeLabel,
          teamCount: snap.teams.length,
          gameCount: snap.games.length,
          source: snap.syncMeta.source,
          scrapedAt: snap.scrapedAt,
        });
      } catch {
        // ignore corrupt file
      }
    }
  }

  // Always include the live-preview fixture so participants can inspect live-game UX
  const preview = getCandyCaneLivePreviewFixture();
  list.push({
    scheduleId: preview.scheduleId,
    title: preview.title,
    dateRangeLabel: preview.dateRangeLabel,
    teamCount: preview.teams.length,
    gameCount: preview.games.length,
    source: preview.syncMeta.source,
    scrapedAt: preview.scrapedAt,
  });

  return list;
}

export async function syncTournamentFromPcaha(
  scheduleId: string,
  force = false
): Promise<{
  snapshot: TournamentSnapshot;
  skippedDueToCooldown: boolean;
}> {
  if (scheduleId === "candy-cane-preview") {
    return {
      snapshot: getCandyCaneLivePreviewFixture(),
      skippedDueToCooldown: false,
    };
  }

  const now = Date.now();
  const prevAttempt = lastSyncAttempt.get(scheduleId) ?? 0;
  const existing = loadTournamentSnapshot(scheduleId);

  if (!force && existing && now - prevAttempt < MIN_SYNC_COOLDOWN_MS) {
    return { snapshot: existing, skippedDueToCooldown: true };
  }

  lastSyncAttempt.set(scheduleId, now);
  try {
    const scraped = await scrapePcahaPublicSchedule(scheduleId, {
      groupNames:
        scheduleId === "202755"
          ? ["Gold Group", "Blue Group", "Black Group", "White Group"]
          : ["Group A", "Group B", "Group C", "Group D"],
    });
    saveTournamentSnapshot(scraped);
    return { snapshot: scraped, skippedDueToCooldown: false };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (existing) {
      const staleCopy: TournamentSnapshot = {
        ...existing,
        syncMeta: {
          ...existing.syncMeta,
          stale: true,
          lastError: msg,
        },
      };
      memoryCache.set(scheduleId, staleCopy);
      return { snapshot: staleCopy, skippedDueToCooldown: false };
    }
    throw err;
  }
}
