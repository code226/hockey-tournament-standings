import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { U18C_GOLD_CLASSIC_RULES } from "@/lib/rules/presets";
import {
  getRedisClient,
  isUpstashRedisConfigured,
  resetRedisClientForTesting,
} from "@/lib/store/redis-client";
import {
  REDIS_KEYS,
  setStorageAdapterForTesting,
  UpstashRedisStorageAdapter,
  type RedisLike,
} from "@/lib/store/storage-adapter";
import {
  isSnapshotStale,
  loadTournamentSnapshot,
  saveTournamentOverrides,
  saveTournamentSnapshot,
  syncTournamentFromPcaha,
  triggerBackgroundSyncIfStale,
} from "@/lib/store/tournament-store";
import type { TournamentSnapshot } from "@/lib/types";

class InMemoryMockRedis implements RedisLike {
  readonly store = new Map<string, { value: unknown; expiresAt?: number }>();
  failReads = false;

  private isExpired(key: string): boolean {
    const entry = this.store.get(key);
    if (!entry) return true;
    if (entry.expiresAt !== undefined && Date.now() >= entry.expiresAt) {
      this.store.delete(key);
      return true;
    }
    return false;
  }

  async get<T = unknown>(key: string): Promise<T | null> {
    if (this.failReads) {
      throw new Error("Simulated Redis network timeout");
    }
    if (this.isExpired(key)) return null;
    return (this.store.get(key)?.value as T) ?? null;
  }

  async set(
    key: string,
    value: unknown,
    opts?: { nx?: boolean; ex?: number }
  ): Promise<unknown> {
    if (opts?.nx && !this.isExpired(key)) {
      return null;
    }
    const expiresAt =
      opts?.ex !== undefined ? Date.now() + opts.ex * 1000 : undefined;
    this.store.set(key, { value, expiresAt });
    return "OK";
  }

  async del(...keys: string[]): Promise<number> {
    let count = 0;
    for (const k of keys) {
      if (this.store.delete(k)) count += 1;
    }
    return count;
  }
}

function makeSnapshot(overrides?: Partial<TournamentSnapshot>): TournamentSnapshot {
  return {
    scheduleId: "202755",
    title: "CMHA GOLD CLASSIC",
    seasonLabel: "2026-27 Tournament",
    dateRangeLabel: "Nov 11 - 15",
    sourceUrl: "https://games.pcaha.ca/schedules/202755",
    scrapedAt: "2026-12-22T12:00:00.000Z",
    pollingIntervalSeconds: 300,
    teams: [],
    games: [],
    groups: [],
    ruleSet: U18C_GOLD_CLASSIC_RULES,
    syncMeta: {
      source: "spordle-api",
      dataTier: "tier2-full",
      stale: false,
      lastError: null,
      daysScraped: 5,
    },
    ...overrides,
  };
}

