import { parsePcahaScheduleId } from "@/lib/config/tournaments";
import type { TournamentSnapshot } from "@/lib/types";

export const PREF_KEYS = {
  lastTournament: "hts_last_tournament",
  onboarded: "hts_onboarded",
  lastTeamCookie: "hts_last_team",
  teamForSchedule: (scheduleId: string) => `hts_team_${scheduleId}`,
} as const;

export const PREF_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

export interface OnboardingTeamOption {
  teamId: string;
  teamName: string;
  groupId: string;
  groupName: string;
}

export interface CookieStoreLike {
  get(name: string): { value: string } | undefined;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type CookieWriter = (name: string, value: string) => void;

export interface ResolvedUserPreferences {
  scheduleId: string | null;
  pinnedTeamId: string | null;
  hasOnboarded: boolean;
}

export function serializePreferenceCookie(
  name: string,
  value: string,
  options?: { maxAgeSeconds?: number; secure?: boolean }
): string {
  const maxAge = options?.maxAgeSeconds ?? PREF_COOKIE_MAX_AGE_SECONDS;
  const securePart = options?.secure ? "; Secure" : "";
  return `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; SameSite=Lax${securePart}`;
}

export function writeBrowserCookie(name: string, value: string): void {
  if (typeof document === "undefined") return;
  try {
    const secure =
      typeof window !== "undefined" && window.location?.protocol === "https:";
    document.cookie = serializePreferenceCookie(name, value, { secure });
  } catch {
    // ignore cookie errors in restricted environments
  }
}

export function normalizeSupportedScheduleId(
  raw: string | null | undefined,
  supportedScheduleIds: Iterable<string>
): string | null {
  if (!raw) return null;
  const parsed = parsePcahaScheduleId(raw);
  if (!parsed) return null;
  for (const id of supportedScheduleIds) {
    if (id === parsed) return parsed;
  }
  return null;
}

export function formatLastTeamCookieValue(
  scheduleId: string,
  teamId: string
): string {
  return `${scheduleId}:${teamId}`;
}

export function parseLastTeamCookieValue(
  raw: string | null | undefined
): { scheduleId: string; teamId: string } | null {
  if (!raw) return null;
  let decoded = raw.trim();
  if (!decoded) return null;
  if (decoded.includes("%")) {
    try {
      decoded = decodeURIComponent(decoded);
    } catch {
      // keep raw string if malformed percent-encoding
    }
  }
  const sepIdx = decoded.indexOf(":");
  if (sepIdx <= 0 || sepIdx === decoded.length - 1) return null;
  const scheduleId = parsePcahaScheduleId(decoded.slice(0, sepIdx));
  const teamId = decoded.slice(sepIdx + 1).trim();
  if (!scheduleId || !teamId) return null;
  return { scheduleId, teamId };
}

/**
 * Resolves initial tournament, pinned team, and onboarding state on SSR
 * from incoming HTTP cookies.
 */
export function resolveInitialPreferencesFromCookies(
  cookies: CookieStoreLike,
  supportedScheduleIds: Iterable<string>
): ResolvedUserPreferences {
  const supported = Array.from(supportedScheduleIds);
  const rawTournament = cookies.get(PREF_KEYS.lastTournament)?.value;
  const rawOnboarded = cookies.get(PREF_KEYS.onboarded)?.value;
  const rawLastTeam = cookies.get(PREF_KEYS.lastTeamCookie)?.value;

  const scheduleId = normalizeSupportedScheduleId(rawTournament, supported);
  const hasOnboarded = rawOnboarded === "1" || scheduleId !== null;

  let pinnedTeamId: string | null = null;
  const parsedTeam = parseLastTeamCookieValue(rawLastTeam);
  if (parsedTeam && scheduleId && parsedTeam.scheduleId === scheduleId) {
    pinnedTeamId = parsedTeam.teamId;
  } else if (parsedTeam && !scheduleId && rawOnboarded === "1") {
    // Allow matching team cookie when user skipped/defaulted without changing tournament
    if (supported.includes(parsedTeam.scheduleId)) {
      pinnedTeamId = parsedTeam.teamId;
    }
  }

  return {
    scheduleId,
    pinnedTeamId,
    hasOnboarded,
  };
}

/**
 * Safely reads saved client preferences from localStorage (e.g. when cookies
 * were cleared, blocked, or an offline PWA shell loaded).
 */
export function readClientPreferences(
  storage: StorageLike | null | undefined,
  supportedScheduleIds: Iterable<string>
): ResolvedUserPreferences {
  if (!storage) {
    return { scheduleId: null, pinnedTeamId: null, hasOnboarded: false };
  }
  const supported = Array.from(supportedScheduleIds);
  try {
    const rawTournament = storage.getItem(PREF_KEYS.lastTournament);
    const rawOnboarded = storage.getItem(PREF_KEYS.onboarded);
    const scheduleId = normalizeSupportedScheduleId(rawTournament, supported);
    const hasOnboarded = rawOnboarded === "1" || scheduleId !== null;
    const pinnedTeamId = scheduleId
      ? storage.getItem(PREF_KEYS.teamForSchedule(scheduleId)) || null
      : null;

    return {
      scheduleId,
      pinnedTeamId,
      hasOnboarded,
    };
  } catch {
    return { scheduleId: null, pinnedTeamId: null, hasOnboarded: false };
  }
}

export function readSavedTeamForSchedule(
  scheduleId: string,
  storage?: StorageLike | null
): string | null {
  const target =
    storage ?? (typeof localStorage !== "undefined" ? localStorage : null);
  if (!target) return null;
  try {
    const saved = target.getItem(PREF_KEYS.teamForSchedule(scheduleId));
    return saved && saved.trim() ? saved.trim() : null;
  } catch {
    return null;
  }
}

export function writeSelectedTournamentPreference(
  scheduleId: string,
  storage?: StorageLike | null,
  cookieWriter: CookieWriter = writeBrowserCookie
): void {
  const target =
    storage ?? (typeof localStorage !== "undefined" ? localStorage : null);
  if (target) {
    try {
      target.setItem(PREF_KEYS.lastTournament, scheduleId);
      target.setItem(PREF_KEYS.onboarded, "1");
    } catch {
      // ignore storage quota/privacy errors
    }
  }
  cookieWriter(PREF_KEYS.lastTournament, scheduleId);
  cookieWriter(PREF_KEYS.onboarded, "1");
}

export function writePinnedTeamPreference(
  scheduleId: string,
  teamId: string,
  storage?: StorageLike | null,
  cookieWriter: CookieWriter = writeBrowserCookie
): void {
  if (!scheduleId || !teamId) return;
  const target =
    storage ?? (typeof localStorage !== "undefined" ? localStorage : null);
  if (target) {
    try {
      target.setItem(PREF_KEYS.teamForSchedule(scheduleId), teamId);
    } catch {
      // ignore storage quota/privacy errors
    }
  }
  cookieWriter(
    PREF_KEYS.lastTeamCookie,
    formatLastTeamCookieValue(scheduleId, teamId)
  );
}

export function writeOnboardingCompletion(
  scheduleId: string,
  teamId: string | null | undefined,
  storage?: StorageLike | null,
  cookieWriter: CookieWriter = writeBrowserCookie
): void {
  writeSelectedTournamentPreference(scheduleId, storage, cookieWriter);
  if (teamId) {
    writePinnedTeamPreference(scheduleId, teamId, storage, cookieWriter);
  }
}

function teamExistsInSnapshot(
  snapshot: TournamentSnapshot,
  teamId: string | null | undefined
): teamId is string {
  if (!teamId) return false;
  return snapshot.teams.some((t) => t.teamId === teamId);
}

/**
 * Deterministic hero team resolution for a tournament snapshot:
 * 1. Explicit preferredTeamId (e.g. just selected or from matching cookie)
 * 2. Saved per-tournament teamId (e.g. from localStorage)
 * 3. Default heuristic (Coquitlam team if present, else first team in first group, else first team)
 */
export function resolvePinnedTeamForSnapshot(
  snapshot: TournamentSnapshot,
  preferredTeamId?: string | null,
  savedTeamId?: string | null
): string {
  if (teamExistsInSnapshot(snapshot, preferredTeamId)) {
    return preferredTeamId;
  }
  if (teamExistsInSnapshot(snapshot, savedTeamId)) {
    return savedTeamId;
  }
  const preferredCoquitlam = snapshot.teams.find((t) =>
    /coquitlam/i.test(t.teamName)
  );
  if (preferredCoquitlam) return preferredCoquitlam.teamId;

  const firstGroupTeamId = snapshot.groups[0]?.teamIds[0];
  if (teamExistsInSnapshot(snapshot, firstGroupTeamId)) {
    return firstGroupTeamId;
  }
  return snapshot.teams[0]?.teamId ?? "";
}

/**
 * Resolves the active group ID for a snapshot, preferring the group that owns
 * `pinnedTeamId`, then `fallbackGroupId` if valid, then the first group.
 */
export function resolveOwningGroupId(
  snapshot: TournamentSnapshot,
  pinnedTeamId?: string | null,
  fallbackGroupId?: string | null
): string {
  if (pinnedTeamId) {
    const owning = snapshot.groups.find((g) => g.teamIds.includes(pinnedTeamId));
    if (owning) return owning.id;
  }
  if (
    fallbackGroupId &&
    snapshot.groups.some((g) => g.id === fallbackGroupId)
  ) {
    return fallbackGroupId;
  }
  return snapshot.groups[0]?.id ?? "group-a";
}
