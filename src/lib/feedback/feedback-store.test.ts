import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, describe, expect, it } from "vitest";
import {
  FEEDBACK_EDIT_WINDOW_MS,
  createFeedbackSchema,
  summarizeFeedbackEntries,
  updateFeedbackSchema,
} from "@/lib/feedback/feedback-types";
import {
  FEEDBACK_RATE_LIMIT_MAX,
  LocalFsFeedbackAdapter,
  UpstashRedisFeedbackAdapter,
  type FeedbackRedisLike,
} from "@/lib/feedback/feedback-store";

class FakeFeedbackRedis implements FeedbackRedisLike {
  readonly kv = new Map<string, unknown>();
  readonly lists = new Map<string, string[]>();
  readonly expirations = new Map<string, number>();

  async get<T = unknown>(key: string): Promise<T | null> {
    return (this.kv.get(key) as T | undefined) ?? null;
  }

  async set(
    key: string,
    value: unknown,
    opts?: { nx?: boolean; ex?: number }
  ): Promise<unknown> {
    if (opts?.nx && this.kv.has(key)) return null;
    this.kv.set(key, value);
    if (opts?.ex) this.expirations.set(key, opts.ex);
    return "OK";
  }

  async lpush(key: string, ...elements: unknown[]): Promise<number> {
    const arr = this.lists.get(key) ?? [];
    for (const el of elements) {
      arr.unshift(String(el));
    }
    this.lists.set(key, arr);
    return arr.length;
  }

  async lrange<T = string>(key: string, start: number, stop: number): Promise<T[]> {
    const arr = this.lists.get(key) ?? [];
    const end = stop < 0 ? arr.length + stop : stop;
    return arr.slice(start, end + 1) as unknown as T[];
  }

  async ltrim(key: string, start: number, stop: number): Promise<unknown> {
    const arr = this.lists.get(key) ?? [];
    const end = stop < 0 ? arr.length + stop : stop;
    this.lists.set(key, arr.slice(start, end + 1));
    return "OK";
  }

  async mget<T = unknown[]>(...keys: string[]): Promise<T> {
    return keys.map((k) => this.kv.get(k) ?? null) as unknown as T;
  }

  async incr(key: string): Promise<number> {
    const current = Number(this.kv.get(key) ?? 0);
    const next = current + 1;
    this.kv.set(key, next);
    return next;
  }

  async expire(key: string, seconds: number): Promise<number> {
    this.expirations.set(key, seconds);
    return 1;
  }
}

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hts-feedback-test-"));
  tempDirs.push(dir);
  return dir;
}

