import type {
  TournamentLogoSurfaceHint,
  TournamentSnapshot,
} from "@/lib/types";
import {
  applyTournamentLogoMetadata,
  resolveTournamentLogo,
} from "@/lib/branding/logos";
import {
  DEFAULT_POLLING_INTERVAL_SECONDS,
  getSupportedTournaments,
  getTournamentConfig,
} from "@/lib/config/tournaments";
import { CANDY_CANE_U9_RULES } from "@/lib/rules/presets";
import { scrapeSpordleSchedule } from "@/lib/scraper/spordle-api-scraper";
import {
  getStorageAdapter,
  readBundledSnapshotSeed,
  type TournamentOverrides,
} from "@/lib/store/storage-adapter";

const MANUAL_SYNC_COOLDOWN_SECONDS = 15;
const FORCE_SYNC_MUTEX_SECONDS = 5;

export interface TournamentSummary {
  scheduleId: string;
  title: string;
  dateRangeLabel: string;
  logoUrl?: string;
  logoAlt?: string;
  logoSurfaceHint?: TournamentLogoSurfaceHint;
  teamCount: number;
  gameCount: number;
  source: string;
  scrapedAt: string;
}

/**
 * Interactive mid-tournament demo fixture matching the Candy Cane Tournament preview.
 */
export function getCandyCaneLivePreviewFixture(): TournamentSnapshot {
  return applyTournamentLogoMetadata({
    scheduleId: "candy-cane-preview",
    title: "Candy Cane Tournament (Live Preview)",
    seasonLabel: "2026-27 Tournament",
    dateRangeLabel: "Dec 19 - 22",
    sourceUrl: "https://games.pcaha.ca/schedules/203665",
    scrapedAt: new Date().toISOString(),
    pollingIntervalSeconds: DEFAULT_POLLING_INTERVAL_SECONDS,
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
        homePlayerStats: [
          {
            playerId: "cc-comets-14",
            jerseyNumber: "14",
            playerName: "Alex Chen",
            goals: 1,
            assists: 1,
            points: 2,
            pim: 2,
            penalties: [
              { period: "2nd", time: "06:15", infraction: "Tripping", durationLabel: "Minor", minutes: 2 },
            ],
          },
          {
            playerId: "cc-comets-21",
            jerseyNumber: "21",
            playerName: "Maya Patel",
            goals: 1,
            assists: 0,
            points: 1,
            pim: 0,
          },
          {
            playerId: "cc-comets-7",
            jerseyNumber: "7",
            goals: 0,
            assists: 1,
            points: 1,
            pim: 2,
            penalties: [
              { period: "1st", time: "04:50", infraction: "Hooking", durationLabel: "Minor", minutes: 2 },
            ],
          },
          {
            playerId: "cc-comets-22",
            jerseyNumber: "22",
            playerName: "Liam Brooks",
            goals: 0,
            assists: 1,
            points: 1,
            pim: 0,
          },
        ],
        awayPlayerStats: [
          {
            playerId: "cc-vipers-9",
            jerseyNumber: "9",
            playerName: "Noah Kim",
            goals: 1,
            assists: 0,
            points: 1,
            pim: 4,
            penalties: [
              { period: "1st", time: "09:12", infraction: "Slashing", durationLabel: "Minor", minutes: 2 },
              { period: "2nd", time: "08:40", infraction: "Roughing", durationLabel: "Minor", minutes: 2 },
            ],
          },
          {
            playerId: "cc-vipers-18",
            jerseyNumber: "18",
            goals: 0,
            assists: 1,
            points: 1,
            pim: 4,
            penalties: [
              { period: "1st", time: "02:30", infraction: "Body-Checking", durationLabel: "Minor", minutes: 2 },
              { period: "2nd", time: "05:05", infraction: "Holding", durationLabel: "Minor", minutes: 2 },
            ],
          },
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
        homePlayerStats: [
          {
            playerId: "cc-hawks-11",
            jerseyNumber: "11",
            playerName: "Ethan Reid",
            goals: 1,
            assists: 0,
            points: 1,
            pim: 2,
            penalties: [
              { period: "2nd", time: "10:05", infraction: "Cross-Checking", durationLabel: "Minor", minutes: 2 },
            ],
          },
        ],
        awayPlayerStats: [
          {
            playerId: "cc-rockets-19",
            jerseyNumber: "19",
            playerName: "Chloe Park",
            goals: 2,
            assists: 1,
            points: 3,
            pim: 0,
          },
          {
            playerId: "cc-rockets-8",
            jerseyNumber: "8",
            playerName: "Owen Singh",
            goals: 1,
            assists: 2,
            points: 3,
            pim: 2,
            penalties: [
              { period: "3rd", time: "03:45", infraction: "Tripping", durationLabel: "Minor", minutes: 2 },
            ],
          },
          {
            playerId: "cc-rockets-4",
            jerseyNumber: "4",
            goals: 1,
            assists: 0,
            points: 1,
            pim: 0,
          },
        ],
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
        homePlayerStats: [
          {
            playerId: "cc-comets-14",
            jerseyNumber: "14",
            playerName: "Alex Chen",
            goals: 1,
            assists: 1,
            points: 2,
            pim: 0,
          },
          {
            playerId: "cc-comets-21",
            jerseyNumber: "21",
            playerName: "Maya Patel",
            goals: 1,
            assists: 0,
            points: 1,
            pim: 2,
            penalties: [
              { period: "2nd", time: "07:10", infraction: "Interference", durationLabel: "Minor", minutes: 2 },
            ],
          },
        ],
        awayPlayerStats: [
          {
            playerId: "cc-rockets-19",
            jerseyNumber: "19",
            playerName: "Chloe Park",
            goals: 2,
            assists: 2,
            points: 4,
            pim: 2,
            penalties: [
              { period: "1st", time: "11:40", infraction: "Hooking", durationLabel: "Minor", minutes: 2 },
            ],
          },
          {
            playerId: "cc-rockets-8",
            jerseyNumber: "8",
            playerName: "Owen Singh",
            goals: 2,
            assists: 0,
            points: 2,
            pim: 0,
          },
        ],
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
        homePlayerStats: [
          {
            playerId: "cc-comets-14",
            jerseyNumber: "14",
            playerName: "Alex Chen",
            goals: 2,
            assists: 1,
            points: 3,
            pim: 0,
          },
          {
            playerId: "cc-comets-7",
            jerseyNumber: "7",
            goals: 1,
            assists: 1,
            points: 2,
            pim: 0,
          },
        ],
        awayPlayerStats: [
          {
            playerId: "cc-hawks-11",
            jerseyNumber: "11",
            playerName: "Ethan Reid",
            goals: 1,
            assists: 1,
            points: 2,
            pim: 2,
            penalties: [
              { period: "3rd", time: "01:15", infraction: "Slashing", durationLabel: "Minor", minutes: 2 },
            ],
          },
        ],
      },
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
  });
}

