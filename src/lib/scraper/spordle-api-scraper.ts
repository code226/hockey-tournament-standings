import { z } from "zod";
import { applyTournamentLogoMetadata } from "@/lib/branding/logos";
import {
  buildPcahaScheduleUrl,
  DEFAULT_POLLING_INTERVAL_SECONDS,
  getTournamentConfig,
  parsePcahaScheduleId,
} from "@/lib/config/tournaments";
import { getRuleSetForSchedule } from "@/lib/rules/presets";
import {
  DEFAULT_TIMEZONE,
  formatDateRangeLabel,
  formatLocalTimeLabel,
  formatPimPerGp,
  formatShortDateLabel,
  inferGroupsFromGames,
  isPlayoffLabel,
} from "@/lib/scraper/schedule-helpers";
import { sortGamePlayerStats } from "@/lib/engine/player-stats";
import type {
  GameStatus,
  PeriodScore,
  PlayerGameStat,
  PlayerPenaltyEvent,
  ScoringEvent,
  ScrapedGame,
  ScrapedTeamStanding,
  TeamGamePenaltySummary,
  TournamentGroup,
  TournamentRuleSet,
  TournamentSnapshot,
} from "@/lib/types";

export const SPORDLE_API_BASE_URL = "https://api.play.spordle.com/api";
export const SPORDLE_PUB_API_BASE_URL = "https://pub-api.play.spordle.com/api/sp";

const DEFAULT_PAGE_LIMIT = 50;
const MAX_PAGES = 40;
const DEFAULT_CONCURRENCY = 4;
const DEFAULT_TIMEOUT_MS = 15_000;

/* ---------- Zod Schemas ---------- */

const SpordleSportsmanshipPimSchema = z
  .object({
    totalPim: z.number().nullable().optional(),
    regularTimePim: z.number().nullable().optional(),
  })
  .passthrough();

const SpordleTeamStatSchema = z
  .object({
    gameId: z.number(),
    teamId: z.number(),
    pim: z.number().nullable().optional(),
    points: z.number().nullable().optional(),
    goalFor: z.number().nullable().optional(),
    goalAgainst: z.number().nullable().optional(),
    gameResult: z.string().nullable().optional(),
    winLossType: z.string().nullable().optional(),
    sportsmanship: z.number().nullable().optional(),
    sportsmanshipPim: SpordleSportsmanshipPimSchema.nullable().optional(),
    penaltyOccurrences: z.number().nullable().optional(),
  })
  .passthrough();

const SpordleVenueSchema = z
  .object({
    id: z.string().optional(),
    name: z.string().nullable().optional(),
    address: z.string().nullable().optional(),
    city: z.string().nullable().optional(),
    region: z.string().nullable().optional(),
  })
  .passthrough();

const SpordleSurfaceSchema = z
  .object({
    id: z.number().optional(),
    name: z.string().nullable().optional(),
    alias: z.string().nullable().optional(),
    timezone: z.string().nullable().optional(),
    venue: SpordleVenueSchema.nullable().optional(),
  })
  .passthrough();

const SpordleScheduleSchema = z
  .object({
    id: z.number().optional(),
    name: z.string().nullable().optional(),
    type: z.string().nullable().optional(),
    division: z.string().nullable().optional(),
    category: z.string().nullable().optional(),
    startDate: z.string().nullable().optional(),
    endDate: z.string().nullable().optional(),
    seasonId: z.string().nullable().optional(),
    officeId: z.number().nullable().optional(),
  })
  .passthrough();

const SpordleGroupSchema = z
  .object({
    id: z.union([z.number(), z.string()]).optional(),
    name: z.string().nullable().optional(),
  })
  .passthrough();

export const SpordleGameListItemSchema = z
  .object({
    id: z.number(),
    number: z.string().nullable().optional(),
    date: z.string(),
    startTime: z.string().nullable().optional(),
    endTime: z.string().nullable().optional(),
    timezone: z.string().nullable().optional(),
    division: z.string().nullable().optional(),
    category: z.string().nullable().optional(),
    seasonId: z.string().nullable().optional(),
    scheduleId: z.number(),
    groupId: z.union([z.number(), z.string()]).nullable().optional(),
    homeTeamId: z.number().nullable().optional(),
    awayTeamId: z.number().nullable().optional(),
    status: z.string().nullable().optional(),
    comments: z.string().nullable().optional(),
    isApproved: z.boolean().nullable().optional(),
    isCertified: z.boolean().nullable().optional(),
    updatedAt: z.string().nullable().optional(),
    surface: SpordleSurfaceSchema.nullable().optional(),
    schedule: SpordleScheduleSchema.nullable().optional(),
    group: SpordleGroupSchema.nullable().optional(),
    teamStats: z.array(SpordleTeamStatSchema).optional().default([]),
  })
  .passthrough();

const SpordleGamesResponseSchema = z.array(SpordleGameListItemSchema);

const SpordleTeamInfoSchema = z
  .object({
    id: z.number(),
    name: z.string(),
    shortName: z.string().nullable().optional(),
    logoUrl: z.string().nullable().optional(),
    homeColor: z.string().nullable().optional(),
    awayColor: z.string().nullable().optional(),
    HCRId: z.string().nullable().optional(),
  })
  .passthrough();

export const SpordleGameDetailSchema = z
  .object({
    id: z.number(),
    number: z.string().nullable().optional(),
    date: z.string().optional(),
    startTime: z.string().nullable().optional(),
    endTime: z.string().nullable().optional(),
    timezone: z.string().nullable().optional(),
    homeTeamId: z.number().nullable().optional(),
    awayTeamId: z.number().nullable().optional(),
    homeTeam: SpordleTeamInfoSchema.nullable().optional(),
    awayTeam: SpordleTeamInfoSchema.nullable().optional(),
    teamStats: z.array(SpordleTeamStatSchema).optional(),
    isLive: z.boolean().optional(),
    score: z.record(z.string(), z.number().nullable()).nullable().optional(),
    documents: z.array(z.unknown()).optional(),
  })
  .passthrough();

export const SpordleBoxscoreGameTimeSchema = z
  .object({
    period: z.union([z.string(), z.number()]).nullable().optional(),
    minutes: z.number().nullable().optional(),
    seconds: z.number().nullable().optional(),
    periodOT: z.number().nullable().optional(),
    elapsedMinutes: z.number().nullable().optional(),
    elapsedSeconds: z.number().nullable().optional(),
  })
  .passthrough();

export const SpordleBoxscoreParticipantSchema = z
  .object({
    participantId: z.union([z.number(), z.string()]).nullable().optional(),
    number: z.union([z.number(), z.string()]).nullable().optional(),
    fullName: z.string().nullable().optional(),
    isAffiliate: z.boolean().nullable().optional(),
  })
  .passthrough();

