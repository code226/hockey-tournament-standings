import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { U18C_GOLD_CLASSIC_RULES } from "@/lib/rules/presets";
import { runScheduledTournamentSync } from "@/lib/schedules/sync-tournaments";
import {
  setStorageAdapterForTesting,
  UpstashRedisStorageAdapter,
  type RedisLike,
} from "@/lib/store/storage-adapter";
import type { TournamentSnapshot } from "@/lib/types";

class MockRedis implements RedisLike {
  private readonly store = new Map<string, unknown>();

  async get<T = unknown>(key: string): Promise<T | null> {
    return (this.store.get(key) as T) ?? null;
  }

  async set(
    key: string,
    value: unknown,
    opts?: { nx?: boolean; ex?: number }
  ): Promise<unknown> {
    if (opts?.nx && this.store.has(key)) return null;
    this.store.set(key, value);
    return "OK";
  }

  async del(...keys: string[]): Promise<number> {
    let n = 0;
    for (const k of keys) {
      if (this.store.delete(k)) n += 1;
    }
    return n;
  }
}

function makeSnapshot(scheduleId: string): TournamentSnapshot {
  return {
    scheduleId,
    title: `Tournament ${scheduleId}`,
    seasonLabel: "2026-27 Tournament",
    dateRangeLabel: "Nov 11 - 15",
    sourceUrl: `https://games.pcaha.ca/schedules/${scheduleId}`,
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
  };
}

describe("Private Vercel Schedules Tournament Sync", () => {
  beforeEach(() => {
    setStorageAdapterForTesting(new UpstashRedisStorageAdapter(new MockRedis()));
  });

  afterEach(() => {
    setStorageAdapterForTesting(null);
  });

  it("syncs only in-progress supported tournaments on first executionId and skips duplicate deliveries", async () => {
    const scraperMock = vi.fn(async (id: string) => makeSnapshot(id));
    // Dec 28, 2026 PST: Pirates Cup (204458, Dec 27-30) is in progress; others are completed
    const meta = {
      executionId: "exec-2026-12-28-1600",
      name: "sync-tournaments",
      scheduledAt: new Date("2026-12-28T16:00:00.000Z"),
    };

    const first = await runScheduledTournamentSync(meta, {
      scraper: scraperMock,
    });
    expect(first.skippedDuplicate).toBe(false);
    expect(first.hasLiveTournament).toBe(true);
    expect(first.synced).toEqual(["204458"]);
    expect(first.skippedInactive).toEqual(["202755", "201544", "203850"]);
    expect(first.failed).toEqual([]);
    expect(scraperMock).toHaveBeenCalledTimes(1);
    expect(scraperMock).toHaveBeenCalledWith("204458", expect.any(Object));

    // Duplicate delivery with the same executionId must be skipped idempotently
    const second = await runScheduledTournamentSync(meta, {
      scraper: scraperMock,
    });
    expect(second.skippedDuplicate).toBe(true);
    expect(second.synced).toEqual([]);
    expect(scraperMock).toHaveBeenCalledTimes(1);
  });

  it("stops scraping Spordle completely when no supported tournament is in progress", async () => {
    const scraperMock = vi.fn(async (id: string) => makeSnapshot(id));
    // Jan 5, 2027: all supported tournaments have ended
    const meta = {
      executionId: "exec-2027-01-05-1600",
      name: "sync-tournaments",
      scheduledAt: new Date("2027-01-05T16:00:00.000Z"),
    };

    const result = await runScheduledTournamentSync(meta, {
      scraper: scraperMock,
    });
    expect(result.skippedDuplicate).toBe(false);
    expect(result.hasLiveTournament).toBe(false);
    expect(result.synced).toEqual([]);
    expect(result.skippedInactive).toEqual(["202755", "201544", "204458", "203850"]);
    expect(result.failed).toEqual([]);
    expect(scraperMock).not.toHaveBeenCalled();
  });
});
