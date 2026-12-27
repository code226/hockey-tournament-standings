import {
  DEFAULT_TOURNAMENT_TIMEZONE,
  IDLE_FRONTEND_POLL_INTERVAL_SECONDS,
  LIVE_FRONTEND_POLL_INTERVAL_SECONDS,
  LIVE_SCRAPE_INTERVAL_SECONDS,
} from "@/lib/config/tournaments";
import { isGameCompleted } from "@/lib/engine/standings";
import type {
  SupportedTournamentConfig,
  TournamentLifecycleStatus,
  TournamentPollingPolicy,
  TournamentSnapshot,
} from "@/lib/types";

/**
 * Grace window (in hours) after midnight at the end of `endDate` during which a
 * tournament with unfinalized games continues scraping to capture late score entry.
 */
export const POST_END_UNFINALIZED_GRACE_HOURS = 6;

const MIN_CLIENT_POLL_DELAY_MS = 15_000;
const TRANSITION_WAKEUP_BUFFER_MS = 5_000;

const MONTH_INDEX_BY_ABBR: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

export interface TournamentDateWindow {
  startDate: string | null;
  endDate: string | null;
  timeZone: string;
}

export interface SingleTournamentActivity {
  scheduleId: string;
  status: TournamentLifecycleStatus;
  inProgress: boolean;
  startDate: string | null;
  endDate: string | null;
  timeZone: string;
  startsAtIso: string | null;
}

/**
 * Extracts a canonical YYYY-MM-DD calendar date prefix from an ISO date or timestamp.
 */
export function extractIsoDatePrefix(
  raw: string | null | undefined
): string | null {
  if (!raw) return null;
  const match = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

/**
 * Formats a UTC millisecond timestamp into a YYYY-MM-DD calendar date in `timeZone`.
 */
export function formatIsoDateInTimeZone(
  nowMs: number,
  timeZone: string = DEFAULT_TOURNAMENT_TIMEZONE
): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(nowMs));
  const y = parts.find((p) => p.type === "year")?.value ?? "1970";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}

/**
 * Adds a whole number of calendar days to a YYYY-MM-DD string (timezone-agnostic).
 */
export function addDaysToIsoDate(isoDate: string, days: number): string | null {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const dt = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days, 12, 0, 0)
  );
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getLocalWallClockAsUtcMs(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(utcMs));

  const year = Number(parts.find((p) => p.type === "year")?.value ?? 1970);
  const month = Number(parts.find((p) => p.type === "month")?.value ?? 1);
  const day = Number(parts.find((p) => p.type === "day")?.value ?? 1);
  const rawHour = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  const second = Number(parts.find((p) => p.type === "second")?.value ?? 0);
  return Date.UTC(year, month - 1, day, hour, minute, second);
}

/**
 * Returns the exact UTC millisecond timestamp corresponding to 00:00:00 local time
 * on `isoDate` (YYYY-MM-DD) in the given IANA `timeZone`, handling DST transitions.
 */
export function getStartOfLocalDayUtcMs(
  isoDate: string,
  timeZone: string = DEFAULT_TOURNAMENT_TIMEZONE
): number | null {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const targetWallUtc = Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    0,
    0,
    0
  );

  // Two-pass offset convergence handles DST transition boundaries accurately.
  const firstOffset = getLocalWallClockAsUtcMs(targetWallUtc, timeZone) - targetWallUtc;
  let candidate = targetWallUtc - firstOffset;
  const secondOffset = getLocalWallClockAsUtcMs(candidate, timeZone) - candidate;
  candidate = targetWallUtc - secondOffset;
  return candidate;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function inferFallbackYear(
  snapshot?: TournamentSnapshot | null,
  nowMs: number = Date.now()
): number {
  const firstGameDate = snapshot?.games
    .map((g) => extractIsoDatePrefix(g.isoDate))
    .find((d): d is string => Boolean(d));
  if (firstGameDate) {
    return Number(firstGameDate.slice(0, 4));
  }
  const seasonMatch = snapshot?.seasonLabel?.match(/\b(20\d{2})\b/);
  if (seasonMatch) {
    return Number(seasonMatch[1]);
  }
  return new Date(nowMs).getUTCFullYear();
}

