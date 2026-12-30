import {
  writeBrowserCookie,
  type CookieWriter,
  type StorageLike,
} from "@/lib/preferences/user-preferences";
import type {
  FeedbackSurface,
  FeedbackTopic,
} from "@/lib/feedback/feedback-types";
import type { PlatformStyle } from "@/lib/types";

export const FEEDBACK_CLIENT_KEYS = {
  state: "hts_feedback_state",
  doneCookie: "hts_feedback_done",
  pendingQueue: "hts_feedback_pending",
} as const;

export const MAX_PENDING_FEEDBACK_ITEMS = 5;

export type FeedbackPromptStatus =
  | "eligible"
  | "shown"
  | "dismissed"
  | "submitted";

export interface ClientFeedbackState {
  status: FeedbackPromptStatus;
  promptedAt: number | null;
  dismissedAt: number | null;
  submittedAt: number | null;
  lastRating: 1 | 2 | 3 | 4 | 5 | null;
  promptedScheduleId: string | null;
}

export interface PendingFeedbackSubmission {
  clientSubmissionId: string;
  rating: 1 | 2 | 3 | 4 | 5;
  topics: FeedbackTopic[];
  comment: string | null;
  scheduleId: string | null;
  tournamentTitle: string | null;
  platform: PlatformStyle;
  surface: FeedbackSurface;
  createdAt: string;
}

export interface FeedbackPersistenceEnv {
  storage?: StorageLike | null;
  cookieString?: string;
  cookieWriter?: CookieWriter;
}

const DEFAULT_STATE: ClientFeedbackState = {
  status: "eligible",
  promptedAt: null,
  dismissedAt: null,
  submittedAt: null,
  lastRating: null,
  promptedScheduleId: null,
};

function getBrowserStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function getBrowserCookieString(): string {
  if (typeof document === "undefined") return "";
  try {
    return document.cookie ?? "";
  } catch {
    return "";
  }
}

export function hasFeedbackDoneCookie(cookieString?: string): boolean {
  const raw = cookieString ?? getBrowserCookieString();
  if (!raw) return false;
  return raw
    .split(";")
    .map((part) => part.trim())
    .some((part) => part === `${FEEDBACK_CLIENT_KEYS.doneCookie}=1`);
}