describe("Async Tournament Store & Upstash Redis Adapter", () => {
  let mockRedis: InMemoryMockRedis;

  beforeEach(() => {
    mockRedis = new InMemoryMockRedis();
    setStorageAdapterForTesting(new UpstashRedisStorageAdapter(mockRedis));
  });

  afterEach(() => {
    setStorageAdapterForTesting(null);
  });

  it("reads and writes snapshots via Upstash Redis using hts:snapshot:<id>", async () => {
    const snap = makeSnapshot({ title: "Redis Gold Classic" });
    await saveTournamentSnapshot(snap);

    expect(mockRedis.store.has(REDIS_KEYS.snapshot("202755"))).toBe(true);
    const loaded = await loadTournamentSnapshot("202755");
    expect(loaded?.title).toBe("Redis Gold Classic");
    expect(loaded?.pollingIntervalSeconds).toBe(300);
  });

  it("falls back to bundled data/schedule-202755.json on cold-start Redis miss", async () => {
    expect(mockRedis.store.size).toBe(0);
    const loaded = await loadTournamentSnapshot("202755");
    expect(loaded).not.toBeNull();
    expect(loaded?.scheduleId).toBe("202755");
    expect(loaded?.games.length).toBeGreaterThan(0);
  });

  it("backfills missing boxscore player stats on pre-existing Redis snapshots from bundled seed", async () => {
    // Load the bundled seed, strip player stats to simulate a pre-PR Redis snapshot, and save to Redis
    const seed = await loadTournamentSnapshot("202755");
    expect(seed).not.toBeNull();
    const prePrRedisSnap: TournamentSnapshot = {
      ...seed!,
      title: "Redis Cached Gold Classic",
      games: seed!.games.map((g) => ({
        ...g,
        homePlayerStats: undefined,
        awayPlayerStats: undefined,
        periodScores: undefined,
        scoring: undefined,
      })),
    };
    await saveTournamentSnapshot(prePrRedisSnap);

    const loaded = await loadTournamentSnapshot("202755");
    expect(loaded?.title).toBe("Redis Cached Gold Classic");
    const gamesWithPlayerStats = loaded!.games.filter(
      (g) => (g.homePlayerStats?.length ?? 0) > 0 || (g.awayPlayerStats?.length ?? 0) > 0
    );
    expect(gamesWithPlayerStats.length).toBe(seed!.games.length);
  });

  it("degrades gracefully to bundled seed with stale=true on transient Redis read failure", async () => {
    mockRedis.failReads = true;
    const loaded = await loadTournamentSnapshot("202755");
    expect(loaded).not.toBeNull();
    expect(loaded?.syncMeta.stale).toBe(true);
    expect(loaded?.syncMeta.lastError).toMatch(/Simulated Redis network timeout/);
  });

  it("preserves Tournament Director coinTossOverrides across subsequent Spordle syncs", async () => {
    await saveTournamentOverrides("202755", {
      coinTossOverrides: { "gold-group": ["177926", "177830"] },
    });

    const scraperMock = vi.fn(async () =>
      makeSnapshot({ scrapedAt: "2026-12-22T12:10:00.000Z" })
    );

    const { snapshot } = await syncTournamentFromPcaha("202755", true, {
      scraper: scraperMock,
    });

    expect(snapshot.coinTossOverrides).toEqual({
      "gold-group": ["177926", "177830"],
    });

    const reloaded = await loadTournamentSnapshot("202755");
    expect(reloaded?.coinTossOverrides).toEqual({
      "gold-group": ["177926", "177830"],
    });
  });

  it("enforces single-flight locking across concurrent background refreshes when live and stale (>300s)", async () => {
    const staleSnap = makeSnapshot({
      scrapedAt: "2026-11-12T18:00:00.000Z",
      pollingIntervalSeconds: 300,
    });
    await saveTournamentSnapshot(staleSnap);

    // 4 minutes later during tournament: still fresh (<= 300s)
    const freshNow = Date.parse("2026-11-12T18:04:00.000Z");
    expect(isSnapshotStale(staleSnap, freshNow)).toBe(false);

    // 6 minutes later during tournament: stale (> 300s)
    const staleNow = Date.parse("2026-11-12T18:06:00.000Z");
    expect(isSnapshotStale(staleSnap, staleNow)).toBe(true);

    const scraperMock = vi.fn(async () =>
      makeSnapshot({ scrapedAt: "2026-11-12T18:06:01.000Z" })
    );

    // 3 concurrent spectator requests hit the stale live snapshot simultaneously
    const results = await Promise.all([
      triggerBackgroundSyncIfStale("202755", staleSnap, {
        scraper: scraperMock,
        nowMs: staleNow,
      }),
      triggerBackgroundSyncIfStale("202755", staleSnap, {
        scraper: scraperMock,
        nowMs: staleNow,
      }),
      triggerBackgroundSyncIfStale("202755", staleSnap, {
        scraper: scraperMock,
        nowMs: staleNow,
      }),
    ]);

    expect(results.filter(Boolean).length).toBe(1);
    expect(scraperMock).toHaveBeenCalledTimes(1);

    const updated = await loadTournamentSnapshot("202755");
    expect(updated?.scrapedAt).toBe("2026-11-12T18:06:01.000Z");
  });

  it("does not trigger background Spordle scraping when a tournament is no longer in progress", async () => {
    const staleCompletedSnap = makeSnapshot({
      scrapedAt: "2026-11-16T00:00:00.000Z",
      pollingIntervalSeconds: 300,
    });
    await saveTournamentSnapshot(staleCompletedSnap);

    const scraperMock = vi.fn(async () =>
      makeSnapshot({ scrapedAt: "2026-12-22T12:06:01.000Z" })
    );

    const didSync = await triggerBackgroundSyncIfStale("202755", staleCompletedSnap, {
      scraper: scraperMock,
      nowMs: Date.parse("2026-12-22T12:06:00.000Z"),
    });

    expect(didSync).toBe(false);
    expect(scraperMock).not.toHaveBeenCalled();
  });

  it("preserves last known snapshot marked stale when upstream Spordle sync fails", async () => {
    const goodSnap = makeSnapshot({ title: "Last Known Good" });
    await saveTournamentSnapshot(goodSnap);

    const failingScraper = vi.fn(async () => {
      throw new Error("Spordle HTTP 503");
    });

    const { snapshot, skippedDueToCooldown } = await syncTournamentFromPcaha(
      "202755",
      false,
      { scraper: failingScraper }
    );

    expect(skippedDueToCooldown).toBe(false);
    expect(snapshot.title).toBe("Last Known Good");
    expect(snapshot.syncMeta.stale).toBe(true);
    expect(snapshot.syncMeta.lastError).toMatch(/Spordle HTTP 503/);
  });

  it("supports both UPSTASH_REDIS_REST_* and Vercel Marketplace KV_REST_API_* env vars lazily", () => {
    const saved = {
      UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
      UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,
      KV_REST_API_URL: process.env.KV_REST_API_URL,
      KV_REST_API_TOKEN: process.env.KV_REST_API_TOKEN,
    };

    try {
      delete process.env.UPSTASH_REDIS_REST_URL;
      delete process.env.UPSTASH_REDIS_REST_TOKEN;
      delete process.env.KV_REST_API_URL;
      delete process.env.KV_REST_API_TOKEN;
      resetRedisClientForTesting();

      expect(isUpstashRedisConfigured()).toBe(false);
      expect(getRedisClient()).toBeNull();

      process.env.KV_REST_API_URL = "https://example.upstash.io";
      process.env.KV_REST_API_TOKEN = "test-kv-token";
      expect(isUpstashRedisConfigured()).toBe(true);
      expect(getRedisClient()).not.toBeNull();
    } finally {
      resetRedisClientForTesting();
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
});