export const SpordleBoxscoreGoalSchema = z
  .object({
    gameTime: SpordleBoxscoreGameTimeSchema.nullable().optional(),
    teamId: z.number(),
    participant: SpordleBoxscoreParticipantSchema.nullable().optional(),
    assists: z.array(SpordleBoxscoreParticipantSchema).optional().default([]),
    isPowerplay: z.boolean().nullable().optional(),
    isShorthanded: z.boolean().nullable().optional(),
    isEmptyNet: z.boolean().nullable().optional(),
    isPenaltyShot: z.boolean().nullable().optional(),
    isOwnGoal: z.boolean().nullable().optional(),
  })
  .passthrough();

export const SpordleBoxscorePenaltyDurationSchema = z
  .object({
    name: z.string().nullable().optional(),
    description: z.string().nullable().optional(),
  })
  .passthrough();

export const SpordleBoxscorePenaltySchema = z
  .object({
    gameTime: SpordleBoxscoreGameTimeSchema.nullable().optional(),
    teamId: z.number(),
    infraction: z.string().nullable().optional(),
    duration: SpordleBoxscorePenaltyDurationSchema.nullable().optional(),
    participant: SpordleBoxscoreParticipantSchema.nullable().optional(),
    isBenchPenalty: z.boolean().nullable().optional(),
    code: z.string().nullable().optional(),
  })
  .passthrough();

export const SpordleGameBoxscoreSchema = z
  .object({
    gameNumber: z.string().nullable().optional(),
    teams: z.array(z.unknown()).optional().default([]),
    goals: z.array(SpordleBoxscoreGoalSchema).optional().default([]),
    shootout: z.array(z.unknown()).optional().default([]),
    penalties: z.array(SpordleBoxscorePenaltySchema).optional().default([]),
  })
  .passthrough();

type SpordleGameListItem = z.infer<typeof SpordleGameListItemSchema>;
type SpordleGameDetail = z.infer<typeof SpordleGameDetailSchema>;
type SpordleTeamStat = z.infer<typeof SpordleTeamStatSchema>;
export type SpordleGameBoxscore = z.infer<typeof SpordleGameBoxscoreSchema>;
type SpordleBoxscoreParticipant = z.infer<typeof SpordleBoxscoreParticipantSchema>;

/* ---------- Options & Internal Helpers ---------- */

export interface SpordleScraperOptions {
  apiKey?: string;
  pubApiKey?: string;
  groupNames?: string[];
  explicitGroups?: TournamentGroup[];
  ruleSet?: TournamentRuleSet;
  pollingIntervalSeconds?: number;
  previousSnapshot?: TournamentSnapshot | null;
  includeBoxscores?: boolean;
  dates?: string[];
  pageLimit?: number;
  concurrency?: number;
  timeoutMs?: number;
  now?: Date;
  fetchImpl?: typeof fetch;
}

interface CachedTeamMeta {
  teamName: string;
  logoUrl?: string;
  hydratedFromApi: boolean;
}

function getRequiredCredentials(options?: SpordleScraperOptions): {
  apiKey: string;
  pubApiKey: string;
} {
  const apiKey = (options?.apiKey ?? process.env.SPORDLE_API_KEY ?? "").trim();
  const pubApiKey = (
    options?.pubApiKey ??
    process.env.SPORDLE_PUB_API_KEY ??
    ""
  ).trim();

  if (!apiKey) {
    throw new Error(
      "Missing required server environment variable SPORDLE_API_KEY for Spordle Play API."
    );
  }
  if (!pubApiKey) {
    throw new Error(
      "Missing required server environment variable SPORDLE_PUB_API_KEY for Spordle Public Game API."
    );
  }
  return { apiKey, pubApiKey };
}

function formatVenueAndRink(surface: SpordleGameListItem["surface"]): {
  venue: string;
  rink: string;
} {
  const venue = surface?.venue?.name?.trim() || "Tournament Arena";
  const rawName = surface?.name?.trim() || "";
  const rawAlias = surface?.alias?.trim() || "";

  let rink = "Rink 1";
  if (rawName) {
    const base = /^\d+$/.test(rawName) ? `Rink ${rawName}` : rawName;
    rink = rawAlias && rawAlias.toLowerCase() !== rawName.toLowerCase()
      ? `${base} (${rawAlias})`
      : base;
  } else if (rawAlias) {
    rink = rawAlias;
  }

  return { venue, rink };
}

function buildPenaltySummary(
  stat: SpordleTeamStat,
  ruleSet: TournamentRuleSet
): TeamGamePenaltySummary {
  const pim = stat.pim ?? 0;
  const regularTimePim = stat.sportsmanshipPim?.regularTimePim ?? undefined;
  const penaltyOccurrences = stat.penaltyOccurrences ?? undefined;
  const sportsmanshipAwarded =
    typeof stat.sportsmanship === "number" ? stat.sportsmanship : undefined;

  const pimChecked = regularTimePim ?? pim;
  const hasDisqualifyingPenalty =
    sportsmanshipAwarded === 0 && pimChecked <= ruleSet.sportsmanship.maxPim;

  return {
    pim,
    regularTimePim,
    penaltyOccurrences,
    sportsmanshipAwarded,
    hasDisqualifyingPenalty,
    disqualifyingNote: hasDisqualifyingPenalty
      ? "Disqualifying penalty (0 SP per Spordle)"
      : undefined,
  };
}

function isGameInActiveWindow(
  game: SpordleGameListItem,
  nowMs: number,
  previouslyLive: boolean
): boolean {
  if (previouslyLive) return true;
  if (!game.startTime) return false;
  const startMs = Date.parse(game.startTime);
  if (Number.isNaN(startMs)) return false;
  const endMs = game.endTime
    ? Date.parse(game.endTime)
    : startMs + 90 * 60 * 1000;
  const windowStart = startMs - 15 * 60 * 1000;
  const windowEnd = (Number.isNaN(endMs) ? startMs + 90 * 60 * 1000 : endMs) + 90 * 60 * 1000;
  return nowMs >= windowStart && nowMs <= windowEnd;
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIndex < items.length) {
      const idx = nextIndex++;
      results[idx] = await worker(items[idx]);
    }
  });

  await Promise.all(runners);
  return results;
}

/**
 * Selects a minimal covering set of Spordle games to hydrate via pub-api
 * so every uncached team ID is resolved with as few HTTP calls as possible,
 * plus any active-window / live games.
 */
