import {
  U15C_TOURNAMENT_RULES,
  U18C_GOLD_CLASSIC_RULES,
  U18C_MERRITT_RULES,
} from "@/lib/rules/presets";
import type { SupportedTournamentConfig } from "@/lib/types";

export const PCAHA_SCHEDULE_BASE_URL = "https://games.pcaha.ca/schedules";

export const LIVE_SCRAPE_INTERVAL_SECONDS = 300;
export const LIVE_FRONTEND_POLL_INTERVAL_SECONDS = 60;
export const IDLE_FRONTEND_POLL_INTERVAL_SECONDS = 86_400;
export const DEFAULT_POLLING_INTERVAL_SECONDS = LIVE_SCRAPE_INTERVAL_SECONDS;
export const DEFAULT_TOURNAMENT_TIMEZONE = "America/Vancouver";

/**
 * Extracts a canonical numeric PCAHA schedule ID from either a raw ID ("202755")
 * or a full PCAHA schedule URL ("https://games.pcaha.ca/schedules/202755").
 * Returns null if the input is not a valid numeric schedule ID or PCAHA schedule URL.
 */
export function parsePcahaScheduleId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (/^\d+$/.test(trimmed)) {
    return trimmed;
  }

  try {
    const url = new URL(trimmed);
    const match = url.pathname.match(/\/schedules\/(\d+)(?:\/|$)/i);
    if (match) {
      return match[1];
    }
  } catch {
    // Fall through to path-fragment match
  }

  const fragmentMatch = trimmed.match(/schedules\/(\d+)(?:\/|$|\?)/i);
  return fragmentMatch ? fragmentMatch[1] : null;
}

/**
 * Builds the canonical public PCAHA schedule URL for a given schedule ID.
 */
export function buildPcahaScheduleUrl(scheduleId: string): string {
  return `${PCAHA_SCHEDULE_BASE_URL}/${scheduleId}`;
}

/**
 * Declarative registry of tournaments supported by the application,
 * keyed by their PCAHA schedule ID (from https://games.pcaha.ca/schedules/<scheduleId>).
 */
export const SUPPORTED_TOURNAMENTS: SupportedTournamentConfig[] = [
  {
    scheduleId: "202755",
    sourceUrl: buildPcahaScheduleUrl("202755"),
    name: "CMHA Gold Classic",
    ruleSet: U18C_GOLD_CLASSIC_RULES,
    groupNames: ["Gold Group", "Blue Group", "Black Group", "White Group"],
    startDate: "2026-11-11",
    endDate: "2026-11-15",
    timeZone: DEFAULT_TOURNAMENT_TIMEZONE,
    pollingIntervalSeconds: DEFAULT_POLLING_INTERVAL_SECONDS,
    enabled: true,
    isDefault: true,
  },
  {
    scheduleId: "201544",
    sourceUrl: buildPcahaScheduleUrl("201544"),
    name: "Abbotsford U15 Rec Tournament",
    ruleSet: U15C_TOURNAMENT_RULES,
    groupNames: ["All Teams"],
    startDate: "2026-10-23",
    endDate: "2026-10-25",
    timeZone: DEFAULT_TOURNAMENT_TIMEZONE,
    pollingIntervalSeconds: DEFAULT_POLLING_INTERVAL_SECONDS,
    enabled: true,
  },
  {
    scheduleId: "204458",
    sourceUrl: buildPcahaScheduleUrl("204458"),
    name: "Pirates Cup Tournament - U15 C",
    ruleSet: U15C_TOURNAMENT_RULES,
    groupNames: ["Group A", "Group B"],
    startDate: "2026-12-27",
    endDate: "2026-12-30",
    timeZone: DEFAULT_TOURNAMENT_TIMEZONE,
    pollingIntervalSeconds: DEFAULT_POLLING_INTERVAL_SECONDS,
    enabled: true,
  },
  {
    scheduleId: "203850",
    sourceUrl: buildPcahaScheduleUrl("203850"),
    name: "Merritt U18 Rec Tournament",
    ruleSet: U18C_MERRITT_RULES,
    explicitGroups: [
      {
        id: "pool-a",
        name: "Pool A",
        teamIds: ["178789", "177893", "178820", "177857"],
      },
      {
        id: "pool-b",
        name: "Pool B",
        teamIds: ["177912", "177930", "228526", "177921"],
      },
    ],
    startDate: "2026-12-04",
    endDate: "2026-12-06",
    timeZone: DEFAULT_TOURNAMENT_TIMEZONE,
    pollingIntervalSeconds: DEFAULT_POLLING_INTERVAL_SECONDS,
    enabled: true,
  },
];

/**
 * Returns all enabled tournaments configured in the registry.
 */
export function getSupportedTournaments(): SupportedTournamentConfig[] {
  return SUPPORTED_TOURNAMENTS.filter((t) => t.enabled);
}

/**
 * Resolves an enabled tournament configuration from a schedule ID or PCAHA schedule URL.
 * Returns null if the schedule is not registered or is disabled.
 */
export function getTournamentConfig(
  scheduleIdOrUrl: string
): SupportedTournamentConfig | null {
  const id = parsePcahaScheduleId(scheduleIdOrUrl);
  if (!id) return null;
  return SUPPORTED_TOURNAMENTS.find((t) => t.enabled && t.scheduleId === id) ?? null;
}

/**
 * Resolves the default landing tournament for the app.
 */
export function getDefaultTournamentConfig(): SupportedTournamentConfig {
  const enabled = getSupportedTournaments();
  const explicitDefault = enabled.find((t) => t.isDefault);
  if (explicitDefault) return explicitDefault;
  if (enabled.length > 0) return enabled[0];
  return SUPPORTED_TOURNAMENTS[0];
}