/**
 * Fallback parser for compact labels like "Dec 27 - 30", "Dec 29 - Jan 2", or "Oct 23"
 * when an older cached snapshot lacks explicit `startDate`/`endDate` fields.
 */
export function parseDateRangeLabelBounds(
  dateRangeLabel: string | null | undefined,
  fallbackYear: number
): { startDate: string; endDate: string } | null {
  if (!dateRangeLabel) return null;
  const trimmed = dateRangeLabel.trim();
  if (!trimmed) return null;

  // Pattern 1: "Dec 29 - Jan 2"
  const crossMonth = trimmed.match(
    /^([A-Za-z]{3})[a-z]*\s+(\d{1,2})\s*[-–]\s*([A-Za-z]{3})[a-z]*\s+(\d{1,2})$/
  );
  if (crossMonth) {
    const startMonth = MONTH_INDEX_BY_ABBR[crossMonth[1].toLowerCase()];
    const startDay = Number(crossMonth[2]);
    const endMonth = MONTH_INDEX_BY_ABBR[crossMonth[3].toLowerCase()];
    const endDay = Number(crossMonth[4]);
    if (!startMonth || !endMonth) return null;
    const endYear = endMonth < startMonth ? fallbackYear + 1 : fallbackYear;
    return {
      startDate: `${fallbackYear}-${pad2(startMonth)}-${pad2(startDay)}`,
      endDate: `${endYear}-${pad2(endMonth)}-${pad2(endDay)}`,
    };
  }

  // Pattern 2: "Dec 27 - 30"
  const sameMonth = trimmed.match(
    /^([A-Za-z]{3})[a-z]*\s+(\d{1,2})\s*[-–]\s*(\d{1,2})$/
  );
  if (sameMonth) {
    const month = MONTH_INDEX_BY_ABBR[sameMonth[1].toLowerCase()];
    const startDay = Number(sameMonth[2]);
    const endDay = Number(sameMonth[3]);
    if (!month) return null;
    return {
      startDate: `${fallbackYear}-${pad2(month)}-${pad2(startDay)}`,
      endDate: `${fallbackYear}-${pad2(month)}-${pad2(endDay)}`,
    };
  }

  // Pattern 3: "Oct 23"
  const singleDay = trimmed.match(/^([A-Za-z]{3})[a-z]*\s+(\d{1,2})$/);
  if (singleDay) {
    const month = MONTH_INDEX_BY_ABBR[singleDay[1].toLowerCase()];
    const day = Number(singleDay[2]);
    if (!month) return null;
    const iso = `${fallbackYear}-${pad2(month)}-${pad2(day)}`;
    return { startDate: iso, endDate: iso };
  }

  return null;
}

/**
 * Resolves the tournament's active calendar date window (`startDate`..`endDate`, inclusive)
 * in its local IANA timezone by merging explicit snapshot/config schedule bounds with
 * scraped game dates (taking outer bounds so unposted playoff days or makeup games are covered).
 */
export function resolveTournamentDateWindow(
  snapshot?: TournamentSnapshot | null,
  config?: SupportedTournamentConfig | null,
  nowMs: number = Date.now()
): TournamentDateWindow {
  const timeZone =
    snapshot?.timeZone || config?.timeZone || DEFAULT_TOURNAMENT_TIMEZONE;

  const startCandidates: string[] = [];
  const endCandidates: string[] = [];

  const snapStart = extractIsoDatePrefix(snapshot?.startDate);
  const snapEnd = extractIsoDatePrefix(snapshot?.endDate);
  if (snapStart) startCandidates.push(snapStart);
  if (snapEnd) endCandidates.push(snapEnd);

  const cfgStart = extractIsoDatePrefix(config?.startDate);
  const cfgEnd = extractIsoDatePrefix(config?.endDate);
  if (cfgStart) startCandidates.push(cfgStart);
  if (cfgEnd) endCandidates.push(cfgEnd);

  if (snapshot?.games && snapshot.games.length > 0) {
    const gameDates = snapshot.games
      .map((g) => extractIsoDatePrefix(g.isoDate))
      .filter((d): d is string => Boolean(d))
      .sort();
    if (gameDates.length > 0) {
      startCandidates.push(gameDates[0]);
      endCandidates.push(gameDates[gameDates.length - 1]);
    }
  }

  // Fallback for legacy cached snapshots without explicit startDate/endDate fields
  if (
    (!snapStart && !cfgStart) ||
    (!snapEnd && !cfgEnd)
  ) {
    const labelBounds = parseDateRangeLabelBounds(
      snapshot?.dateRangeLabel,
      inferFallbackYear(snapshot, nowMs)
    );
    if (labelBounds) {
      startCandidates.push(labelBounds.startDate);
      endCandidates.push(labelBounds.endDate);
    }
  }

  startCandidates.sort();
  endCandidates.sort();

  const startDate = startCandidates[0] ?? null;
  const endDate =
    endCandidates.length > 0
      ? endCandidates[endCandidates.length - 1]
      : startDate;

  return { startDate, endDate, timeZone };
}

