import type {
  ScrapedGame,
  ScrapedTeamStanding,
  TournamentGroup,
} from "@/lib/types";

export const DEFAULT_TIMEZONE = "America/Vancouver";

export function isPlayoffLabel(label: string | null | undefined): boolean {
  if (!label) return false;
  const trimmed = label.trim();
  // Exclude bare game status strings like "FINAL", "FINAL/OT", "FINAL/SO"
  if (/^final(\/(ot|so))?$/i.test(trimmed)) return false;
  return /\b(qf|sf|semi[\s-]*final|quarter[\s-]*final|gold\s+medal|bronze\s+medal|medal\s+game|championship|playoff|consolation)\b/i.test(
    trimmed
  );
}

/**
 * Formats an ISO date string ("2026-11-15") into a short day label like "Sun 15".
 */
export function formatShortDateLabel(
  isoDate: string,
  timeZone: string = DEFAULT_TIMEZONE
): string {
  const m = isoDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return isoDate.trim();
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  // Use UTC noon so timezone conversions never shift the calendar date
  const dt = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const weekday = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    timeZone,
  }).format(dt);
  return `${weekday} ${day}`;
}

/**
 * Formats an ISO UTC timestamp into a local time label like "6:45 AM".
 */
export function formatLocalTimeLabel(
  isoTimestamp: string | null | undefined,
  timeZone: string = DEFAULT_TIMEZONE
): string {
  if (!isoTimestamp) return "";
  const dt = new Date(isoTimestamp);
  if (Number.isNaN(dt.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone,
  }).format(dt);
}

/**
 * Formats tournament start/end ISO timestamps or dates into a compact range like "Nov 11 - 15".
 */
export function formatDateRangeLabel(
  startDateIso: string | null | undefined,
  endDateIso: string | null | undefined,
  timeZone: string = DEFAULT_TIMEZONE
): string {
  const parseDatePart = (raw: string | null | undefined) => {
    if (!raw) return null;
    const m = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0));
    const month = new Intl.DateTimeFormat("en-US", {
      month: "short",
      timeZone,
    }).format(dt);
    return { month, day: Number(m[3]) };
  };

  const start = parseDatePart(startDateIso);
  const end = parseDatePart(endDateIso);
  if (!start && !end) return "";
  if (start && !end) return `${start.month} ${start.day}`;
  if (!start && end) return `${end.month} ${end.day}`;
  if (start!.month === end!.month) {
    if (start!.day === end!.day) return `${start!.month} ${start!.day}`;
    return `${start!.month} ${start!.day} - ${end!.day}`;
  }
  return `${start!.month} ${start!.day} - ${end!.month} ${end!.day}`;
}

/**
 * Formats PIM per game in Spordle's "MM:SS" style (e.g. 73 PIM in 6 GP -> "12:10").
 */
export function formatPimPerGp(totalPim: number, gp: number): string {
  if (gp <= 0 || totalPim <= 0) return "0:00";
  const totalSeconds = Math.round((totalPim * 60) / gp);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

/**
 * Infers round-robin tournament groups via connected components of non-playoff games.
 * In pool-play tournaments (like the 20-team U18C Gold Classic), teams only play opponents
 * within their assigned pool during round-robin, so connected components recover exact pools.
 */
export function inferGroupsFromGames(
  teams: ScrapedTeamStanding[],
  games: ScrapedGame[],
  groupNames: string[] = ["Group A", "Group B", "Group C", "Group D", "Group E"]
): TournamentGroup[] {
  if (teams.length === 0) return [];

  const rrGames = games.filter((g) => !g.isPlayoff);
  const adj = new Map<string, Set<string>>();
  for (const t of teams) {
    adj.set(t.teamId, new Set());
  }
  for (const g of rrGames) {
    if (!adj.has(g.homeTeamId)) adj.set(g.homeTeamId, new Set());
    if (!adj.has(g.awayTeamId)) adj.set(g.awayTeamId, new Set());
    adj.get(g.homeTeamId)!.add(g.awayTeamId);
    adj.get(g.awayTeamId)!.add(g.homeTeamId);
  }

  const visited = new Set<string>();
  const components: string[][] = [];

  for (const t of teams) {
    if (visited.has(t.teamId)) continue;
    const queue = [t.teamId];
    const comp: string[] = [];
    visited.add(t.teamId);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      comp.push(cur);
      for (const nxt of adj.get(cur) ?? []) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          queue.push(nxt);
        }
      }
    }
    components.push(comp);
  }

  // Sort components largest-first, then alphabetically by top team for deterministic naming
  const teamNameMap = new Map(teams.map((t) => [t.teamId, t.teamName]));
  components.sort((a, b) => {
    if (b.length !== a.length) return b.length - a.length;
    const aMin = a.map((id) => teamNameMap.get(id) ?? id).sort()[0] ?? "";
    const bMin = b.map((id) => teamNameMap.get(id) ?? id).sort()[0] ?? "";
    return aMin.localeCompare(bMin);
  });

  // If everything is in 1 component (no games yet or single pool), return single group
  if (components.length === 1) {
    return [
      {
        id: "group-a",
        name: groupNames[0] ?? "Group A",
        teamIds: components[0],
      },
    ];
  }

  // Merge isolated singleton teams (0 games) into last group only if most components have >= 3 teams
  const realGroups = components.filter((c) => c.length >= 2);
  const orphans = components.filter((c) => c.length < 2).flat();
  const finalComponents = realGroups.length > 0 ? realGroups : components;
  if (orphans.length > 0 && realGroups.length > 0) {
    finalComponents.push(orphans);
  }

  return finalComponents.map((teamIds, idx) => {
    const name =
      groupNames[idx] ?? `Group ${String.fromCharCode(65 + idx)}`;
    return {
      id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      name,
      teamIds,
    };
  });
}