function applyOverrides(
  snapshot: TournamentSnapshot,
  overrides: TournamentOverrides | null
): TournamentSnapshot {
  if (!overrides?.coinTossOverrides) {
    return snapshot;
  }
  return {
    ...snapshot,
    coinTossOverrides: {
      ...snapshot.coinTossOverrides,
      ...overrides.coinTossOverrides,
    },
  };
}

export function isSnapshotStale(
  snapshot: TournamentSnapshot,
  nowMs: number = Date.now()
): boolean {
  const scrapedMs = Date.parse(snapshot.scrapedAt);
  if (Number.isNaN(scrapedMs)) return true;
  const intervalSeconds =
    snapshot.pollingIntervalSeconds || DEFAULT_POLLING_INTERVAL_SECONDS;
  return nowMs - scrapedMs > intervalSeconds * 1000;
}

function backfillBoxscoresFromSeed(
  stored: TournamentSnapshot,
  scheduleId: string
): TournamentSnapshot {
  const needsBackfill = stored.games.some(
    (g) =>
      g.status !== "scheduled" &&
      g.homePlayerStats === undefined &&
      g.awayPlayerStats === undefined
  );
  if (!needsBackfill) return stored;

  const seed = readBundledSnapshotSeed(scheduleId);
  if (!seed || seed.games.length === 0) return stored;

  const seedBySpordleId = new Map<number, TournamentSnapshot["games"][number]>();
  const seedById = new Map<string, TournamentSnapshot["games"][number]>();
  for (const sg of seed.games) {
    if (sg.homePlayerStats === undefined && sg.awayPlayerStats === undefined) {
      continue;
    }
    if (typeof sg.spordleGameId === "number") {
      seedBySpordleId.set(sg.spordleGameId, sg);
    }
    seedById.set(sg.id, sg);
  }
  if (seedBySpordleId.size === 0 && seedById.size === 0) return stored;

  let changed = false;
  const games = stored.games.map((g) => {
    if (
      g.status === "scheduled" ||
      g.homePlayerStats !== undefined ||
      g.awayPlayerStats !== undefined
    ) {
      return g;
    }
    const seedGame =
      (typeof g.spordleGameId === "number"
        ? seedBySpordleId.get(g.spordleGameId)
        : undefined) ?? seedById.get(g.id);
    if (!seedGame) return g;

    const scoresMatch =
      seedGame.homeScore === g.homeScore && seedGame.awayScore === g.awayScore;
    const updatedAtMatches =
      Boolean(seedGame.updatedAt) && seedGame.updatedAt === g.updatedAt;
    if (!scoresMatch && !updatedAtMatches) return g;

    changed = true;
    return {
      ...g,
      homePlayerStats: seedGame.homePlayerStats,
      awayPlayerStats: seedGame.awayPlayerStats,
      periodScores: g.periodScores ?? seedGame.periodScores,
      scoring: g.scoring ?? seedGame.scoring,
    };
  });

  return changed ? { ...stored, games } : stored;
}

