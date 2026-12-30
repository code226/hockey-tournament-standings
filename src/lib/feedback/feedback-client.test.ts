import { describe, expect, it, vi } from "vitest";
import {
  FEEDBACK_CLIENT_KEYS,
  dismissInlineFeedbackPrompt,
  enqueuePendingFeedback,
  flushPendingFeedback,
  markFeedbackSubmitted,
  markInlineFeedbackPromptShown,
  readClientFeedbackState,
  readPendingFeedbackQueue,
  shouldShowInlineFeedbackPrompt,
  type PendingFeedbackSubmission,
} from "@/lib/feedback/feedback-client";
import type { StorageLike } from "@/lib/preferences/user-preferences";

class MemoryStorage implements StorageLike {
  readonly map = new Map<string, string>();
  shouldThrow = false;

  getItem(key: string): string | null {
    if (this.shouldThrow) throw new Error("Storage blocked");
    return this.map.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.shouldThrow) throw new Error("Storage blocked");
    this.map.set(key, value);
  }

  removeItem(key: string): void {
    if (this.shouldThrow) throw new Error("Storage blocked");
    this.map.delete(key);
  }
}

describe("feedback-client one-time suppression & offline queue", () => {
  it("shows inline prompt only when heroTeamFinished, storage is writable, and status is eligible", () => {
    const storage = new MemoryStorage();
    const { state, storageAvailable } = readClientFeedbackState({
      storage,
      cookieString: "",
    });

    expect(storageAvailable).toBe(true);
    expect(
      shouldShowInlineFeedbackPrompt({
        state,
        storageAvailable,
        heroTeamFinished: false,
      })
    ).toBe(false);

    expect(
      shouldShowInlineFeedbackPrompt({
        state,
        storageAvailable,
        heroTeamFinished: true,
      })
    ).toBe(true);
  });

  it("fails closed when storage is blocked so users are never nagged across reloads", () => {
    const storage = new MemoryStorage();
    storage.shouldThrow = true;
    const { state, storageAvailable } = readClientFeedbackState({
      storage,
      cookieString: "",
    });

    expect(storageAvailable).toBe(false);
    expect(
      shouldShowInlineFeedbackPrompt({
        state,
        storageAvailable,
        heroTeamFinished: true,
      })
    ).toBe(false);
  });

  it("permanently suppresses inline prompt once shown, dismissed, or submitted (and sets cookie)", () => {
    for (const action of ["shown", "dismissed", "submitted"] as const) {
      const storage = new MemoryStorage();
      const cookies: Array<[string, string]> = [];
      const cookieWriter = (name: string, value: string) =>
        cookies.push([name, value]);

      if (action === "shown") {
        markInlineFeedbackPromptShown("202755", 1000, { storage, cookieWriter });
      } else if (action === "dismissed") {
        dismissInlineFeedbackPrompt("202755", 1000, { storage, cookieWriter });
      } else {
        markFeedbackSubmitted(5, "202755", 1000, { storage, cookieWriter });
      }

      expect(cookies).toContainEqual([FEEDBACK_CLIENT_KEYS.doneCookie, "1"]);

      const readBack = readClientFeedbackState({ storage, cookieString: "" });
      expect(readBack.state.status).toBe(action);
      expect(
        shouldShowInlineFeedbackPrompt({
          state: readBack.state,
          storageAvailable: readBack.storageAvailable,
          heroTeamFinished: true,
        })
      ).toBe(false);

      // Even if localStorage is cleared, the cookie alone keeps it permanently suppressed
      const emptyStorage = new MemoryStorage();
      const fromCookie = readClientFeedbackState({
        storage: emptyStorage,
        cookieString: `${FEEDBACK_CLIENT_KEYS.doneCookie}=1`,
      });
      expect(
        shouldShowInlineFeedbackPrompt({
          state: fromCookie.state,
          storageAvailable: fromCookie.storageAvailable,
          heroTeamFinished: true,
        })
      ).toBe(false);
    }
  });

  it("merges offline updates for the same clientSubmissionId and flushes idempotently", async () => {
    const storage = new MemoryStorage();
    const base: PendingFeedbackSubmission = {
      clientSubmissionId: "sub_offline_11112222",
      rating: 4,
      topics: [],
      comment: null,
      scheduleId: "202755",
      tournamentTitle: "CMHA Gold Classic",
      platform: "ios",
      surface: "inline",
      createdAt: "2026-12-30T10:00:00.000Z",
    };

    enqueuePendingFeedback(base, storage);
    enqueuePendingFeedback(
      {
        ...base,
        rating: 5,
        topics: ["offline-speed"],
        comment: "Works great even at the rink!",
      },
      storage
    );

    const queued = readPendingFeedbackQueue(storage);
    expect(queued).toHaveLength(1);
    expect(queued[0].rating).toBe(5);
    expect(queued[0].comment).toBe("Works great even at the rink!");

    // Network failure keeps item queued
    const failingFetch = vi.fn().mockRejectedValue(new Error("Offline"));
    const failRes = await flushPendingFeedback({
      storage,
      fetchImpl: failingFetch as unknown as typeof fetch,
    });
    expect(failRes).toEqual({ sent: 0, remaining: 1 });
    expect(readPendingFeedbackQueue(storage)).toHaveLength(1);

    // Reconnected fetch sends item and clears queue
    const okFetch = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ id: "fb_1" }), { status: 201 }));
    const okRes = await flushPendingFeedback({
      storage,
      fetchImpl: okFetch as unknown as typeof fetch,
    });
    expect(okRes).toEqual({ sent: 1, remaining: 0 });
    expect(readPendingFeedbackQueue(storage)).toHaveLength(0);
    expect(okFetch).toHaveBeenCalledTimes(1);
  });
});
