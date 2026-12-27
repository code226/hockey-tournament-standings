import type {
  SupportedTournamentConfig,
  TournamentLifecycleStatus,
  TournamentLogoSurfaceHint,
  TournamentPollingPolicy,
  TournamentSnapshot,
} from "@/lib/types";
import {
  applyTournamentLogoMetadata,
  resolveTournamentLogo,
} from "@/lib/branding/logos";
import {
  DEFAULT_POLLING_INTERVAL_SECONDS,
  LIVE_SCRAPE_INTERVAL_SECONDS,
  getSupportedTournaments,
  getTournamentConfig,
} from "@/lib/config/tournaments";
import { inferCrossPoolPlayoffGames } from "@/lib/engine/standings";
import {
  evaluateTournamentActivity,
  resolveTournamentPollingPolicy,
} from "@/lib/schedules/tournament-activity";
import { scrapeSpordleSchedule } from "@/lib/scraper/spordle-api-scraper";
import type { OnboardingTeamOption } from "@/lib/preferences/user-preferences";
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
  isLive?: boolean;
  lifecycleStatus?: TournamentLifecycleStatus;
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
    return applyTournamentLogoMetadata(
      inferCrossPoolPlayoffGames(applyOverrides(base, overrides))
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const seed = readBundledSnapshotSeed(scheduleId);
    if (!seed) return null;
    return applyTournamentLogoMetadata(
      inferCrossPoolPlayoffGames({
        ...seed,
        syncMeta: {
          ...seed.syncMeta,
          stale: true,
          lastError: `Storage read failed: ${msg}`,
        },
      })
    );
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

export function extractOnboardingTeamsFromSnapshot(
  snapshot: TournamentSnapshot
): OnboardingTeamOption[] {
  const byId = new Map(snapshot.teams.map((t) => [t.teamId, t]));
  const options: OnboardingTeamOption[] = [];
  const seen = new Set<string>();

  for (const group of snapshot.groups) {
    const groupTeams = group.teamIds
      .map((id) => byId.get(id))
      .filter((t): t is NonNullable<typeof t> => Boolean(t))
      .sort((a, b) => a.teamName.localeCompare(b.teamName));

    for (const team of groupTeams) {
      if (seen.has(team.teamId)) continue;
      seen.add(team.teamId);
      options.push({
        teamId: team.teamId,
        teamName: team.teamName,
        groupId: group.id,
        groupName: group.name,
      });
    }
  }

  // Fallback if any teams are outside groups
  const remaining = snapshot.teams
    .filter((t) => !seen.has(t.teamId))
    .sort((a, b) => a.teamName.localeCompare(b.teamName));
  for (const team of remaining) {
    options.push({
      teamId: team.teamId,
      teamName: team.teamName,
      groupId: snapshot.groups[0]?.id ?? "all",
      groupName: snapshot.groups[0]?.name ?? "All Teams",
    });
  }

  return options;
}

export interface LiveTournamentEntry {
  config: SupportedTournamentConfig;
  snapshot: TournamentSnapshot | null;
}

export async function getSupportedTournamentsPollingContext(
  currentScheduleId: string,
  options?: {
    nowMs?: number;
    preloadedSnapshots?: Map<string, TournamentSnapshot | null>;
  }
): Promise<{
  policy: TournamentPollingPolicy;
  liveEntries: LiveTournamentEntry[];
}> {
  const nowMs = options?.nowMs ?? Date.now();
  const configured = getSupportedTournaments();
  const snapshots = await Promise.all(
    configured.map((config) => {
      if (options?.preloadedSnapshots?.has(config.scheduleId)) {
        return Promise.resolve(
          options.preloadedSnapshots.get(config.scheduleId) ?? null
        );
      }
      return loadTournamentSnapshot(config.scheduleId);
    })
  );

  const entries: LiveTournamentEntry[] = configured.map((config, idx) => ({
    config,
    snapshot: snapshots[idx],
  }));

  const { policy, activitiesByScheduleId } = resolveTournamentPollingPolicy({
    currentScheduleId,
    entries,
    nowMs,
  });

  const liveEntries = entries.filter(
    (entry) => activitiesByScheduleId.get(entry.config.scheduleId)?.inProgress
  );

  return { policy, liveEntries };
}

export async function listAvailableTournamentsWithOnboardingTeams(
  options?: {
    currentScheduleId?: string;
    nowMs?: number;
  }
): Promise<{
  tournaments: TournamentSummary[];
  onboardingTeamsBySchedule: Record<string, OnboardingTeamOption[]>;
  polling: TournamentPollingPolicy;
  snapshotsBySchedule: Map<string, TournamentSnapshot | null>;
}> {
  const nowMs = options?.nowMs ?? Date.now();
  const configured = getSupportedTournaments();
  const snapshots = await Promise.all(
    configured.map((config) => loadTournamentSnapshot(config.scheduleId))
  );

  const snapshotsBySchedule = new Map<string, TournamentSnapshot | null>();
  const entries = configured.map((config, idx) => {
    snapshotsBySchedule.set(config.scheduleId, snapshots[idx]);
    return { config, snapshot: snapshots[idx] };
  });

  const currentId = options?.currentScheduleId ?? configured[0]?.scheduleId ?? "";
  const { policy, activitiesByScheduleId } = resolveTournamentPollingPolicy({
    currentScheduleId: currentId,
    entries,
    nowMs,
  });

  const onboardingTeamsBySchedule: Record<string, OnboardingTeamOption[]> = {};
  const tournaments: TournamentSummary[] = configured.map((config, idx) => {
    const snap = snapshots[idx];
    const activity = activitiesByScheduleId.get(config.scheduleId);
    if (snap) {
      onboardingTeamsBySchedule[snap.scheduleId] =
        extractOnboardingTeamsFromSnapshot(snap);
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
        isLive: activity?.inProgress ?? false,
        lifecycleStatus: activity?.status ?? "unknown",
      };
    }
    onboardingTeamsBySchedule[config.scheduleId] = [];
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
      isLive: activity?.inProgress ?? false,
      lifecycleStatus: activity?.status ?? "unknown",
    };
  });

  return {
    tournaments,
    onboardingTeamsBySchedule,
    polling: policy,
    snapshotsBySchedule,
  };
}