export async function loadTournamentSnapshot(
  scheduleId: string
): Promise<TournamentSnapshot | null> {
  if (scheduleId === "candy-cane-preview") {
    return getCandyCaneLivePreviewFixture();
  }

  const adapter = getStorageAdapter();

  try {
    const [stored, overrides] = await Promise.all([
      adapter.getSnapshot(scheduleId),
      adapter.getOverrides(scheduleId),
    ]);

    const base = stored
      ? backfillBoxscoresFromSeed(stored, scheduleId)
      : readBundledSnapshotSeed(scheduleId);
    if (!base) return null;
    return applyTournamentLogoMetadata(applyOverrides(base, overrides));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const seed = readBundledSnapshotSeed(scheduleId);
    if (!seed) return null;
    return applyTournamentLogoMetadata({
      ...seed,
      syncMeta: {
        ...seed.syncMeta,
        stale: true,
        lastError: `Storage read failed: ${msg}`,
      },
    });
  }
}

export async function saveTournamentSnapshot(
  snapshot: TournamentSnapshot
): Promise<void> {
  const adapter = getStorageAdapter();
  await adapter.setSnapshot(snapshot);
}

export async function saveTournamentOverrides(
  scheduleId: string,
  overrides: TournamentOverrides
): Promise<void> {
  const adapter = getStorageAdapter();
  await adapter.setOverrides(scheduleId, overrides);
}

export async function listAvailableTournaments(): Promise<TournamentSummary[]> {
  const configured = getSupportedTournaments();
  const snapshots = await Promise.all(
    configured.map((config) => loadTournamentSnapshot(config.scheduleId))
  );

  const list: TournamentSummary[] = configured.map((config, idx) => {
    const snap = snapshots[idx];
    if (snap) {
      return {
        scheduleId: snap.scheduleId,
        title: snap.title,
        dateRangeLabel: snap.dateRangeLabel,
        logoUrl: snap.logoUrl,
        logoAlt: snap.logoAlt,
        logoSurfaceHint: snap.logoSurfaceHint,
        teamCount: snap.teams.length,
        gameCount: snap.games.length,
        source: snap.syncMeta.source,
        scrapedAt: snap.scrapedAt,
      };
    }
    const logo = resolveTournamentLogo(config.scheduleId, config.name);
    return {
      scheduleId: config.scheduleId,
      title: config.name,
      dateRangeLabel: "",
      logoUrl: logo?.logoUrl,
      logoAlt: logo?.logoAlt,
      logoSurfaceHint: logo?.logoSurfaceHint,
      teamCount: 0,
      gameCount: 0,
      source: "spordle-api",
      scrapedAt: "",
    };
  });

  // Always include the live-preview fixture so participants can inspect live-game UX
  const preview = getCandyCaneLivePreviewFixture();
  list.push({
    scheduleId: preview.scheduleId,
    title: preview.title,
    dateRangeLabel: preview.dateRangeLabel,
    logoUrl: preview.logoUrl,
    logoAlt: preview.logoAlt,
    logoSurfaceHint: preview.logoSurfaceHint,
    teamCount: preview.teams.length,
    gameCount: preview.games.length,
    source: preview.syncMeta.source,
    scrapedAt: preview.scrapedAt,
  });

  return list;
}