function selectGamesToHydrate(
  games: SpordleGameListItem[],
  teamMetaById: Map<string, CachedTeamMeta>,
  previousLiveGameIds: Set<number>,
  nowMs: number
): SpordleGameListItem[] {
  const selectedIds = new Set<number>();
  const uncachedTeamIds = new Set<string>();

  for (const g of games) {
    if (g.homeTeamId != null) {
      const hid = String(g.homeTeamId);
      const cached = teamMetaById.get(hid);
      if (!cached || !cached.hydratedFromApi) {
        uncachedTeamIds.add(hid);
      }
    }
    if (g.awayTeamId != null) {
      const aid = String(g.awayTeamId);
      const cached = teamMetaById.get(aid);
      if (!cached || !cached.hydratedFromApi) {
        uncachedTeamIds.add(aid);
      }
    }

    const hasFinalStats =
      g.homeTeamId != null &&
      g.awayTeamId != null &&
      g.teamStats.some((s) => s.teamId === g.homeTeamId && s.goalFor != null) &&
      g.teamStats.some((s) => s.teamId === g.awayTeamId && s.goalFor != null);

    if (
      !hasFinalStats &&
      isGameInActiveWindow(g, nowMs, previousLiveGameIds.has(g.id))
    ) {
      selectedIds.add(g.id);
    }
  }

  // Mark teams already covered by active-window selections
  for (const g of games) {
    if (!selectedIds.has(g.id)) continue;
    if (g.homeTeamId != null) uncachedTeamIds.delete(String(g.homeTeamId));
    if (g.awayTeamId != null) uncachedTeamIds.delete(String(g.awayTeamId));
  }

  // Greedy set cover: prefer games covering 2 uncached teams first, then 1
  while (uncachedTeamIds.size > 0) {
    let bestGame: SpordleGameListItem | null = null;
    let bestGain = 0;

    for (const g of games) {
      if (selectedIds.has(g.id)) continue;
      let gain = 0;
      if (g.homeTeamId != null && uncachedTeamIds.has(String(g.homeTeamId))) {
        gain += 1;
      }
      if (
        g.awayTeamId != null &&
        g.awayTeamId !== g.homeTeamId &&
        uncachedTeamIds.has(String(g.awayTeamId))
      ) {
        gain += 1;
      }
      if (gain > bestGain) {
        bestGain = gain;
        bestGame = g;
        if (bestGain === 2) break;
      }
    }

    if (!bestGame || bestGain === 0) break;
    selectedIds.add(bestGame.id);
    if (bestGame.homeTeamId != null) {
      uncachedTeamIds.delete(String(bestGame.homeTeamId));
    }
    if (bestGame.awayTeamId != null) {
      uncachedTeamIds.delete(String(bestGame.awayTeamId));
    }
  }

  return games.filter((g) => selectedIds.has(g.id));
}

async function fetchScheduleGamesPage(params: {
  scheduleId: string;
  dateIso?: string;
  limit: number;
  skip: number;
  apiKey: string;
  timeoutMs: number;
  fetchImpl: typeof fetch;
}): Promise<{ ok: boolean; status: number; data?: SpordleGameListItem[]; errorText?: string }> {
  const where = params.dateIso
    ? {
        and: [
          { scheduleId: params.scheduleId },
          { date: `${params.dateIso}T00:00:00.000Z` },
        ],
      }
    : { scheduleId: params.scheduleId };

  const filter = {
    where,
    include: ["surface", "schedule", "group", "teamStats"],
    order: ["startTime ASC", "id DESC"],
    limit: params.limit,
    skip: params.skip,
  };

  const url = `${SPORDLE_API_BASE_URL}/games?filter=${encodeURIComponent(
    JSON.stringify(filter)
  )}`;

  const res = await params.fetchImpl(url, {
    method: "GET",
    headers: {
      accept: "*/*",
      authorization: `API-Key ${params.apiKey}`,
      "content-type": "application/json",
      origin: "https://games.pcaha.ca",
      referer: "https://games.pcaha.ca/",
    },
    signal: AbortSignal.timeout(params.timeoutMs),
  });

  if (!res.ok) {
    const errorText = await res.text().catch(() => res.statusText);
    return { ok: false, status: res.status, errorText };
  }

  const json = await res.json();
  const parsed = SpordleGamesResponseSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error(
      `Spordle /api/games schema validation failed for schedule ${params.scheduleId}: ${parsed.error.message}`
    );
  }
  return { ok: true, status: res.status, data: parsed.data };
}

async function fetchAllScheduleGames(params: {
  scheduleId: string;
  dates?: string[];
  pageLimit: number;
  apiKey: string;
  timeoutMs: number;
  fetchImpl: typeof fetch;
}): Promise<SpordleGameListItem[]> {
  const byId = new Map<number, SpordleGameListItem>();

  const paginate = async (dateIso?: string): Promise<boolean> => {
    let skip = 0;
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await fetchScheduleGamesPage({
        scheduleId: params.scheduleId,
        dateIso,
        limit: params.pageLimit,
        skip,
        apiKey: params.apiKey,
        timeoutMs: params.timeoutMs,
        fetchImpl: params.fetchImpl,
      });

      if (!res.ok) {
        if (
          !dateIso &&
          page === 0 &&
          res.status === 400 &&
          params.dates &&
          params.dates.length > 0
        ) {
          return false;
        }
        throw new Error(
          `Spordle /api/games failed (HTTP ${res.status}) for schedule ${params.scheduleId}: ${res.errorText ?? "Unknown error"}`
        );
      }

      const items = res.data ?? [];
      for (const item of items) {
        byId.set(item.id, item);
      }

      if (items.length < params.pageLimit) {
        break;
      }
      skip += params.pageLimit;
    }
    return true;
  };

  const succeededUnfiltered = await paginate(undefined);
  if (!succeededUnfiltered && params.dates && params.dates.length > 0) {
    for (const dateIso of params.dates) {
      await paginate(dateIso);
    }
  }

  return Array.from(byId.values());
}

async function fetchGameDetail(params: {
  spordleGameId: number;
  pubApiKey: string;
  timeoutMs: number;
  fetchImpl: typeof fetch;
}): Promise<SpordleGameDetail> {
  const filter = {
    include: [
      "teamStats",
      "surface",
      "schedule",
      { awayTeam: ["category"] },
      { homeTeam: ["category"] },
      "category",
      "externalProviders",
      {
        relation: "documents",
        scope: { where: { type: "Scoresheet" } },
      },
    ],
  };

  const url = `${SPORDLE_PUB_API_BASE_URL}/games/${params.spordleGameId}?filter=${encodeURIComponent(
    JSON.stringify(filter)
  )}`;

  const res = await params.fetchImpl(url, {
    method: "GET",
    headers: {
      accept: "application/json, text/plain, */*",
      "accept-language": "en-CA,en;q=0.9",
      authorization: `API-Key ${params.pubApiKey}`,
      origin: "https://page.spordle.com",
      referer: "https://page.spordle.com/",
      "x-page-type": "LEAGUE",
    },
    signal: AbortSignal.timeout(params.timeoutMs),
  });

  if (!res.ok) {
    const errorText = await res.text().catch(() => res.statusText);
    throw new Error(
      `Spordle pub-api game detail failed (HTTP ${res.status}) for game ${params.spordleGameId}: ${errorText}`
    );
  }

  const json = await res.json();
  const parsed = SpordleGameDetailSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error(
      `Spordle pub-api schema validation failed for game ${params.spordleGameId}: ${parsed.error.message}`
    );
  }
  return parsed.data;
}

