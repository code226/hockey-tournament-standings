import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, PATCH, POST } from "@/app/api/feedback/route";
import {
  FEEDBACK_RATE_LIMIT_MAX,
  LocalFsFeedbackAdapter,
  setFeedbackStorageAdapterForTesting,
} from "@/lib/feedback/feedback-store";

const tempDirs: string[] = [];
const originalAdminToken = process.env.FEEDBACK_ADMIN_TOKEN;
const originalNodeEnv = process.env.NODE_ENV;

beforeEach(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hts-feedback-route-"));
  tempDirs.push(dir);
  setFeedbackStorageAdapterForTesting(
    new LocalFsFeedbackAdapter(dir, path.join(dir, "tmp"))
  );
  process.env.FEEDBACK_ADMIN_TOKEN = "test-admin-secret-token";
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
  setFeedbackStorageAdapterForTesting(null);
  process.env.FEEDBACK_ADMIN_TOKEN = originalAdminToken;
  (process.env as Record<string, string | undefined>).NODE_ENV = originalNodeEnv;
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("/api/feedback route", () => {
  it("rejects invalid rating or oversized comment with 400", async () => {
    const res1 = await POST(
      new Request("http://localhost/api/feedback", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rating: 6 }),
      })
    );
    expect(res1.status).toBe(400);

    const res2 = await POST(
      new Request("http://localhost/api/feedback", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rating: 4, comment: "a".repeat(501) }),
      })
    );
    expect(res2.status).toBe(400);
  });

  it("ignores honeypot spam without storing it", async () => {
    const postRes = await POST(
      new Request("http://localhost/api/feedback", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rating: 1, website: "https://spam.example" }),
      })
    );
    expect(postRes.status).toBe(201);

    const getRes = await GET(
      new Request("http://localhost/api/feedback", {
        headers: { authorization: "Bearer test-admin-secret-token" },
      })
    );
    const data = await getRes.json();
    expect(data.summary.totalCount).toBe(0);
    expect(data.items).toHaveLength(0);
  });

  it("creates via POST, updates via PATCH with valid editToken, and blocks wrong editToken with 403", async () => {
    const postRes = await POST(
      new Request("http://localhost/api/feedback", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.10",
        },
        body: JSON.stringify({
          rating: 4,
          scheduleId: "202755",
          tournamentTitle: "CMHA Gold Classic",
          platform: "ios",
          surface: "inline",
        }),
      })
    );
    expect(postRes.status).toBe(201);
    const created = await postRes.json();
    expect(created.id).toMatch(/^fb_/);
    expect(created.editToken).toBeTruthy();

    // Unauthorized PATCH -> 403
    const badPatch = await PATCH(
      new Request("http://localhost/api/feedback", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: created.id,
          editToken: "x".repeat(48),
          comment: "Unauthorized edit",
        }),
      })
    );
    expect(badPatch.status).toBe(403);

    // Authorized PATCH -> 200
    const goodPatch = await PATCH(
      new Request("http://localhost/api/feedback", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: created.id,
          editToken: created.editToken,
          rating: 5,
          topics: ["live-scores", "tie-breakers"],
          comment: "Show overtime rules clearly",
        }),
      })
    );
    expect(goodPatch.status).toBe(200);
    const patched = await goodPatch.json();
    expect(patched.entry.rating).toBe(5);
    expect(patched.entry.comment).toBe("Show overtime rules clearly");
    expect(patched.entry.topics).toEqual(["live-scores", "tie-breakers"]);
  });

  it("enforces rate limits with 429 and Retry-After", async () => {
    for (let i = 0; i < FEEDBACK_RATE_LIMIT_MAX; i++) {
      const res = await POST(
        new Request("http://localhost/api/feedback", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": "198.51.100.7",
          },
          body: JSON.stringify({ rating: 5 }),
        })
      );
      expect(res.status).toBe(201);
    }

    const limited = await POST(
      new Request("http://localhost/api/feedback", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "198.51.100.7",
        },
        body: JSON.stringify({ rating: 5 }),
      })
    );
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("protects GET with FEEDBACK_ADMIN_TOKEN and strips private fields", async () => {
    await POST(
      new Request("http://localhost/api/feedback", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          rating: 5,
          topics: ["standings"],
          comment: "Great app!",
          scheduleId: "202755",
        }),
      })
    );

    const unauth = await GET(new Request("http://localhost/api/feedback"));
    expect(unauth.status).toBe(401);

    const wrong = await GET(
      new Request("http://localhost/api/feedback", {
        headers: { authorization: "Bearer wrong-token" },
      })
    );
    expect(wrong.status).toBe(401);

    const ok = await GET(
      new Request("http://localhost/api/feedback?scheduleId=202755&limit=10", {
        headers: { authorization: "Bearer test-admin-secret-token" },
      })
    );
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe("no-store");
    const payload = await ok.json();
    expect(payload.summary.totalCount).toBe(1);
    expect(payload.summary.averageRating).toBe(5);
    expect(payload.summary.withCommentCount).toBe(1);
    expect(payload.items).toHaveLength(1);
    expect(payload.items[0].editTokenHash).toBeUndefined();

    // Production with missing token -> 503
    delete process.env.FEEDBACK_ADMIN_TOKEN;
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    const prodUnconfigured = await GET(
      new Request("http://localhost/api/feedback")
    );
    expect(prodUnconfigured.status).toBe(503);
  });
});
