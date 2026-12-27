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
import { inferCrossPoolPlayoffGames } from "@/lib/engine/standings";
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

export async function listAvailableTournamentsWithOnboardingTeams(): Promise<{
  tournaments: TournamentSummary[];
  onboardingTeamsBySchedule: Record<string, OnboardingTeamOption[]>;
}> {
  const configured = getSupportedTournaments();
  const snapshots = await Promise.all(
    configured.map((config) => loadTournamentSnapshot(config.scheduleId))
  );

  const onboardingTeamsBySchedule: Record<string, OnboardingTeamOption[]> = {};
  const tournaments: TournamentSummary[] = configured.map((config, idx) => {
    const snap = snapshots[idx];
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
    };
  });

  return { tournaments, onboardingTeamsBySchedule };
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
