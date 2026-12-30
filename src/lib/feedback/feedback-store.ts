import crypto from "crypto";
import fs from "fs";
import path from "path";
import { getRedisClient } from "@/lib/store/redis-client";
import {
  FEEDBACK_EDIT_WINDOW_MS,
  stripPrivateFeedbackFields,
  type CreateFeedbackInput,
  type PublicFeedbackEntry,
  type StoredFeedbackEntry,
  type UpdateFeedbackInput,
} from "@/lib/feedback/feedback-types";

export const FEEDBACK_MAX_INDEX_ENTRIES = 1000;
export const FEEDBACK_RATE_LIMIT_MAX = 15;
export const FEEDBACK_RATE_LIMIT_WINDOW_SECONDS = 3600;
const CLIENT_SUBMISSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export const FEEDBACK_REDIS_KEYS = {
  entry: (id: string) => `hts:feedback:entry:${sanitizeKeyPart(id)}`,
  index: "hts:feedback:index",
  clientSubmission: (clientId: string) =>
    `hts:feedback:client:${sanitizeKeyPart(clientId)}`,
  rateLimit: (ipHash: string) =>
    `hts:feedback:ratelimit:${sanitizeKeyPart(ipHash)}`,
} as const;

function sanitizeKeyPart(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, "");
}

