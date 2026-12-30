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
const MAX_DONE_COOKIE_SCHEDULES = 40;

export type FeedbackPromptStatus =
  | "eligible"
  | "shown"
  | "dismissed"
  | "submitted";

export interface TournamentFeedbackRecord {
  status: FeedbackPromptStatus;
  promptedAt: number | null;
  dismissedAt: number | null;
  submittedAt: number | null;
  lastRating: 1 | 2 | 3 | 4 | 5 | null;
}

export interface ClientFeedbackState {
  bySchedule: Record<string, TournamentFeedbackRecord>;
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

const DEFAULT_RECORD: TournamentFeedbackRecord = {
  status: "eligible",
  promptedAt: null,
  dismissedAt: null,
  submittedAt: null,
  lastRating: null,
};

export function createEmptyClientFeedbackState(): ClientFeedbackState {
  return { bySchedule: {} };
}

function normalizeScheduleKey(scheduleId: string | null | undefined): string | null {
  if (!scheduleId) return null;
  const cleaned = scheduleId.trim().replace(/[^a-zA-Z0-9_-]/g, "");
  return cleaned.length > 0 ? cleaned : null;
}

function parseRating(value: unknown): 1 | 2 | 3 | 4 | 5 | null {
  if (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 5
  ) {
    return value as 1 | 2 | 3 | 4 | 5;
  }
  return null;
}

function parseStatus(value: unknown): FeedbackPromptStatus {
  if (value === "shown" || value === "dismissed" || value === "submitted") {
    return value;
  }
  return "eligible";
}

function parseRecord(raw: unknown): TournamentFeedbackRecord {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_RECORD };
  const obj = raw as Partial<TournamentFeedbackRecord>;
  return {
    status: parseStatus(obj.status),
    promptedAt: typeof obj.promptedAt === "number" ? obj.promptedAt : null,
    dismissedAt: typeof obj.dismissedAt === "number" ? obj.dismissedAt : null,
    submittedAt: typeof obj.submittedAt === "number" ? obj.submittedAt : null,
    lastRating: parseRating(obj.lastRating),
  };
}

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

/**
 * Parses the per-tournament `hts_feedback_done` cookie value into a set of schedule IDs.
 * Cookie stores comma-separated schedule IDs (e.g. `202755,203850`).
 */
export function parseFeedbackDoneCookieSchedules(cookieString?: string): Set<string> {
  const raw = cookieString ?? getBrowserCookieString();
  const result = new Set<string>();
  if (!raw) return result;

  const prefix = `${FEEDBACK_CLIENT_KEYS.doneCookie}=`;
  const match = raw
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix));
  if (!match) return result;

  let value = match.slice(prefix.length).trim();
  if (!value || value === "1") {
    // Ignore legacy global "1" marker so other tournaments remain independently ratable
    return result;
  }
  if (value.includes("%")) {
    try {
      value = decodeURIComponent(value);
    } catch {
      // keep raw value
    }
  }

  for (const part of value.split(",")) {
    const key = normalizeScheduleKey(part);
    if (key && key !== "1") {
      result.add(key);
    }
  }
  return result;
}

export function serializeFeedbackDoneCookieSchedules(
  schedules: Iterable<string>
): string {
  const unique: string[] = [];
  for (const raw of schedules) {
    const key = normalizeScheduleKey(raw);
    if (key && key !== "1" && !unique.includes(key)) {
      unique.push(key);
    }
  }
  return unique.slice(-MAX_DONE_COOKIE_SCHEDULES).join(",");
}

function parseStoredState(raw: string | null): ClientFeedbackState {
  if (!raw) return createEmptyClientFeedbackState();
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") {
      return createEmptyClientFeedbackState();
    }

    // Current per-tournament schema: { bySchedule: { [scheduleId]: TournamentFeedbackRecord } }
    if (parsed.bySchedule && typeof parsed.bySchedule === "object") {
      const bySchedule: Record<string, TournamentFeedbackRecord> = {};
      for (const [k, v] of Object.entries(
        parsed.bySchedule as Record<string, unknown>
      )) {
        const key = normalizeScheduleKey(k);
        if (key) {
          bySchedule[key] = parseRecord(v);
        }
      }
      return { bySchedule };
    }

    // Legacy single-record schema migration: { status, promptedScheduleId, ... }
    const legacyScheduleId = normalizeScheduleKey(
      typeof parsed.promptedScheduleId === "string"
        ? parsed.promptedScheduleId
        : null
    );
    const legacyStatus = parseStatus(parsed.status);
    if (legacyScheduleId && legacyStatus !== "eligible") {
      return {
        bySchedule: {
          [legacyScheduleId]: parseRecord(parsed),
        },
      };
    }

    return createEmptyClientFeedbackState();
  } catch {
    return createEmptyClientFeedbackState();
  }
}

