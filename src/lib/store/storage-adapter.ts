import fs from "fs";
import path from "path";
import type { TournamentSnapshot } from "@/lib/types";
import { getRedisClient } from "@/lib/store/redis-client";

export interface TournamentOverrides {
  coinTossOverrides?: Record<string, string[]>;
  updatedAt?: string;
}

/**
 * Minimal Redis operations subset needed by UpstashRedisStorageAdapter.
 * Structurally compatible with @upstash/redis's Redis instance and trivial to mock in tests.
 */
export interface RedisLike {
  get<T = unknown>(key: string): Promise<T | null>;
  set(
    key: string,
    value: unknown,
    opts?: { nx?: boolean; ex?: number }
  ): Promise<unknown>;
  del(...keys: string[]): Promise<number>;
}

export interface TournamentStorageAdapter {
  readonly kind: "upstash-redis" | "local-fs";
  getSnapshot(scheduleId: string): Promise<TournamentSnapshot | null>;
  setSnapshot(snapshot: TournamentSnapshot): Promise<void>;
  getOverrides(scheduleId: string): Promise<TournamentOverrides | null>;
  setOverrides(scheduleId: string, overrides: TournamentOverrides): Promise<void>;
  acquireSyncLock(scheduleId: string, ttlSeconds: number): Promise<boolean>;
  releaseSyncLock(scheduleId: string): Promise<void>;
  markScheduleExecution(executionId: string, ttlSeconds: number): Promise<boolean>;
}

export const REDIS_KEYS = {
  snapshot: (scheduleId: string) => `hts:snapshot:${sanitizeId(scheduleId)}`,
  overrides: (scheduleId: string) => `hts:overrides:${sanitizeId(scheduleId)}`,
  syncLock: (scheduleId: string) => `hts:sync:lock:${sanitizeId(scheduleId)}`,
  scheduleExec: (executionId: string) => `hts:schedule:exec:${executionId}`,
};

function sanitizeId(scheduleId: string): string {
  return scheduleId.replace(/[^a-zA-Z0-9_-]/g, "");
}

function parseMaybeJson<T>(raw: unknown): T | null {
  if (raw == null) return null;
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }
  if (typeof raw === "object") {
    return raw as T;
  }
  return null;
}

/* ---------- Upstash Redis Adapter ---------- */

export class UpstashRedisStorageAdapter implements TournamentStorageAdapter {
  readonly kind = "upstash-redis" as const;

  constructor(private readonly redis: RedisLike) {}

  async getSnapshot(scheduleId: string): Promise<TournamentSnapshot | null> {
    const raw = await this.redis.get(REDIS_KEYS.snapshot(scheduleId));
    return parseMaybeJson<TournamentSnapshot>(raw);
  }

  async setSnapshot(snapshot: TournamentSnapshot): Promise<void> {
    await this.redis.set(
      REDIS_KEYS.snapshot(snapshot.scheduleId),
      JSON.stringify(snapshot)
    );
  }

  async getOverrides(scheduleId: string): Promise<TournamentOverrides | null> {
    const raw = await this.redis.get(REDIS_KEYS.overrides(scheduleId));
    return parseMaybeJson<TournamentOverrides>(raw);
  }

  async setOverrides(
    scheduleId: string,
    overrides: TournamentOverrides
  ): Promise<void> {
    await this.redis.set(
      REDIS_KEYS.overrides(scheduleId),
      JSON.stringify({
        ...overrides,
        updatedAt: overrides.updatedAt ?? new Date().toISOString(),
      })
    );
  }

  async acquireSyncLock(scheduleId: string, ttlSeconds: number): Promise<boolean> {
    const ttl = Math.max(1, Math.ceil(ttlSeconds));
    const res = await this.redis.set(
      REDIS_KEYS.syncLock(scheduleId),
      `${Date.now()}`,
      { nx: true, ex: ttl }
    );
    return res === "OK" || res === true;
  }

  async releaseSyncLock(scheduleId: string): Promise<void> {
    await this.redis.del(REDIS_KEYS.syncLock(scheduleId));
  }

  async markScheduleExecution(
    executionId: string,
    ttlSeconds: number
  ): Promise<boolean> {
    const ttl = Math.max(1, Math.ceil(ttlSeconds));
    const res = await this.redis.set(
      REDIS_KEYS.scheduleExec(executionId),
      "1",
      { nx: true, ex: ttl }
    );
    return res === "OK" || res === true;
  }
}

/* ---------- Local Filesystem Adapter (Dev & Tests) ---------- */

const DEFAULT_DATA_DIR = path.join(process.cwd(), "data");
const DEFAULT_TMP_DIR = path.join("/tmp", "hockey-standings-data");

export class LocalFsStorageAdapter implements TournamentStorageAdapter {
  readonly kind = "local-fs" as const;

  private readonly memorySnapshots = new Map<string, TournamentSnapshot>();
  private readonly memoryOverrides = new Map<string, TournamentOverrides>();
  private readonly syncLocks = new Map<string, number>();
  private readonly scheduleExecs = new Map<string, number>();

  constructor(
    private readonly dataDir: string = DEFAULT_DATA_DIR,
    private readonly tmpDir: string = DEFAULT_TMP_DIR
  ) {}