export interface SyncOptions {
  scraper?: typeof scrapeSpordleSchedule;
  lockTtlSeconds?: number;
}

export async function syncTournamentFromPcaha(
  scheduleId: string,
  force = false,
  options?: SyncOptions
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

  const config = getTournamentConfig(scheduleId);
  if (!config) {
    throw new Error(`Unsupported tournament schedule '${scheduleId}'.`);
  }

  const canonicalId = config.scheduleId;
  const adapter = getStorageAdapter();
  const existing = await loadTournamentSnapshot(canonicalId);

  const lockTtl = force
    ? FORCE_SYNC_MUTEX_SECONDS
    : options?.lockTtlSeconds ?? MANUAL_SYNC_COOLDOWN_SECONDS;

  const acquired = await adapter.acquireSyncLock(canonicalId, lockTtl);
  if (!acquired && existing) {
    return { snapshot: existing, skippedDueToCooldown: true };
  }

  const scraper = options?.scraper ?? scrapeSpordleSchedule;
  try {
    const scraped = await scraper(canonicalId, {
      previousSnapshot: existing,
    });
    const overrides = await adapter.getOverrides(canonicalId).catch(() => null);
    const merged = applyTournamentLogoMetadata(
      applyOverrides(
        {
          ...scraped,
          logoUrl: scraped.logoUrl ?? existing?.logoUrl,
          logoAlt: scraped.logoAlt ?? existing?.logoAlt,
          logoSurfaceHint: scraped.logoSurfaceHint ?? existing?.logoSurfaceHint,
        },
        overrides
      )
    );
    await adapter.setSnapshot(merged);
    return { snapshot: merged, skippedDueToCooldown: false };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (force && acquired) {
      await adapter.releaseSyncLock(canonicalId).catch(() => undefined);
    }
    if (existing) {
      const staleCopy: TournamentSnapshot = {
        ...existing,
        syncMeta: {
          ...existing.syncMeta,
          stale: true,
          lastError: msg,
        },
      };
      await adapter.setSnapshot(staleCopy).catch(() => undefined);
      return { snapshot: staleCopy, skippedDueToCooldown: false };
    }
    throw err;
  }
}

/**
 * Single-flight background refresh helper intended for Next.js `after()`.
 * Checks if `snapshot` is older than its pollingIntervalSeconds (default 300s) and
 * acquires a distributed Redis/local lock for that interval so only one serverless
 * instance invokes Spordle across concurrent spectator requests.
 */
export async function triggerBackgroundSyncIfStale(
  scheduleId: string,
  snapshot: TournamentSnapshot,
  options?: {
    scraper?: typeof scrapeSpordleSchedule;
    nowMs?: number;
  }
): Promise<boolean> {
  if (scheduleId === "candy-cane-preview") return false;
  const config = getTournamentConfig(scheduleId);
  if (!config) return false;
  if (!isSnapshotStale(snapshot, options?.nowMs)) return false;

  const canonicalId = config.scheduleId;
  const adapter = getStorageAdapter();
  const intervalSeconds =
    snapshot.pollingIntervalSeconds ||
    config.pollingIntervalSeconds ||
    DEFAULT_POLLING_INTERVAL_SECONDS;

  let acquired = false;
  try {
    acquired = await adapter.acquireSyncLock(canonicalId, intervalSeconds);
  } catch {
    return false;
  }
  if (!acquired) return false;

  const scraper = options?.scraper ?? scrapeSpordleSchedule;
  try {
    const scraped = await scraper(canonicalId, {
      previousSnapshot: snapshot,
    });
    const overrides = await adapter.getOverrides(canonicalId).catch(() => null);
    const merged = applyTournamentLogoMetadata(
      applyOverrides(
        {
          ...scraped,
          logoUrl: scraped.logoUrl ?? snapshot.logoUrl,
          logoAlt: scraped.logoAlt ?? snapshot.logoAlt,
          logoSurfaceHint: scraped.logoSurfaceHint ?? snapshot.logoSurfaceHint,
        },
        overrides
      )
    );
    await adapter.setSnapshot(merged);
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const staleCopy: TournamentSnapshot = {
      ...snapshot,
      syncMeta: {
        ...snapshot.syncMeta,
        stale: true,
        lastError: msg,
      },
    };
    await adapter.setSnapshot(staleCopy).catch(() => undefined);
    return false;
  }
}