export async function listAvailableTournaments(): Promise<TournamentSummary[]> {
  const { tournaments } = await listAvailableTournamentsWithOnboardingTeams();
  return tournaments;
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
      inferCrossPoolPlayoffGames(
        applyOverrides(
          {
            ...scraped,
            logoUrl: scraped.logoUrl ?? existing?.logoUrl,
            logoAlt: scraped.logoAlt ?? existing?.logoAlt,
            logoSurfaceHint: scraped.logoSurfaceHint ?? existing?.logoSurfaceHint,
          },
          overrides
        )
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
 * Only scrapes Spordle when the tournament is actively in progress AND `snapshot`
 * is older than its 5-minute (300s) scrape interval. Acquires a distributed
 * Redis/local lock for that interval so only one serverless instance invokes
 * Spordle across concurrent spectator requests.
 */
export async function triggerBackgroundSyncIfStale(
  scheduleId: string,
  snapshot: TournamentSnapshot,
  options?: {
    scraper?: typeof scrapeSpordleSchedule;
    nowMs?: number;
  }
): Promise<boolean> {
  const config = getTournamentConfig(scheduleId);
  if (!config) return false;
  const nowMs = options?.nowMs ?? Date.now();
  const activity = evaluateTournamentActivity(
    {
      scheduleId: config.scheduleId,
      config,
      snapshot,
    },
    nowMs
  );
  if (!activity.inProgress) return false;
  if (!isSnapshotStale(snapshot, nowMs)) return false;

  const canonicalId = config.scheduleId;
  const adapter = getStorageAdapter();
  const intervalSeconds =
    snapshot.pollingIntervalSeconds ||
    config.pollingIntervalSeconds ||
    LIVE_SCRAPE_INTERVAL_SECONDS;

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
      inferCrossPoolPlayoffGames(
        applyOverrides(
          {
            ...scraped,
            logoUrl: scraped.logoUrl ?? snapshot.logoUrl,
            logoAlt: scraped.logoAlt ?? snapshot.logoAlt,
            logoSurfaceHint: scraped.logoSurfaceHint ?? snapshot.logoSurfaceHint,
          },
          overrides
        )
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

/**
 * Refreshes every currently in-progress supported tournament whose snapshot is
 * missing or older than the 5-minute (300s) scrape interval. Does nothing when
 * no tournament is in progress.
 */
export async function triggerBackgroundSyncForLiveTournaments(
  liveEntries: LiveTournamentEntry[],
  options?: {
    scraper?: typeof scrapeSpordleSchedule;
    nowMs?: number;
  }
): Promise<string[]> {
  if (liveEntries.length === 0) return [];
  const nowMs = options?.nowMs ?? Date.now();
  const synced: string[] = [];

  for (const entry of liveEntries) {
    if (!entry.snapshot) {
      try {
        const res = await syncTournamentFromPcaha(entry.config.scheduleId, false, {
          scraper: options?.scraper,
          lockTtlSeconds: LIVE_SCRAPE_INTERVAL_SECONDS,
        });
        if (!res.skippedDueToCooldown) {
          synced.push(entry.config.scheduleId);
        }
      } catch {
        // Non-blocking background sync; keep serving cached data
      }
      continue;
    }

    const didSync = await triggerBackgroundSyncIfStale(
      entry.config.scheduleId,
      entry.snapshot,
      {
        scraper: options?.scraper,
        nowMs,
      }
    );
    if (didSync) {
      synced.push(entry.config.scheduleId);
    }
  }

  return synced;
}