  private snapshotPath(scheduleId: string, dir: string): string {
    return path.join(dir, `schedule-${sanitizeId(scheduleId)}.json`);
  }

  private overridesPath(scheduleId: string, dir: string): string {
    return path.join(dir, `overrides-${sanitizeId(scheduleId)}.json`);
  }

  async getSnapshot(scheduleId: string): Promise<TournamentSnapshot | null> {
    const cached = this.memorySnapshots.get(scheduleId);
    if (cached) return cached;

    for (const dir of [this.tmpDir, this.dataDir]) {
      const fp = this.snapshotPath(scheduleId, dir);
      if (fs.existsSync(fp)) {
        try {
          const parsed = JSON.parse(
            fs.readFileSync(fp, "utf-8")
          ) as TournamentSnapshot;
          this.memorySnapshots.set(scheduleId, parsed);
          return parsed;
        } catch {
          // try next directory
        }
      }
    }
    return null;
  }

  async setSnapshot(snapshot: TournamentSnapshot): Promise<void> {
    this.memorySnapshots.set(snapshot.scheduleId, snapshot);
    const serialized = JSON.stringify(snapshot, null, 2);
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      fs.writeFileSync(
        this.snapshotPath(snapshot.scheduleId, this.dataDir),
        serialized
      );
    } catch {
      try {
        fs.mkdirSync(this.tmpDir, { recursive: true });
        fs.writeFileSync(
          this.snapshotPath(snapshot.scheduleId, this.tmpDir),
          serialized
        );
      } catch {
        // keep in-memory cache
      }
    }
  }

  async getOverrides(scheduleId: string): Promise<TournamentOverrides | null> {
    const cached = this.memoryOverrides.get(scheduleId);
    if (cached) return cached;

    for (const dir of [this.tmpDir, this.dataDir]) {
      const fp = this.overridesPath(scheduleId, dir);
      if (fs.existsSync(fp)) {
        try {
          const parsed = JSON.parse(
            fs.readFileSync(fp, "utf-8")
          ) as TournamentOverrides;
          this.memoryOverrides.set(scheduleId, parsed);
          return parsed;
        } catch {
          // try next directory
        }
      }
    }
    return null;
  }

  async setOverrides(
    scheduleId: string,
    overrides: TournamentOverrides
  ): Promise<void> {
    const payload: TournamentOverrides = {
      ...overrides,
      updatedAt: overrides.updatedAt ?? new Date().toISOString(),
    };
    this.memoryOverrides.set(scheduleId, payload);
    const serialized = JSON.stringify(payload, null, 2);
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      fs.writeFileSync(
        this.overridesPath(scheduleId, this.dataDir),
        serialized
      );
    } catch {
      try {
        fs.mkdirSync(this.tmpDir, { recursive: true });
        fs.writeFileSync(
          this.overridesPath(scheduleId, this.tmpDir),
          serialized
        );
      } catch {
        // keep in-memory cache
      }
    }
  }

  async acquireSyncLock(scheduleId: string, ttlSeconds: number): Promise<boolean> {
    const now = Date.now();
    const expiresAt = this.syncLocks.get(scheduleId) ?? 0;
    if (expiresAt > now) {
      return false;
    }
    this.syncLocks.set(scheduleId, now + Math.max(1, ttlSeconds) * 1000);
    return true;
  }

  async releaseSyncLock(scheduleId: string): Promise<void> {
    this.syncLocks.delete(scheduleId);
  }

  async markScheduleExecution(
    executionId: string,
    ttlSeconds: number
  ): Promise<boolean> {
    const now = Date.now();
    const expiresAt = this.scheduleExecs.get(executionId) ?? 0;
    if (expiresAt > now) {
      return false;
    }
    this.scheduleExecs.set(executionId, now + Math.max(1, ttlSeconds) * 1000);
    return true;
  }
}

/* ---------- Bundled Cold-Start Seed Reader ---------- */

export function readBundledSnapshotSeed(
  scheduleId: string,
  dataDir: string = DEFAULT_DATA_DIR
): TournamentSnapshot | null {
  const fp = path.join(dataDir, `schedule-${sanitizeId(scheduleId)}.json`);
  if (!fs.existsSync(fp)) return null;
  try {
    return JSON.parse(fs.readFileSync(fp, "utf-8")) as TournamentSnapshot;
  } catch {
    return null;
  }
}

/* ---------- Active Adapter Resolution ---------- */

let defaultLocalAdapter: LocalFsStorageAdapter | null = null;
let overrideAdapterForTests: TournamentStorageAdapter | null = null;

export function setStorageAdapterForTesting(
  adapter: TournamentStorageAdapter | null
): void {
  overrideAdapterForTests = adapter;
}

export function getStorageAdapter(): TournamentStorageAdapter {
  if (overrideAdapterForTests) {
    return overrideAdapterForTests;
  }
  const redis = getRedisClient();
  if (redis) {
    return new UpstashRedisStorageAdapter(redis);
  }
  if (!defaultLocalAdapter) {
    defaultLocalAdapter = new LocalFsStorageAdapter();
  }
  return defaultLocalAdapter;
}