/**
 * Evaluates whether a single supported tournament is currently in progress at `nowMs`.
 *
 * Rules:
 * 1. If any game in the snapshot is actively `"live"`, the tournament is in progress.
 * 2. If today (in the tournament's IANA timezone) falls within `[startDate, endDate]`,
 *    the tournament is in progress (keeps scraping between games and before playoff postings).
 * 3. After `endDate` ends, if any game remains uncompleted, a short post-end grace window
 *    (6 hours past local midnight) stays in progress to capture late score entry; otherwise
 *    the tournament is `"completed"` and scraping stops.
 * 4. Before `startDate`, the tournament is `"upcoming"` and scraping is paused until it begins.
 */
export function evaluateTournamentActivity(
  input: {
    scheduleId?: string;
    config?: SupportedTournamentConfig | null;
    snapshot?: TournamentSnapshot | null;
  },
  nowMs: number = Date.now()
): SingleTournamentActivity {
  const scheduleId =
    input.scheduleId ??
    input.config?.scheduleId ??
    input.snapshot?.scheduleId ??
    "";
  const { startDate, endDate, timeZone } = resolveTournamentDateWindow(
    input.snapshot,
    input.config,
    nowMs
  );

  const games = input.snapshot?.games ?? [];
  const hasLiveGame = games.some((g) => g.status === "live");
  if (hasLiveGame) {
    return {
      scheduleId,
      status: "in-progress",
      inProgress: true,
      startDate,
      endDate,
      timeZone,
      startsAtIso: null,
    };
  }

  if (startDate && endDate) {
    const todayLocal = formatIsoDateInTimeZone(nowMs, timeZone);

    if (todayLocal < startDate) {
      const startUtcMs = getStartOfLocalDayUtcMs(startDate, timeZone);
      return {
        scheduleId,
        status: "upcoming",
        inProgress: false,
        startDate,
        endDate,
        timeZone,
        startsAtIso:
          startUtcMs !== null ? new Date(startUtcMs).toISOString() : null,
      };
    }

    if (todayLocal >= startDate && todayLocal <= endDate) {
      return {
        scheduleId,
        status: "in-progress",
        inProgress: true,
        startDate,
        endDate,
        timeZone,
        startsAtIso: null,
      };
    }

    // todayLocal > endDate: check short post-end grace window only if games remain unfinalized
    const hasUncompletedGame = games.some((g) => !isGameCompleted(g));
    if (hasUncompletedGame) {
      const dayAfterEnd = addDaysToIsoDate(endDate, 1);
      const endOfTournamentMs = dayAfterEnd
        ? getStartOfLocalDayUtcMs(dayAfterEnd, timeZone)
        : null;
      if (
        endOfTournamentMs !== null &&
        nowMs < endOfTournamentMs + POST_END_UNFINALIZED_GRACE_HOURS * 3_600_000
      ) {
        return {
          scheduleId,
          status: "in-progress",
          inProgress: true,
          startDate,
          endDate,
          timeZone,
          startsAtIso: null,
        };
      }
    }

    return {
      scheduleId,
      status: "completed",
      inProgress: false,
      startDate,
      endDate,
      timeZone,
      startsAtIso: null,
    };
  }

  return {
    scheduleId,
    status: "unknown",
    inProgress: false,
    startDate,
    endDate,
    timeZone,
    startsAtIso: null,
  };
}