export function hashFeedbackSecret(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function safeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function generateFeedbackId(): string {
  return `fb_${crypto.randomUUID().replace(/-/g, "")}`;
}

export function generateEditToken(): string {
  return crypto.randomBytes(24).toString("hex");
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

/**
 * Minimal Redis subset required by UpstashRedisFeedbackAdapter.
 * Structurally compatible with @upstash/redis and straightforward to mock in tests.
 */
export interface FeedbackRedisLike {
  get<T = unknown>(key: string): Promise<T | null>;
  set(
    key: string,
    value: unknown,
    opts?: { nx?: boolean; ex?: number }
  ): Promise<unknown>;
  lpush(key: string, ...elements: unknown[]): Promise<number>;
  lrange<T = string>(key: string, start: number, stop: number): Promise<T[]>;
  ltrim(key: string, start: number, stop: number): Promise<unknown>;
  mget<T = unknown[]>(...keys: string[]): Promise<T>;
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<number>;
}

export interface CreateFeedbackResult {
  id: string;
  editToken: string | null;
  entry: PublicFeedbackEntry;
  deduplicated: boolean;
}

export type UpdateFeedbackResult =
  | { ok: true; entry: PublicFeedbackEntry }
  | { ok: false; reason: "not_found" | "forbidden" | "expired" };

export interface RateLimitCheckResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export interface FeedbackStorageAdapter {
  readonly kind: "upstash-redis" | "local-fs";
  checkRateLimit(
    ipHash: string,
    nowMs?: number
  ): Promise<RateLimitCheckResult>;
  createEntry(
    input: CreateFeedbackInput,
    nowIso?: string
  ): Promise<CreateFeedbackResult>;
  updateEntry(
    input: UpdateFeedbackInput,
    nowIso?: string
  ): Promise<UpdateFeedbackResult>;
  listEntries(options?: {
    limit?: number;
    scheduleId?: string | null;
  }): Promise<PublicFeedbackEntry[]>;
}

/* ---------- Upstash Redis Feedback Adapter ---------- */

export class UpstashRedisFeedbackAdapter implements FeedbackStorageAdapter {
  readonly kind = "upstash-redis" as const;

  constructor(private readonly redis: FeedbackRedisLike) {}

  async checkRateLimit(ipHash: string): Promise<RateLimitCheckResult> {
    const key = FEEDBACK_REDIS_KEYS.rateLimit(ipHash);
    const count = await this.redis.incr(key);
    if (count === 1) {
      await this.redis.expire(key, FEEDBACK_RATE_LIMIT_WINDOW_SECONDS);
    }
    if (count > FEEDBACK_RATE_LIMIT_MAX) {
      return {
        allowed: false,
        retryAfterSeconds: FEEDBACK_RATE_LIMIT_WINDOW_SECONDS,
      };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  async createEntry(
    input: CreateFeedbackInput,
    nowIso: string = new Date().toISOString()
  ): Promise<CreateFeedbackResult> {
    // Idempotent retry by clientSubmissionId
    if (input.clientSubmissionId) {
      const existingIdRaw = await this.redis.get<string>(
        FEEDBACK_REDIS_KEYS.clientSubmission(input.clientSubmissionId)
      );
      if (typeof existingIdRaw === "string" && existingIdRaw.length > 0) {
        const existingRaw = await this.redis.get(
          FEEDBACK_REDIS_KEYS.entry(existingIdRaw)
        );
        const existing = parseMaybeJson<StoredFeedbackEntry>(existingRaw);
        if (existing) {
          const merged: StoredFeedbackEntry = {
            ...existing,
            rating: input.rating,
            topics:
              input.topics.length > 0 ? input.topics : existing.topics,
            comment:
              input.comment !== null ? input.comment : existing.comment,
            updatedAt: nowIso,
          };
          await this.redis.set(
            FEEDBACK_REDIS_KEYS.entry(existing.id),
            JSON.stringify(merged)
          );
          return {
            id: merged.id,
            editToken: null,
            entry: stripPrivateFeedbackFields(merged),
            deduplicated: true,
          };
        }
      }
    }

    const id = generateFeedbackId();
    const editToken = generateEditToken();
    const stored: StoredFeedbackEntry = {
      id,
      rating: input.rating,
      topics: [...input.topics],
      comment: input.comment ?? null,
      scheduleId: input.scheduleId ?? null,
      tournamentTitle: input.tournamentTitle ?? null,
      platform: input.platform,
      surface: input.surface,
      createdAt: nowIso,
      updatedAt: nowIso,
      editTokenHash: hashFeedbackSecret(editToken),
      clientSubmissionId: input.clientSubmissionId ?? null,
    };

    await this.redis.set(FEEDBACK_REDIS_KEYS.entry(id), JSON.stringify(stored));
    await this.redis.lpush(FEEDBACK_REDIS_KEYS.index, id);
    await this.redis.ltrim(
      FEEDBACK_REDIS_KEYS.index,
      0,
      FEEDBACK_MAX_INDEX_ENTRIES - 1
    );

    if (input.clientSubmissionId) {
      await this.redis.set(
        FEEDBACK_REDIS_KEYS.clientSubmission(input.clientSubmissionId),
        id,
        { ex: CLIENT_SUBMISSION_TTL_SECONDS }
      );
    }

    return {
      id,
      editToken,
      entry: stripPrivateFeedbackFields(stored),
      deduplicated: false,
    };
  }

  async updateEntry(
    input: UpdateFeedbackInput,
    nowIso: string = new Date().toISOString()
  ): Promise<UpdateFeedbackResult> {
    const raw = await this.redis.get(FEEDBACK_REDIS_KEYS.entry(input.id));
    const existing = parseMaybeJson<StoredFeedbackEntry>(raw);
    if (!existing) {
      return { ok: false, reason: "not_found" };
    }

    const providedHash = hashFeedbackSecret(input.editToken);
    if (!safeEqualHex(existing.editTokenHash, providedHash)) {
      return { ok: false, reason: "forbidden" };
    }

    const createdMs = Date.parse(existing.createdAt);
    const nowMs = Date.parse(nowIso);
    if (
      !Number.isNaN(createdMs) &&
      !Number.isNaN(nowMs) &&
      nowMs - createdMs > FEEDBACK_EDIT_WINDOW_MS
    ) {
      return { ok: false, reason: "expired" };
    }

    const updated: StoredFeedbackEntry = {
      ...existing,
      rating: input.rating ?? existing.rating,
      topics: input.topics !== undefined ? [...input.topics] : existing.topics,
      comment: input.comment !== undefined ? input.comment : existing.comment,
      updatedAt: nowIso,
    };

    await this.redis.set(
      FEEDBACK_REDIS_KEYS.entry(existing.id),
      JSON.stringify(updated)
    );

    return { ok: true, entry: stripPrivateFeedbackFields(updated) };
  }

  async listEntries(options?: {
    limit?: number;
    scheduleId?: string | null;
  }): Promise<PublicFeedbackEntry[]> {
    const limit = Math.max(
      1,
      Math.min(FEEDBACK_MAX_INDEX_ENTRIES, options?.limit ?? FEEDBACK_MAX_INDEX_ENTRIES)
    );
    const scheduleFilter = options?.scheduleId?.trim() || null;

    // Fetch full bounded index when filtering by scheduleId so we can return up to `limit` matches
    const fetchStop = scheduleFilter
      ? FEEDBACK_MAX_INDEX_ENTRIES - 1
      : limit - 1;
    const ids = await this.redis.lrange<string>(
      FEEDBACK_REDIS_KEYS.index,
      0,
      fetchStop
    );
    if (!ids || ids.length === 0) return [];

    const keys = ids.map((id) => FEEDBACK_REDIS_KEYS.entry(id));
    const rawItems = await this.redis.mget<unknown[]>(...keys);
    const entries: PublicFeedbackEntry[] = [];

    for (const raw of rawItems) {
      const parsed = parseMaybeJson<StoredFeedbackEntry>(raw);
      if (!parsed) continue;
      if (scheduleFilter && parsed.scheduleId !== scheduleFilter) continue;
      entries.push(stripPrivateFeedbackFields(parsed));
      if (entries.length >= limit) break;
    }

    return entries;
  }
}

/* ---------- Local Filesystem Feedback Adapter (Dev & Tests) ---------- */

const DEFAULT_DATA_DIR = path.join(process.cwd(), "data");
const DEFAULT_TMP_DIR = path.join("/tmp", "hockey-standings-data");

export class LocalFsFeedbackAdapter implements FeedbackStorageAdapter {
  readonly kind = "local-fs" as const;

  private loaded = false;
  private entries: StoredFeedbackEntry[] = [];
  private readonly rateLimits = new Map<
    string,
    { count: number; resetAtMs: number }
  >();

  constructor(
    private readonly dataDir: string = DEFAULT_DATA_DIR,
    private readonly tmpDir: string = DEFAULT_TMP_DIR
  ) {}

  private filePath(dir: string): string {
    return path.join(dir, "feedback.json");
  }

  private ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    for (const dir of [this.tmpDir, this.dataDir]) {
      const fp = this.filePath(dir);
      if (fs.existsSync(fp)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(fp, "utf-8")) as unknown;
          if (Array.isArray(parsed)) {
            this.entries = parsed as StoredFeedbackEntry[];
            return;
          }
        } catch {
          // try next directory
        }
      }
    }
  }

  private persist(): void {
    const serialized = JSON.stringify(this.entries, null, 2);
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      fs.writeFileSync(this.filePath(this.dataDir), serialized);
    } catch {
      try {
        fs.mkdirSync(this.tmpDir, { recursive: true });
        fs.writeFileSync(this.filePath(this.tmpDir), serialized);
      } catch {
        // keep in-memory cache
      }
    }
  }

  async checkRateLimit(
    ipHash: string,
    nowMs: number = Date.now()
  ): Promise<RateLimitCheckResult> {
    const windowMs = FEEDBACK_RATE_LIMIT_WINDOW_SECONDS * 1000;
    const current = this.rateLimits.get(ipHash);
    if (!current || nowMs >= current.resetAtMs) {
      this.rateLimits.set(ipHash, { count: 1, resetAtMs: nowMs + windowMs });
      return { allowed: true, retryAfterSeconds: 0 };
    }

    current.count += 1;
    if (current.count > FEEDBACK_RATE_LIMIT_MAX) {
      const remaining = Math.max(
        1,
        Math.ceil((current.resetAtMs - nowMs) / 1000)
      );
      return { allowed: false, retryAfterSeconds: remaining };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  async createEntry(
    input: CreateFeedbackInput,
    nowIso: string = new Date().toISOString()
  ): Promise<CreateFeedbackResult> {
    this.ensureLoaded();

    if (input.clientSubmissionId) {
      const existingIdx = this.entries.findIndex(
        (e) => e.clientSubmissionId === input.clientSubmissionId
      );
      if (existingIdx >= 0) {
        const existing = this.entries[existingIdx];
        const merged: StoredFeedbackEntry = {
          ...existing,
          rating: input.rating,
          topics: input.topics.length > 0 ? input.topics : existing.topics,
          comment: input.comment !== null ? input.comment : existing.comment,
          updatedAt: nowIso,
        };
        this.entries[existingIdx] = merged;
        this.persist();
        return {
          id: merged.id,
          editToken: null,
          entry: stripPrivateFeedbackFields(merged),
          deduplicated: true,
        };
      }
    }

    const id = generateFeedbackId();
    const editToken = generateEditToken();
    const stored: StoredFeedbackEntry = {
      id,
      rating: input.rating,
      topics: [...input.topics],
      comment: input.comment ?? null,
      scheduleId: input.scheduleId ?? null,
      tournamentTitle: input.tournamentTitle ?? null,
      platform: input.platform,
      surface: input.surface,
      createdAt: nowIso,
      updatedAt: nowIso,
      editTokenHash: hashFeedbackSecret(editToken),
      clientSubmissionId: input.clientSubmissionId ?? null,
    };

    this.entries.unshift(stored);
    if (this.entries.length > FEEDBACK_MAX_INDEX_ENTRIES) {
      this.entries.length = FEEDBACK_MAX_INDEX_ENTRIES;
    }
    this.persist();

    return {
      id,
      editToken,
      entry: stripPrivateFeedbackFields(stored),
      deduplicated: false,
    };
  }

  async updateEntry(
    input: UpdateFeedbackInput,
    nowIso: string = new Date().toISOString()
  ): Promise<UpdateFeedbackResult> {
    this.ensureLoaded();

    const idx = this.entries.findIndex((e) => e.id === input.id);
    if (idx < 0) {
      return { ok: false, reason: "not_found" };
    }

    const existing = this.entries[idx];
    const providedHash = hashFeedbackSecret(input.editToken);
    if (!safeEqualHex(existing.editTokenHash, providedHash)) {
      return { ok: false, reason: "forbidden" };
    }

    const createdMs = Date.parse(existing.createdAt);
    const nowMs = Date.parse(nowIso);
    if (
      !Number.isNaN(createdMs) &&
      !Number.isNaN(nowMs) &&
      nowMs - createdMs > FEEDBACK_EDIT_WINDOW_MS
    ) {
      return { ok: false, reason: "expired" };
    }

    const updated: StoredFeedbackEntry = {
      ...existing,
      rating: input.rating ?? existing.rating,
      topics: input.topics !== undefined ? [...input.topics] : existing.topics,
      comment: input.comment !== undefined ? input.comment : existing.comment,
      updatedAt: nowIso,
    };

    this.entries[idx] = updated;
    this.persist();

    return { ok: true, entry: stripPrivateFeedbackFields(updated) };
  }

  async listEntries(options?: {
    limit?: number;
    scheduleId?: string | null;
  }): Promise<PublicFeedbackEntry[]> {
    this.ensureLoaded();
    const limit = Math.max(
      1,
      Math.min(FEEDBACK_MAX_INDEX_ENTRIES, options?.limit ?? FEEDBACK_MAX_INDEX_ENTRIES)
    );
    const scheduleFilter = options?.scheduleId?.trim() || null;

    const filtered = scheduleFilter
      ? this.entries.filter((e) => e.scheduleId === scheduleFilter)
      : this.entries;

    return filtered.slice(0, limit).map(stripPrivateFeedbackFields);
  }
}

/* ---------- Active Adapter Resolution ---------- */

let defaultLocalAdapter: LocalFsFeedbackAdapter | null = null;
let overrideAdapterForTests: FeedbackStorageAdapter | null = null;

export function setFeedbackStorageAdapterForTesting(
  adapter: FeedbackStorageAdapter | null
): void {
  overrideAdapterForTests = adapter;
}

export function getFeedbackStorageAdapter(): FeedbackStorageAdapter {
  if (overrideAdapterForTests) {
    return overrideAdapterForTests;
  }
  const redis = getRedisClient();
  if (redis) {
    return new UpstashRedisFeedbackAdapter(
      redis as unknown as FeedbackRedisLike
    );
  }
  if (!defaultLocalAdapter) {
    defaultLocalAdapter = new LocalFsFeedbackAdapter();
  }
  return defaultLocalAdapter;
}