function parseStoredState(raw: string | null): ClientFeedbackState {
  if (!raw) return { ...DEFAULT_STATE };
  try {
    const parsed = JSON.parse(raw) as Partial<ClientFeedbackState>;
    const status: FeedbackPromptStatus =
      parsed.status === "shown" ||
      parsed.status === "dismissed" ||
      parsed.status === "submitted"
        ? parsed.status
        : "eligible";
    const ratingNum =
      typeof parsed.lastRating === "number" &&
      Number.isInteger(parsed.lastRating) &&
      parsed.lastRating >= 1 &&
      parsed.lastRating <= 5
        ? (parsed.lastRating as 1 | 2 | 3 | 4 | 5)
        : null;
    return {
      status,
      promptedAt: typeof parsed.promptedAt === "number" ? parsed.promptedAt : null,
      dismissedAt:
        typeof parsed.dismissedAt === "number" ? parsed.dismissedAt : null,
      submittedAt:
        typeof parsed.submittedAt === "number" ? parsed.submittedAt : null,
      lastRating: ratingNum,
      promptedScheduleId:
        typeof parsed.promptedScheduleId === "string"
          ? parsed.promptedScheduleId
          : null,
    };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

/**
 * Checks whether browser storage can reliably persist the one-time feedback marker.
 * Returns false if localStorage throws (fail-closed so users are never nagged across reloads).
 */
export function isFeedbackStorageWritable(
  storage: StorageLike | null = getBrowserStorage()
): boolean {
  if (!storage) return false;
  try {
    const probeKey = `${FEEDBACK_CLIENT_KEYS.state}_probe`;
    const prev = storage.getItem(probeKey);
    storage.setItem(probeKey, "1");
    if (prev === null && "removeItem" in storage && typeof (storage as Storage).removeItem === "function") {
      (storage as Storage).removeItem(probeKey);
    }
    return true;
  } catch {
    return false;
  }
}

export function readClientFeedbackState(
  env?: FeedbackPersistenceEnv
): { state: ClientFeedbackState; storageAvailable: boolean } {
  const storage = env?.storage !== undefined ? env.storage : getBrowserStorage();
  const cookieDone = hasFeedbackDoneCookie(env?.cookieString);

  let parsed = { ...DEFAULT_STATE };
  let storageAvailable = false;

  if (storage) {
    try {
      const raw = storage.getItem(FEEDBACK_CLIENT_KEYS.state);
      parsed = parseStoredState(raw);
      storageAvailable = isFeedbackStorageWritable(storage);
    } catch {
      storageAvailable = false;
    }
  }

  // If the first-party cookie already marks feedback done, always treat as permanently prompted
  if (cookieDone && parsed.status === "eligible") {
    parsed = {
      ...parsed,
      status: "shown",
    };
  }

  return { state: parsed, storageAvailable };
}

function writeClientFeedbackState(
  next: ClientFeedbackState,
  env?: FeedbackPersistenceEnv
): void {
  const storage = env?.storage !== undefined ? env.storage : getBrowserStorage();
  const cookieWriter = env?.cookieWriter ?? writeBrowserCookie;

  if (storage) {
    try {
      storage.setItem(FEEDBACK_CLIENT_KEYS.state, JSON.stringify(next));
    } catch {
      // ignore storage write errors
    }
  }

  if (next.status !== "eligible") {
    cookieWriter(FEEDBACK_CLIENT_KEYS.doneCookie, "1");
  }
}

/**
 * Pure check deciding whether the one-time inline feedback prompt may be displayed.
 * Requires:
 *  - heroTeamFinished === true
 *  - storageAvailable === true (fail-closed if browser blocks persistence)
 *  - persisted status === "eligible" (never previously shown, dismissed, or submitted)
 */
export function shouldShowInlineFeedbackPrompt(params: {
  state: ClientFeedbackState;
  storageAvailable: boolean;
  heroTeamFinished: boolean;
}): boolean {
  if (!params.heroTeamFinished) return false;
  if (!params.storageAvailable) return false;
  return params.state.status === "eligible";
}

export function markInlineFeedbackPromptShown(
  scheduleId: string | null,
  nowMs: number = Date.now(),
  env?: FeedbackPersistenceEnv
): ClientFeedbackState {
  const { state } = readClientFeedbackState(env);
  if (state.status === "dismissed" || state.status === "submitted") {
    writeClientFeedbackState(state, env);
    return state;
  }
  const next: ClientFeedbackState = {
    ...state,
    status: "shown",
    promptedAt: state.promptedAt ?? nowMs,
    promptedScheduleId: state.promptedScheduleId ?? scheduleId,
  };
  writeClientFeedbackState(next, env);
  return next;
}

export function dismissInlineFeedbackPrompt(
  scheduleId: string | null,
  nowMs: number = Date.now(),
  env?: FeedbackPersistenceEnv
): ClientFeedbackState {
  const { state } = readClientFeedbackState(env);
  const next: ClientFeedbackState = {
    ...state,
    status: state.status === "submitted" ? "submitted" : "dismissed",
    dismissedAt: nowMs,
    promptedScheduleId: state.promptedScheduleId ?? scheduleId,
  };
  writeClientFeedbackState(next, env);
  return next;
}

export function markFeedbackSubmitted(
  rating: 1 | 2 | 3 | 4 | 5,
  scheduleId: string | null,
  nowMs: number = Date.now(),
  env?: FeedbackPersistenceEnv
): ClientFeedbackState {
  const { state } = readClientFeedbackState(env);
  const next: ClientFeedbackState = {
    ...state,
    status: "submitted",
    submittedAt: nowMs,
    lastRating: rating,
    promptedScheduleId: state.promptedScheduleId ?? scheduleId,
  };
  writeClientFeedbackState(next, env);
  return next;
}

/* ---------- Client Submission ID & Offline Retry Queue ---------- */

export function createClientSubmissionId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return `sub_${crypto.randomUUID().replace(/-/g, "")}`;
  }
  return `sub_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export function readPendingFeedbackQueue(
  storage: StorageLike | null = getBrowserStorage()
): PendingFeedbackSubmission[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(FEEDBACK_CLIENT_KEYS.pendingQueue);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PendingFeedbackSubmission =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as PendingFeedbackSubmission).clientSubmissionId ===
          "string" &&
        typeof (item as PendingFeedbackSubmission).rating === "number"
    );
  } catch {
    return [];
  }
}

function writePendingFeedbackQueue(
  items: PendingFeedbackSubmission[],
  storage: StorageLike | null = getBrowserStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(
      FEEDBACK_CLIENT_KEYS.pendingQueue,
      JSON.stringify(items.slice(-MAX_PENDING_FEEDBACK_ITEMS))
    );
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Adds or updates a pending offline feedback entry keyed by clientSubmissionId.
 */
export function enqueuePendingFeedback(
  entry: PendingFeedbackSubmission,
  storage: StorageLike | null = getBrowserStorage()
): PendingFeedbackSubmission[] {
  const queue = readPendingFeedbackQueue(storage);
  const existingIdx = queue.findIndex(
    (item) => item.clientSubmissionId === entry.clientSubmissionId
  );
  if (existingIdx >= 0) {
    queue[existingIdx] = {
      ...queue[existingIdx],
      ...entry,
    };
  } else {
    queue.push(entry);
  }
  const bounded = queue.slice(-MAX_PENDING_FEEDBACK_ITEMS);
  writePendingFeedbackQueue(bounded, storage);
  return bounded;
}

/**
 * Flushes queued offline feedback entries idempotently to POST /api/feedback.
 * Removes entries that succeed (2xx) or fail permanently with 4xx (except 429).
 * Keeps entries that fail due to network errors, 429, or 5xx for later retry.
 */
export async function flushPendingFeedback(options?: {
  storage?: StorageLike | null;
  fetchImpl?: typeof fetch;
}): Promise<{ sent: number; remaining: number }> {
  const storage =
    options?.storage !== undefined ? options.storage : getBrowserStorage();
  const fetchFn = options?.fetchImpl ?? (typeof fetch === "function" ? fetch : null);
  const queue = readPendingFeedbackQueue(storage);
  if (queue.length === 0 || !fetchFn) {
    return { sent: 0, remaining: queue.length };
  }

  let sent = 0;
  const remaining: PendingFeedbackSubmission[] = [];

  for (const item of queue) {
    try {
      const res = await fetchFn("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rating: item.rating,
          topics: item.topics,
          comment: item.comment,
          scheduleId: item.scheduleId,
          tournamentTitle: item.tournamentTitle,
          platform: item.platform,
          surface: item.surface,
          clientSubmissionId: item.clientSubmissionId,
        }),
      });

      if (res.ok) {
        sent += 1;
      } else if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        // Permanent validation error — drop from queue
      } else {
        remaining.push(item);
      }
    } catch {
      remaining.push(item);
    }
  }

  writePendingFeedbackQueue(remaining, storage);
  return { sent, remaining: remaining.length };
}