/**
 * Resolves the global + per-tournament scraping and frontend polling policy across all
 * enabled supported tournaments.
 *
 * - When >= 1 supported tournament is in progress:
 *   - Spordle scraping active every 5 minutes (300s) for live tournaments
 *   - User front ends query every 1 minute (60s)
 * - When 0 supported tournaments are in progress:
 *   - Spordle scraping stopped (null interval)
 *   - User front ends query once a day (86400s)
 */
export function resolveTournamentPollingPolicy(params: {
  currentScheduleId: string;
  entries: Array<{
    config: SupportedTournamentConfig;
    snapshot: TournamentSnapshot | null;
  }>;
  nowMs?: number;
}): {
  policy: TournamentPollingPolicy;
  activitiesByScheduleId: Map<string, SingleTournamentActivity>;
} {
  const nowMs = params.nowMs ?? Date.now();
  const activitiesByScheduleId = new Map<string, SingleTournamentActivity>();
  const liveScheduleIds: string[] = [];
  let earliestUpcomingStartMs: number | null = null;

  for (const entry of params.entries) {
    const activity = evaluateTournamentActivity(
      {
        scheduleId: entry.config.scheduleId,
        config: entry.config,
        snapshot: entry.snapshot,
      },
      nowMs
    );
    activitiesByScheduleId.set(entry.config.scheduleId, activity);

    if (activity.inProgress) {
      liveScheduleIds.push(entry.config.scheduleId);
    } else if (activity.status === "upcoming" && activity.startsAtIso) {
      const startMs = Date.parse(activity.startsAtIso);
      if (
        !Number.isNaN(startMs) &&
        startMs > nowMs &&
        (earliestUpcomingStartMs === null || startMs < earliestUpcomingStartMs)
      ) {
        earliestUpcomingStartMs = startMs;
      }
    }
  }

  const hasLiveTournament = liveScheduleIds.length > 0;
  const currentActivity = activitiesByScheduleId.get(params.currentScheduleId);

  const policy: TournamentPollingPolicy = {
    hasLiveTournament,
    isTournamentLive: currentActivity?.inProgress ?? false,
    tournamentStatus: currentActivity?.status ?? "unknown",
    liveScheduleIds,
    scrapingActive: hasLiveTournament,
    scrapeIntervalSeconds: hasLiveTournament ? LIVE_SCRAPE_INTERVAL_SECONDS : null,
    frontendPollIntervalSeconds: hasLiveTournament
      ? LIVE_FRONTEND_POLL_INTERVAL_SECONDS
      : IDLE_FRONTEND_POLL_INTERVAL_SECONDS,
    nextTournamentStartAt:
      earliestUpcomingStartMs !== null
        ? new Date(earliestUpcomingStartMs).toISOString()
        : null,
  };

  return { policy, activitiesByScheduleId };
}

/**
 * Computes the next client-side poll delay in milliseconds from a `TournamentPollingPolicy`.
 *
 * - Live tournament in progress: 60,000 ms (1 minute)
 * - No live tournament in progress: 86,400,000 ms (once a day), clamping earlier only
 *   if an upcoming supported tournament is scheduled to begin within the next 24 hours
 *   so an already-open tab transitions seamlessly into 1-minute live polling at start time.
 */
export function computeNextClientPollDelayMs(
  policy: TournamentPollingPolicy,
  nowMs: number = Date.now()
): number {
  const baseMs = Math.max(
    MIN_CLIENT_POLL_DELAY_MS,
    policy.frontendPollIntervalSeconds * 1000
  );

  if (policy.hasLiveTournament || !policy.nextTournamentStartAt) {
    return baseMs;
  }

  const nextStartMs = Date.parse(policy.nextTournamentStartAt);
  if (Number.isNaN(nextStartMs)) {
    return baseMs;
  }

  const untilStartMs = nextStartMs - nowMs + TRANSITION_WAKEUP_BUFFER_MS;
  if (untilStartMs > 0 && untilStartMs < baseMs) {
    return Math.max(MIN_CLIENT_POLL_DELAY_MS, untilStartMs);
  }

  return baseMs;
}