/**
 * Resolves a Spordle /boxscore penalty duration object to official Hockey Canada / PCAHA PIM.
 * Parses explicit minute counts from duration.description first (e.g. "5 min", "10 min"),
 * then maps standard duration names (verified against Spordle teamStats[].pim).
 */
export function resolveSpordlePenaltyMinutes(
  duration?: { name?: string | null; description?: string | null } | null
): number {
  const desc = duration?.description?.trim() ?? "";
  const explicitMatch = desc.match(/(\d+)\s*min/i);
  if (explicitMatch) {
    const mins = parseInt(explicitMatch[1], 10);
    if (!Number.isNaN(mins) && mins > 0) return mins;
  }

  const name = (duration?.name ?? "").trim().toLowerCase();
  if (name.includes("double minor")) return 4;
  if (name.includes("gross misconduct") || name.includes("game misconduct") || name.includes("misconduct")) {
    return 10;
  }
  if (name.includes("major") || name.includes("match")) return 5;
  if (name.includes("minor")) return 2;
  return 2;
}

/**
 * Formats ALL-CAPS Spordle full names ("BRANDON AKIRA WONG") into readable Title Case
 * while preserving hyphenated and apostrophe names.
 */
export function formatSpordlePlayerName(
  fullName?: string | null
): string | undefined {
  const trimmed = fullName?.trim();
  if (!trimmed) return undefined;
  const isAllUpper = trimmed === trimmed.toUpperCase() && /[A-Z]/.test(trimmed);
  if (!isAllUpper) return trimmed;

  return trimmed
    .toLowerCase()
    .replace(/(^|[\s\-'])([a-z])/g, (_, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`);
}

export function formatBoxscorePeriodLabel(
  period?: string | number | null,
  periodOT?: number | null
): string {
  const raw = String(period ?? "").trim().toUpperCase();
  if (!raw) return "";
  if (raw === "1") return "1st";
  if (raw === "2") return "2nd";
  if (raw === "3") return "3rd";
  if (raw === "OT") {
    return periodOT && periodOT > 1 ? `${periodOT}OT` : "OT";
  }
  return raw;
}

export function formatBoxscoreClock(
  minutes?: number | null,
  seconds?: number | null
): string {
  if (minutes == null || seconds == null) return "";
  const mm = String(Math.max(0, Math.floor(minutes))).padStart(2, "0");
  const ss = String(Math.max(0, Math.floor(seconds))).padStart(2, "0");
  return `${mm}:${ss}`;
}

function periodSortOrder(period?: string | number | null, periodOT?: number | null): number {
  const raw = String(period ?? "").trim().toUpperCase();
  if (raw === "1") return 1;
  if (raw === "2") return 2;
  if (raw === "3") return 3;
  if (raw === "OT") return 10 + (periodOT ?? 1);
  if (raw === "SO") return 50;
  const num = parseInt(raw, 10);
  return Number.isNaN(num) ? 99 : num;
}

function gameTimeSortOrder(
  gt?: {
    period?: string | number | null;
    periodOT?: number | null;
    elapsedMinutes?: number | null;
    elapsedSeconds?: number | null;
    minutes?: number | null;
    seconds?: number | null;
  } | null
): number {
  const pOrder = periodSortOrder(gt?.period, gt?.periodOT) * 100_000;
  if (gt?.elapsedMinutes != null && gt?.elapsedSeconds != null) {
    return pOrder + gt.elapsedMinutes * 60 + gt.elapsedSeconds;
  }
  if (gt?.minutes != null && gt?.seconds != null) {
    // Remaining clock counts down within a period
    return pOrder + (1800 - (gt.minutes * 60 + gt.seconds));
  }
  return pOrder;
}

export interface MappedGameBoxscore {
  homePlayerStats?: PlayerGameStat[];
  awayPlayerStats?: PlayerGameStat[];
  periodScores?: PeriodScore[];
  scoring?: ScoringEvent[];
}

/**
 * Pure mapper converting a Spordle /api/sp/games/{id}/boxscore payload into
 * per-team PlayerGameStat[], PeriodScore[], and ScoringEvent[].
 */
export function mapSpordleGameBoxscore(
  boxscore: SpordleGameBoxscore,
  homeTeamId: string,
  awayTeamId: string,
  teamNames?: { homeTeamName?: string; awayTeamName?: string }
): MappedGameBoxscore {
  const hasGoals = boxscore.goals.length > 0;
  const hasPenalties = boxscore.penalties.length > 0;
  if (!hasGoals && !hasPenalties) {
    return {};
  }

  const byTeam = new Map<string, Map<string, PlayerGameStat>>();
  byTeam.set(homeTeamId, new Map());
  byTeam.set(awayTeamId, new Map());

  const ensurePlayer = (
    teamId: string,
    participant: SpordleBoxscoreParticipant | null | undefined,
    isBench: boolean
  ): PlayerGameStat | null => {
    const teamMap = byTeam.get(teamId);
    if (!teamMap) return null;

    if (isBench || !participant) {
      const benchKey = "bench";
      let benchRow = teamMap.get(benchKey);
      if (!benchRow) {
        benchRow = {
          jerseyNumber: "",
          playerName: "Team Bench",
          isBench: true,
          goals: 0,
          assists: 0,
          points: 0,
          pim: 0,
          penalties: [],
        };
        teamMap.set(benchKey, benchRow);
      }
      return benchRow;
    }

    const playerId =
      participant.participantId != null ? String(participant.participantId) : undefined;
    const jerseyNumber =
      participant.number != null ? String(participant.number).trim() : "";
    const playerName = formatSpordlePlayerName(participant.fullName);

    const key = playerId
      ? `id:${playerId}`
      : jerseyNumber
        ? `jersey:${jerseyNumber.toLowerCase()}`
        : `name:${(playerName ?? "unknown").toLowerCase()}`;

    let row = teamMap.get(key);
    if (!row) {
      row = {
        playerId,
        jerseyNumber,
        playerName,
        goals: 0,
        assists: 0,
        points: 0,
        pim: 0,
        penalties: [],
      };
      teamMap.set(key, row);
    } else {
      if (!row.jerseyNumber && jerseyNumber) row.jerseyNumber = jerseyNumber;
      if (!row.playerName && playerName) row.playerName = playerName;
    }
    return row;
  };

  // Sort goals chronologically for scoring log and period tallying
  const sortedGoals = [...boxscore.goals].sort(
    (a, b) => gameTimeSortOrder(a.gameTime) - gameTimeSortOrder(b.gameTime)
  );

  const periodBuckets = new Map<string, { order: number; home: number; away: number }>();
  for (const p of ["1", "2", "3"]) {
    periodBuckets.set(p, { order: periodSortOrder(p), home: 0, away: 0 });
  }

  const scoringEvents: ScoringEvent[] = [];

  for (const goal of sortedGoals) {
    const tid = String(goal.teamId);
    const isHome = tid === homeTeamId;
    const isAway = tid === awayTeamId;
    if (!isHome && !isAway) continue;

    // Period tally
    const rawPeriod = String(goal.gameTime?.period ?? "").trim().toUpperCase();
    const bucketKey =
      rawPeriod === "OT"
        ? goal.gameTime?.periodOT && goal.gameTime.periodOT > 1
          ? `${goal.gameTime.periodOT}OT`
          : "OT"
        : rawPeriod || "1";
    let bucket = periodBuckets.get(bucketKey);
    if (!bucket) {
      bucket = {
        order: periodSortOrder(goal.gameTime?.period, goal.gameTime?.periodOT),
        home: 0,
        away: 0,
      };
      periodBuckets.set(bucketKey, bucket);
    }
    if (isHome) bucket.home += 1;
    else bucket.away += 1;

    // Player goal & assists
    if (!goal.isOwnGoal && goal.participant) {
      const scorer = ensurePlayer(tid, goal.participant, false);
      if (scorer) {
        scorer.goals += 1;
        scorer.points = scorer.goals + scorer.assists;
      }
      for (const assist of goal.assists ?? []) {
        const assister = ensurePlayer(tid, assist, false);
        if (assister) {
          assister.assists += 1;
          assister.points = assister.goals + assister.assists;
        }
      }
    }

    const scorerLabel = goal.participant
      ? goal.participant.number != null
        ? `#${goal.participant.number}`
        : formatSpordlePlayerName(goal.participant.fullName) ?? "Goal"
      : "Goal";
    const assistLabels = (goal.assists ?? [])
      .map((a) =>
        a.number != null
          ? `#${a.number}`
          : formatSpordlePlayerName(a.fullName) ?? ""
      )
      .filter(Boolean);

    scoringEvents.push({
      period: formatBoxscorePeriodLabel(goal.gameTime?.period, goal.gameTime?.periodOT),
      time: formatBoxscoreClock(goal.gameTime?.minutes, goal.gameTime?.seconds),
      teamName: isHome
        ? teamNames?.homeTeamName ?? homeTeamId
        : teamNames?.awayTeamName ?? awayTeamId,
      scorerJersey: scorerLabel,
      assists: assistLabels,
    });
  }

  // Sort penalties chronologically
  const sortedPenalties = [...boxscore.penalties].sort(
    (a, b) => gameTimeSortOrder(a.gameTime) - gameTimeSortOrder(b.gameTime)
  );

  for (const pen of sortedPenalties) {
    const tid = String(pen.teamId);
    if (tid !== homeTeamId && tid !== awayTeamId) continue;

    const isBench = Boolean(pen.isBenchPenalty) || !pen.participant;
    const row = ensurePlayer(tid, pen.participant, isBench);
    if (!row) continue;

    const minutes = resolveSpordlePenaltyMinutes(pen.duration);
    const event: PlayerPenaltyEvent = {
      period: formatBoxscorePeriodLabel(pen.gameTime?.period, pen.gameTime?.periodOT),
      time: formatBoxscoreClock(pen.gameTime?.minutes, pen.gameTime?.seconds),
      infraction: pen.infraction?.trim() || "Penalty",
      durationLabel: pen.duration?.name?.trim() || undefined,
      minutes,
    };

    row.pim += minutes;
    row.penalties = [...(row.penalties ?? []), event];
  }

  const cleanPlayers = (teamId: string): PlayerGameStat[] | undefined => {
    const rows = Array.from(byTeam.get(teamId)?.values() ?? []).map((r) => ({
      ...r,
      points: r.goals + r.assists,
      penalties: r.penalties && r.penalties.length > 0 ? r.penalties : undefined,
    }));
    if (rows.length === 0) return undefined;
    return sortGamePlayerStats(rows);
  };

  const periodScores: PeriodScore[] | undefined = hasGoals
    ? Array.from(periodBuckets.entries())
        .sort((a, b) => a[1].order - b[1].order)
        .map(([period, totals]) => ({
          period,
          home: totals.home,
          away: totals.away,
        }))
    : undefined;

  return {
    homePlayerStats: cleanPlayers(homeTeamId),
    awayPlayerStats: cleanPlayers(awayTeamId),
    periodScores,
    scoring: scoringEvents.length > 0 ? scoringEvents : undefined,
  };
}

export async function fetchGameBoxscore(params: {
  spordleGameId: number;
  pubApiKey: string;
  timeoutMs: number;
  fetchImpl: typeof fetch;
}): Promise<SpordleGameBoxscore | null> {
  const url = `${SPORDLE_PUB_API_BASE_URL}/games/${params.spordleGameId}/boxscore`;

  try {
    const res = await params.fetchImpl(url, {
      method: "GET",
      headers: {
        accept: "application/json, text/plain, */*",
        "accept-language": "en-CA,en;q=0.9",
        authorization: `API-Key ${params.pubApiKey}`,
        origin: "https://page.spordle.com",
        referer: "https://page.spordle.com/",
        "x-page-type": "LEAGUE",
      },
      signal: AbortSignal.timeout(params.timeoutMs),
    });

    if (!res.ok) {
      return null;
    }

    const json = await res.json();
    const parsed = SpordleGameBoxscoreSchema.safeParse(json);
    if (!parsed.success) {
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

function aggregateStandingsFromGames(
  rawGames: SpordleGameListItem[],
  mappedGames: ScrapedGame[],
  teamMetaById: Map<string, CachedTeamMeta>
): ScrapedTeamStanding[] {
  const acc = new Map<
    string,
    {
      teamId: string;
      teamName: string;
      logoUrl?: string;
      gp: number;
      w: number;
      rw: number;
      otw: number;
      sow: number;
      t: number;
      l: number;
      rl: number;
      otl: number;
      sol: number;
      sp: number;
      hasSp: boolean;
      pts: number;
      gf: number;
      ga: number;
      pim: number;
    }
  >();

  const ensureTeam = (teamId: string, fallbackName?: string, logoUrl?: string) => {
    let row = acc.get(teamId);
    if (!row) {
      const meta = teamMetaById.get(teamId);
      row = {
        teamId,
        teamName: meta?.teamName || fallbackName || `Team ${teamId}`,
        logoUrl: meta?.logoUrl ?? logoUrl,
        gp: 0,
        w: 0,
        rw: 0,
        otw: 0,
        sow: 0,
        t: 0,
        l: 0,
        rl: 0,
        otl: 0,
        sol: 0,
        sp: 0,
        hasSp: false,
        pts: 0,
        gf: 0,
        ga: 0,
        pim: 0,
      };
      acc.set(teamId, row);
    }
    return row;
  };

  for (const g of mappedGames) {
    ensureTeam(g.homeTeamId, g.homeTeamName, g.homeLogoUrl);
    ensureTeam(g.awayTeamId, g.awayTeamName, g.awayLogoUrl);
  }

  for (const g of rawGames) {
    if (!g.teamStats || g.teamStats.length === 0) continue;
    for (const st of g.teamStats) {
      if (st.goalFor == null || st.goalAgainst == null) continue;
      const tid = String(st.teamId);
      const row = ensureTeam(tid);
      row.gp += 1;
      row.gf += st.goalFor;
      row.ga += st.goalAgainst;
      row.pim += st.pim ?? 0;

      const result = (st.gameResult ?? "").toLowerCase();
      const wlType = (st.winLossType ?? "regulation").toLowerCase();

      if (result === "win" || (!result && st.goalFor > st.goalAgainst)) {
        row.w += 1;
        if (wlType === "shootout") row.sow += 1;
        else if (wlType === "overtime") row.otw += 1;
        else row.rw += 1;
      } else if (result === "loss" || (!result && st.goalFor < st.goalAgainst)) {
        row.l += 1;
        if (wlType === "shootout") row.sol += 1;
        else if (wlType === "overtime") row.otl += 1;
        else row.rl += 1;
      } else {
        row.t += 1;
      }

      if (typeof st.sportsmanship === "number") {
        row.sp += st.sportsmanship;
        row.hasSp = true;
      }

      row.pts +=
        (st.points ?? 0) +
        (typeof st.sportsmanship === "number" ? st.sportsmanship : 0);
    }
  }

  return Array.from(acc.values())
    .map((r) => ({
      teamId: r.teamId,
      teamName: r.teamName,
      logoUrl: r.logoUrl,
      gp: r.gp,
      w: r.w,
      rw: r.rw,
      otw: r.otw,
      sow: r.sow,
      t: r.t,
      l: r.l,
      rl: r.rl,
      otl: r.otl,
      sol: r.sol,
      sp: r.hasSp ? r.sp : null,
      pts: r.pts,
      gf: r.gf,
      ga: r.ga,
      diff: r.gf - r.ga,
      pim: r.pim,
      pimPerGp: formatPimPerGp(r.pim, r.gp),
    }))
    .sort((a, b) => {
      if (b.pts !== a.pts) return b.pts - a.pts;
      if (b.w !== a.w) return b.w - a.w;
      if (b.diff !== a.diff) return b.diff - a.diff;
      return a.teamName.localeCompare(b.teamName);
    });
}

function deriveGroupsFromSpordleGames(
  rawGames: SpordleGameListItem[],
  teams: ScrapedTeamStanding[],
  mappedGames: ScrapedGame[],
  fallbackGroupNames: string[],
  explicitGroups?: TournamentGroup[]
): TournamentGroup[] {
  if (explicitGroups && explicitGroups.length > 0) {
    return explicitGroups;
  }

  const spordleGroupMap = new Map<string, { name: string; teamIds: Set<string> }>();
  for (const g of rawGames) {
    if (isPlayoffLabel(g.comments)) continue;
    if (g.groupId == null) continue;
    const gid = String(g.groupId);
    const gName = g.group?.name?.trim() || `Group ${gid}`;
    let entry = spordleGroupMap.get(gid);
    if (!entry) {
      entry = { name: gName, teamIds: new Set() };
      spordleGroupMap.set(gid, entry);
    }
    if (g.homeTeamId != null) entry.teamIds.add(String(g.homeTeamId));
    if (g.awayTeamId != null) entry.teamIds.add(String(g.awayTeamId));
  }

  if (spordleGroupMap.size > 0) {
    return Array.from(spordleGroupMap.entries())
      .map(([gid, { name, teamIds }]) => ({
        id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-") || `group-${gid}`,
        name,
        teamIds: Array.from(teamIds),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  return inferGroupsFromGames(teams, mappedGames, fallbackGroupNames);
}

/* ---------- Main Public Scraper ---------- */

/**
 * Server-side Spordle Play REST API scraper.
 * Accepts either a canonical schedule ID ("202755") or a PCAHA schedule URL
 * ("https://games.pcaha.ca/schedules/202755"), resolves tournament configuration
 * from src/lib/config/tournaments.ts, fetches paginated games + teamStats, and
 * selectively hydrates team metadata and live scores into a tier2-full snapshot.
 */
export async function scrapeSpordleSchedule(
  scheduleIdOrUrl: string,
  options?: SpordleScraperOptions
): Promise<TournamentSnapshot> {
  const scheduleId = parsePcahaScheduleId(scheduleIdOrUrl);
  if (!scheduleId) {
    throw new Error(
      `Invalid PCAHA schedule ID or URL: "${scheduleIdOrUrl}". Expected a numeric ID or https://games.pcaha.ca/schedules/<id>.`
    );
  }

  const { apiKey, pubApiKey } = getRequiredCredentials(options);
  const fetchImpl = options?.fetchImpl ?? fetch;
  const pageLimit = options?.pageLimit ?? DEFAULT_PAGE_LIMIT;
  const concurrency = options?.concurrency ?? DEFAULT_CONCURRENCY;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const nowMs = (options?.now ?? new Date()).getTime();

  const config = getTournamentConfig(scheduleId);
  const ruleSet =
    options?.ruleSet ?? config?.ruleSet ?? getRuleSetForSchedule(scheduleId);
  const groupNames =
    options?.groupNames ??
    config?.groupNames ?? ["Group A", "Group B", "Group C", "Group D"];
  const explicitGroups = options?.explicitGroups ?? config?.explicitGroups;
  const sourceUrl = config?.sourceUrl ?? buildPcahaScheduleUrl(scheduleId);
  const pollingIntervalSeconds =
    options?.pollingIntervalSeconds ??
    config?.pollingIntervalSeconds ??
    DEFAULT_POLLING_INTERVAL_SECONDS;

  // Stage 1: Fetch all schedule games with surface, schedule, group, and teamStats
  const rawGames = await fetchAllScheduleGames({
    scheduleId,
    dates: options?.dates,
    pageLimit,
    apiKey,
    timeoutMs,
    fetchImpl,
  });

  // Seed team metadata cache from any previous snapshot
  const teamMetaById = new Map<string, CachedTeamMeta>();
  const prev = options?.previousSnapshot;
  const prevFromSpordleApi = prev?.syncMeta.source === "spordle-api";
  if (prev) {
    for (const t of prev.teams) {
      if (t.teamId && t.teamName && !/^Team \d+$/.test(t.teamName)) {
        teamMetaById.set(t.teamId, {
          teamName: t.teamName,
          logoUrl: t.logoUrl,
          hydratedFromApi: prevFromSpordleApi || Boolean(t.logoUrl),
        });
      }
    }
    for (const g of prev.games) {
      if (g.homeTeamId && g.homeTeamName && !teamMetaById.has(g.homeTeamId)) {
        teamMetaById.set(g.homeTeamId, {
          teamName: g.homeTeamName,
          logoUrl: g.homeLogoUrl,
          hydratedFromApi: prevFromSpordleApi || Boolean(g.homeLogoUrl),
        });
      }
      if (g.awayTeamId && g.awayTeamName && !teamMetaById.has(g.awayTeamId)) {
        teamMetaById.set(g.awayTeamId, {
          teamName: g.awayTeamName,
          logoUrl: g.awayLogoUrl,
          hydratedFromApi: prevFromSpordleApi || Boolean(g.awayLogoUrl),
        });
      }
    }
  }

  const previousLiveGameIds = new Set<number>();
  if (prev) {
    for (const g of prev.games) {
      if (g.status === "live" && typeof g.spordleGameId === "number") {
        previousLiveGameIds.add(g.spordleGameId);
      }
    }
  }

  // Stage 2: Selective pub-api hydration for uncached teams & active/live games
  const gamesToHydrate = selectGamesToHydrate(
    rawGames,
    teamMetaById,
    previousLiveGameIds,
    nowMs
  );

  const detailByGameId = new Map<number, SpordleGameDetail>();
  if (gamesToHydrate.length > 0) {
    const details = await runWithConcurrency(
      gamesToHydrate,
      concurrency,
      async (g) =>
        fetchGameDetail({
          spordleGameId: g.id,
          pubApiKey,
          timeoutMs,
          fetchImpl,
        })
    );

    for (const detail of details) {
      detailByGameId.set(detail.id, detail);
      if (detail.homeTeam) {
        teamMetaById.set(String(detail.homeTeam.id), {
          teamName: detail.homeTeam.name,
          logoUrl: detail.homeTeam.logoUrl ?? undefined,
          hydratedFromApi: true,
        });
      }
      if (detail.awayTeam) {
        teamMetaById.set(String(detail.awayTeam.id), {
          teamName: detail.awayTeam.name,
          logoUrl: detail.awayTeam.logoUrl ?? undefined,
          hydratedFromApi: true,
        });
      }
    }
  }

  // Stage 3: Map games into ScrapedGame[]
  const mappedGames: ScrapedGame[] = [];
  const distinctDates = new Set<string>();

  for (const g of rawGames) {
    if (g.homeTeamId == null || g.awayTeamId == null) continue;

    const detail = detailByGameId.get(g.id);
    const homeTeamId = String(g.homeTeamId);
    const awayTeamId = String(g.awayTeamId);
    const homeMeta = teamMetaById.get(homeTeamId);
    const awayMeta = teamMetaById.get(awayTeamId);

    const tz = g.timezone || g.surface?.timezone || DEFAULT_TIMEZONE;
    const isoDate = g.date.slice(0, 10);
    distinctDates.add(isoDate);

    const dateLabel = formatShortDateLabel(isoDate, tz);
    const timeLabel = formatLocalTimeLabel(g.startTime, tz);
    const { venue, rink } = formatVenueAndRink(g.surface);

    const effectiveStats =
      g.teamStats && g.teamStats.length > 0
        ? g.teamStats
        : detail?.teamStats ?? [];
    const homeStat = effectiveStats.find((s) => s.teamId === g.homeTeamId);
    const awayStat = effectiveStats.find((s) => s.teamId === g.awayTeamId);

    let status: GameStatus = "scheduled";
    let statusRaw = timeLabel || "SCHEDULED";
    let homeScore: number | null = null;
    let awayScore: number | null = null;
    let homePenalties: TeamGamePenaltySummary | undefined;
    let awayPenalties: TeamGamePenaltySummary | undefined;

    if (detail?.isLive) {
      status = "live";
      statusRaw = "LIVE";
      homeScore = detail.score?.[homeTeamId] ?? homeStat?.goalFor ?? null;
      awayScore = detail.score?.[awayTeamId] ?? awayStat?.goalFor ?? null;
    } else if (homeStat?.goalFor != null && awayStat?.goalFor != null) {
      homeScore = homeStat.goalFor;
      awayScore = awayStat.goalFor;
      const wlType = (
        homeStat.winLossType ??
        awayStat.winLossType ??
        "regulation"
      ).toLowerCase();

      if (wlType === "shootout") {
        status = "final_so";
        statusRaw = "FINAL/SO";
      } else if (wlType === "overtime") {
        status = "final_ot";
        statusRaw = "FINAL/OT";
      } else {
        status = "final";
        statusRaw = "FINAL";
      }

      homePenalties = buildPenaltySummary(homeStat, ruleSet);
      awayPenalties = buildPenaltySummary(awayStat, ruleSet);
    }

    const playoffLabel = isPlayoffLabel(g.comments)
      ? g.comments!.trim()
      : null;
    const gameNumber = g.number?.trim() || String(g.id);
    const id = `${gameNumber}-${awayTeamId}-${homeTeamId}`.replace(
      /[^a-zA-Z0-9_-]/g,
      ""
    );

    mappedGames.push({
      id,
      spordleGameId: g.id,
      gameNumber,
      dateLabel,
      isoDate,
      startTimeIso: g.startTime ?? undefined,
      updatedAt: g.updatedAt ?? undefined,
      timeLabel: timeLabel || (status === "scheduled" ? "TBD" : ""),
      status,
      statusRaw,
      venue,
      rink,
      playoffLabel,
      isPlayoff: playoffLabel !== null,
      awayTeamId,
      awayTeamName: awayMeta?.teamName ?? `Team ${awayTeamId}`,
      awayLogoUrl: awayMeta?.logoUrl,
      awayScore,
      homeTeamId,
      homeTeamName: homeMeta?.teamName ?? `Team ${homeTeamId}`,
      homeLogoUrl: homeMeta?.logoUrl,
      homeScore,
      awayPenalties,
      homePenalties,
    });
  }

  // Stage 3.5: Hydrate per-game /boxscore player stats (reusing cached completed games when updatedAt matches)
  const includeBoxscores = options?.includeBoxscores ?? true;
  if (includeBoxscores && mappedGames.length > 0) {
    const prevGameBySpordleId = new Map<number, ScrapedGame>();
    if (prev) {
      for (const pg of prev.games) {
        if (typeof pg.spordleGameId === "number") {
          prevGameBySpordleId.set(pg.spordleGameId, pg);
        }
      }
    }

    const gamesNeedingBoxscore: ScrapedGame[] = [];
    for (const mg of mappedGames) {
      if (mg.status === "scheduled" || typeof mg.spordleGameId !== "number") {
        continue;
      }
      const cached = prevGameBySpordleId.get(mg.spordleGameId);
      const hasCachedPlayerStats =
        cached != null &&
        (cached.homePlayerStats !== undefined || cached.awayPlayerStats !== undefined);
      const isUnchangedCompleted =
        mg.status !== "live" &&
        hasCachedPlayerStats &&
        Boolean(mg.updatedAt) &&
        cached!.updatedAt === mg.updatedAt;

      if (isUnchangedCompleted && cached) {
        mg.homePlayerStats = cached.homePlayerStats;
        mg.awayPlayerStats = cached.awayPlayerStats;
        mg.periodScores = cached.periodScores;
        mg.scoring = cached.scoring;
      } else {
        gamesNeedingBoxscore.push(mg);
      }
    }

    if (gamesNeedingBoxscore.length > 0) {
      await runWithConcurrency(gamesNeedingBoxscore, concurrency, async (mg) => {
        const box = await fetchGameBoxscore({
          spordleGameId: mg.spordleGameId!,
          pubApiKey,
          timeoutMs,
          fetchImpl,
        });
        if (!box) return;
        const mapped = mapSpordleGameBoxscore(box, mg.homeTeamId, mg.awayTeamId, {
          homeTeamName: mg.homeTeamName,
          awayTeamName: mg.awayTeamName,
        });
        if (mapped.homePlayerStats) mg.homePlayerStats = mapped.homePlayerStats;
        if (mapped.awayPlayerStats) mg.awayPlayerStats = mapped.awayPlayerStats;
        if (mapped.periodScores) mg.periodScores = mapped.periodScores;
        if (mapped.scoring) mg.scoring = mapped.scoring;
      });
    }
  }

  const teams = aggregateStandingsFromGames(rawGames, mappedGames, teamMetaById);
  const groups = deriveGroupsFromSpordleGames(
    rawGames,
    teams,
    mappedGames,
    groupNames,
    explicitGroups
  );

  const firstSchedule = rawGames.find((g) => g.schedule)?.schedule;
  const timeZone =
    rawGames[0]?.timezone ||
    prev?.timeZone ||
    config?.timeZone ||
    DEFAULT_TIMEZONE;
  const sortedGameDates = mappedGames
    .map((g) => g.isoDate.match(/^(\d{4}-\d{2}-\d{2})/)?.[0] ?? null)
    .filter((d): d is string => Boolean(d))
    .sort();
  const extractDate = (raw: string | null | undefined) =>
    raw?.trim().match(/^(\d{4}-\d{2}-\d{2})/)?.[0];
  const startDate =
    extractDate(firstSchedule?.startDate) ??
    sortedGameDates[0] ??
    prev?.startDate ??
    config?.startDate;
  const endDate =
    extractDate(firstSchedule?.endDate) ??
    sortedGameDates[sortedGameDates.length - 1] ??
    prev?.endDate ??
    config?.endDate;
  const title =
    firstSchedule?.name?.trim() ||
    config?.name ||
    prev?.title ||
    `Tournament ${scheduleId}`;
  const seasonLabel = firstSchedule?.seasonId
    ? `${firstSchedule.seasonId} ${firstSchedule.type || "Tournament"}`
    : prev?.seasonLabel || "2026-27 Tournament";
  const dateRangeLabel =
    formatDateRangeLabel(
      firstSchedule?.startDate,
      firstSchedule?.endDate,
      timeZone
    ) ||
    prev?.dateRangeLabel ||
    "";

  return applyTournamentLogoMetadata({
    scheduleId,
    title,
    seasonLabel,
    dateRangeLabel,
    startDate,
    endDate,
    timeZone,
    sourceUrl,
    logoUrl: prev?.logoUrl,
    logoAlt: prev?.logoAlt,
    logoSurfaceHint: prev?.logoSurfaceHint,
    scrapedAt: new Date(nowMs).toISOString(),
    pollingIntervalSeconds,
    teams,
    games: mappedGames,
    groups,
    ruleSet,
    coinTossOverrides: prev?.coinTossOverrides,
    syncMeta: {
      source: "spordle-api",
      dataTier: "tier2-full",
      stale: false,
      lastError: null,
      daysScraped: distinctDates.size,
    },
  });
}

/**
 * Hydrates /boxscore player stats onto an existing TournamentSnapshot using only
 * SPORDLE_PUB_API_KEY (useful for enriching bundled seed JSON snapshots).
 */
export async function hydrateSnapshotBoxscores(
  snapshot: TournamentSnapshot,
  options?: {
    pubApiKey?: string;
    concurrency?: number;
    timeoutMs?: number;
    force?: boolean;
    fetchImpl?: typeof fetch;
  }
): Promise<TournamentSnapshot> {
  const pubApiKey = (
    options?.pubApiKey ??
    process.env.SPORDLE_PUB_API_KEY ??
    ""
  ).trim();
  if (!pubApiKey) {
    throw new Error(
      "Missing required server environment variable SPORDLE_PUB_API_KEY for Spordle Public Game API."
    );
  }
  const fetchImpl = options?.fetchImpl ?? fetch;
  const concurrency = options?.concurrency ?? DEFAULT_CONCURRENCY;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  const updatedGames = snapshot.games.map((g) => ({ ...g }));
  const targets = updatedGames.filter(
    (g) =>
      g.status !== "scheduled" &&
      typeof g.spordleGameId === "number" &&
      (options?.force ||
        (g.homePlayerStats === undefined && g.awayPlayerStats === undefined))
  );

  await runWithConcurrency(targets, concurrency, async (mg) => {
    const box = await fetchGameBoxscore({
      spordleGameId: mg.spordleGameId!,
      pubApiKey,
      timeoutMs,
      fetchImpl,
    });
    if (!box) return;
    const mapped = mapSpordleGameBoxscore(box, mg.homeTeamId, mg.awayTeamId, {
      homeTeamName: mg.homeTeamName,
      awayTeamName: mg.awayTeamName,
    });
    if (mapped.homePlayerStats) mg.homePlayerStats = mapped.homePlayerStats;
    if (mapped.awayPlayerStats) mg.awayPlayerStats = mapped.awayPlayerStats;
    if (mapped.periodScores) mg.periodScores = mapped.periodScores;
    if (mapped.scoring) mg.scoring = mapped.scoring;
  });

  return {
    ...snapshot,
    games: updatedGames,
  };
}