/**
 * Checks whether browser storage can reliably persist the one-time per-tournament feedback marker.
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
    if (
      prev === null &&
      "removeItem" in storage &&
      typeof (storage as Storage).removeItem === "function"
    ) {
      (storage as Storage).removeItem(probeKey);
    }
    return true;
  } catch {
    return false;
  }
}

export function getTournamentFeedbackRecord(
  state: ClientFeedbackState,
  scheduleId: string | null | undefined
): TournamentFeedbackRecord {
  const key = normalizeScheduleKey(scheduleId);
  if (!key) return { ...DEFAULT_RECORD };
  return state.bySchedule[key] ?? { ...DEFAULT_RECORD };
}

export function readClientFeedbackState(
  env?: FeedbackPersistenceEnv
): { state: ClientFeedbackState; storageAvailable: boolean } {
  const storage = env?.storage !== undefined ? env.storage : getBrowserStorage();
  const cookieDoneSchedules = parseFeedbackDoneCookieSchedules(env?.cookieString);

  let parsed = createEmptyClientFeedbackState();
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

  // Merge any schedule IDs recorded in the first-party cookie into per-tournament state
  if (cookieDoneSchedules.size > 0) {
    const mergedBySchedule = { ...parsed.bySchedule };
    for (const scheduleId of cookieDoneSchedules) {
      const existing = mergedBySchedule[scheduleId];
      if (!existing || existing.status === "eligible") {
        mergedBySchedule[scheduleId] = {
          ...(existing ?? DEFAULT_RECORD),
          status: "shown",
        };
      }
    }
    parsed = { bySchedule: mergedBySchedule };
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

  const doneSchedules = Object.entries(next.bySchedule)
    .filter(([, record]) => record.status !== "eligible")
    .map(([scheduleId]) => scheduleId);

  if (doneSchedules.length > 0) {
    cookieWriter(
      FEEDBACK_CLIENT_KEYS.doneCookie,
      serializeFeedbackDoneCookieSchedules(doneSchedules)
    );
  }
}

/**
 * Pure check deciding whether the one-time inline feedback prompt may be displayed
 * for the active tournament (`scheduleId`).
 * Requires:
 *  - valid scheduleId
 *  - heroTeamFinished === true
 *  - storageAvailable === true (fail-closed if browser blocks persistence)
 *  - persisted status for that specific scheduleId === "eligible"
 */
export function shouldShowInlineFeedbackPrompt(params: {
  state: ClientFeedbackState;
  scheduleId: string | null | undefined;
  storageAvailable: boolean;
  heroTeamFinished: boolean;
}): boolean {
  if (!params.heroTeamFinished) return false;
  if (!params.storageAvailable) return false;
  const key = normalizeScheduleKey(params.scheduleId);
  if (!key) return false;
  return getTournamentFeedbackRecord(params.state, key).status === "eligible";
}

export function markInlineFeedbackPromptShown(
  scheduleId: string | null,
  nowMs: number = Date.now(),
  env?: FeedbackPersistenceEnv
): ClientFeedbackState {
  const { state } = readClientFeedbackState(env);
  const key = normalizeScheduleKey(scheduleId);
  if (!key) return state;

  const existing = getTournamentFeedbackRecord(state, key);
  if (existing.status === "dismissed" || existing.status === "submitted") {
    writeClientFeedbackState(state, env);
    return state;
  }

  const next: ClientFeedbackState = {
    bySchedule: {
      ...state.bySchedule,
      [key]: {
        ...existing,
        status: "shown",
        promptedAt: existing.promptedAt ?? nowMs,
      },
    },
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
  const key = normalizeScheduleKey(scheduleId);
  if (!key) return state;

  const existing = getTournamentFeedbackRecord(state, key);
  const next: ClientFeedbackState = {
    bySchedule: {
      ...state.bySchedule,
      [key]: {
        ...existing,
        status: existing.status === "submitted" ? "submitted" : "dismissed",
        dismissedAt: nowMs,
      },
    },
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
  const key = normalizeScheduleKey(scheduleId);
  if (!key) return state;

  const existing = getTournamentFeedbackRecord(state, key);
  const next: ClientFeedbackState = {
    bySchedule: {
      ...state.bySchedule,
      [key]: {
        ...existing,
        status: "submitted",
        submittedAt: nowMs,
        lastRating: rating,
      },
    },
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
  const fetchFn =
    options?.fetchImpl ?? (typeof fetch === "function" ? fetch : null);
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