describe("feedback storage adapters", () => {
  for (const kind of ["upstash-redis", "local-fs"] as const) {
    describe(kind, () => {
      function createAdapter() {
        if (kind === "upstash-redis") {
          return new UpstashRedisFeedbackAdapter(new FakeFeedbackRedis());
        }
        const dir = makeTempDir();
        return new LocalFsFeedbackAdapter(dir, path.join(dir, "tmp"));
      }

      it("creates, lists, and updates an entry with valid editToken", async () => {
        const adapter = createAdapter();
        const created = await adapter.createEntry(
          createFeedbackSchema.parse({
            rating: 4,
            scheduleId: "202755",
            tournamentTitle: "CMHA Gold Classic",
            platform: "ios",
            surface: "inline",
          }),
          "2026-12-30T10:00:00.000Z"
        );

        expect(created.id).toMatch(/^fb_/);
        expect(created.editToken).toBeTruthy();
        expect(created.entry.rating).toBe(4);
        expect(created.entry.comment).toBeNull();
        expect("editTokenHash" in created.entry).toBe(false);

        const updated = await adapter.updateEntry(
          updateFeedbackSchema.parse({
            id: created.id,
            editToken: created.editToken!,
            rating: 5,
            topics: ["live-scores", "standings"],
            comment: "Super clean on mobile!",
          }),
          "2026-12-30T10:05:00.000Z"
        );

        expect(updated.ok).toBe(true);
        if (updated.ok) {
          expect(updated.entry.rating).toBe(5);
          expect(updated.entry.topics).toEqual(["live-scores", "standings"]);
          expect(updated.entry.comment).toBe("Super clean on mobile!");
        }

        const listed = await adapter.listEntries();
        expect(listed).toHaveLength(1);
        expect(listed[0].rating).toBe(5);
        expect(listed[0].comment).toBe("Super clean on mobile!");
      });

      it("deduplicates retries by clientSubmissionId", async () => {
        const adapter = createAdapter();
        const first = await adapter.createEntry(
          createFeedbackSchema.parse({
            rating: 4,
            clientSubmissionId: "offline_retry_12345678",
          }),
          "2026-12-30T10:00:00.000Z"
        );
        const second = await adapter.createEntry(
          createFeedbackSchema.parse({
            rating: 5,
            comment: "Updated while offline",
            topics: ["offline-speed"],
            clientSubmissionId: "offline_retry_12345678",
          }),
          "2026-12-30T10:10:00.000Z"
        );

        expect(first.deduplicated).toBe(false);
        expect(second.deduplicated).toBe(true);
        expect(second.id).toBe(first.id);
        expect(second.entry.rating).toBe(5);
        expect(second.entry.comment).toBe("Updated while offline");

        const listed = await adapter.listEntries();
        expect(listed).toHaveLength(1);
      });

      it("rejects unauthorized editToken and expired edit window", async () => {
        const adapter = createAdapter();
        const created = await adapter.createEntry(
          createFeedbackSchema.parse({ rating: 3 }),
          "2026-12-30T10:00:00.000Z"
        );

        const wrongToken = await adapter.updateEntry(
          updateFeedbackSchema.parse({
            id: created.id,
            editToken: "0".repeat(48),
            comment: "Tampered",
          }),
          "2026-12-30T10:05:00.000Z"
        );
        expect(wrongToken).toEqual({ ok: false, reason: "forbidden" });

        const expiredIso = new Date(
          Date.parse("2026-12-30T10:00:00.000Z") + FEEDBACK_EDIT_WINDOW_MS + 1000
        ).toISOString();
        const expired = await adapter.updateEntry(
          updateFeedbackSchema.parse({
            id: created.id,
            editToken: created.editToken!,
            comment: "Too late",
          }),
          expiredIso
        );
        expect(expired).toEqual({ ok: false, reason: "expired" });
      });

      it("enforces hourly rate limits", async () => {
        const adapter = createAdapter();
        for (let i = 0; i < FEEDBACK_RATE_LIMIT_MAX; i++) {
          const res = await adapter.checkRateLimit("iphash_abc", 1_000_000);
          expect(res.allowed).toBe(true);
        }
        const blocked = await adapter.checkRateLimit("iphash_abc", 1_000_000);
        expect(blocked.allowed).toBe(false);
        expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
      });

      it("filters listEntries by scheduleId", async () => {
        const adapter = createAdapter();
        await adapter.createEntry(
          createFeedbackSchema.parse({ rating: 5, scheduleId: "202755" })
        );
        await adapter.createEntry(
          createFeedbackSchema.parse({ rating: 3, scheduleId: "203850" })
        );

        const only202755 = await adapter.listEntries({ scheduleId: "202755" });
        expect(only202755).toHaveLength(1);
        expect(only202755[0].scheduleId).toBe("202755");
      });
    });
  }

  it("computes feedback summary metrics accurately", () => {
    const summary = summarizeFeedbackEntries([
      {
        id: "fb_1",
        rating: 5,
        topics: ["standings", "live-scores"],
        comment: "Love it",
        scheduleId: "202755",
        tournamentTitle: "CMHA Gold Classic",
        platform: "ios",
        surface: "inline",
        createdAt: "2026-12-30T10:00:00.000Z",
        updatedAt: "2026-12-30T10:00:00.000Z",
      },
      {
        id: "fb_2",
        rating: 3,
        topics: ["live-scores"],
        comment: null,
        scheduleId: "202755",
        tournamentTitle: "CMHA Gold Classic",
        platform: "web",
        surface: "settings",
        createdAt: "2026-12-30T10:05:00.000Z",
        updatedAt: "2026-12-30T10:05:00.000Z",
      },
    ]);

    expect(summary.totalCount).toBe(2);
    expect(summary.averageRating).toBe(4);
    expect(summary.withCommentCount).toBe(1);
    expect(summary.distribution).toEqual({
      "1": 0,
      "2": 0,
      "3": 1,
      "4": 0,
      "5": 1,
    });
    expect(summary.topicCounts["live-scores"]).toBe(2);
    expect(summary.topicCounts.standings).toBe(1);
  });
});
