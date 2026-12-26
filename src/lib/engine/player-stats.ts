import { isGameCompleted } from "@/lib/engine/standings";
import type {
  ComputedPlayerTournamentStat,
  PlayerGameStat,
  TournamentSnapshot,
} from "@/lib/types";

export type PlayerStatsScope = "all" | "round-robin";
export type PlayerStatsSortKey = "points" | "goals" | "assists" | "pim" | "gp";
export type SortDirection = "asc" | "desc";

export interface ComputeTournamentPlayerStatsOptions {
  scope?: PlayerStatsScope;
  includeLive?: boolean;
  includeBench?: boolean;
}

/**
 * Normalizes a jersey number by stripping any leading '#' and whitespace.
 */
export function normalizeJerseyNumber(jerseyNumber: string): string {
  return jerseyNumber.trim().replace(/^#+/, "").trim();
}

/**
 * Formats a human-readable player display name:
 * - Bench entries render as "Team Bench"
 * - Jersey + Name render as "#14 Alex Chen"
 * - Jersey-only renders as "#14"
 * - Name-only renders as "Alex Chen"
 */
export function formatPlayerDisplayLabel(
  jerseyNumber: string,
  playerName?: string,
  isBench?: boolean
): string {
  if (isBench) {
    return playerName?.trim() || "Team Bench";
  }
  const normalizedJersey = normalizeJerseyNumber(jerseyNumber);
  const trimmedName = playerName?.trim() || "";
  if (normalizedJersey && trimmedName) {
    return `#${normalizedJersey} ${trimmedName}`;
  }
  if (normalizedJersey) {
    return `#${normalizedJersey}`;
  }
  if (trimmedName) {
    return trimmedName;
  }
  return "Player";
}

/**
 * Produces a deterministic aggregation key scoped to (teamId, player).
 * Prefers stable Spordle participantId when present, falling back to bench/jersey/name.
 */
export function getPlayerAggregationKey(
  teamId: string,
  stat: Pick<PlayerGameStat, "playerId" | "jerseyNumber" | "playerName" | "isBench">
): string {
  if (stat.isBench) {
    return `${teamId}::bench`;
  }
  const pid = stat.playerId?.trim();
  if (pid) {
    return `${teamId}::id:${pid}`;
  }
  const jersey = normalizeJerseyNumber(stat.jerseyNumber).toLowerCase();
  if (jersey) {
    return `${teamId}::jersey:${jersey}`;
  }
  const name = (stat.playerName ?? "").trim().toLowerCase();
  return `${teamId}::name:${name || "unknown"}`;
}

const labelCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

function compareDefaultPlayerOrder(
  a: ComputedPlayerTournamentStat,
  b: ComputedPlayerTournamentStat
): number {
  if (b.points !== a.points) return b.points - a.points;
  if (b.goals !== a.goals) return b.goals - a.goals;
  if (b.assists !== a.assists) return b.assists - a.assists;
  if (a.pim !== b.pim) return a.pim - b.pim;
  return labelCollator.compare(a.displayLabel, b.displayLabel);
}

/**
 * Sorts game-level player rows for display in the per-game Home/Away team sections:
 * PTS DESC -> G DESC -> A DESC -> PIM DESC -> bench last -> jersey/label ASC.
 */
export function sortGamePlayerStats(rows: PlayerGameStat[]): PlayerGameStat[] {
  return [...rows].sort((a, b) => {
    if (Boolean(a.isBench) !== Boolean(b.isBench)) {
      return a.isBench ? 1 : -1;
    }
    const ptsA = a.goals + a.assists;
    const ptsB = b.goals + b.assists;
    if (ptsB !== ptsA) return ptsB - ptsA;
    if (b.goals !== a.goals) return b.goals - a.goals;
    if (b.assists !== a.assists) return b.assists - a.assists;
    if (b.pim !== a.pim) return b.pim - a.pim;
    const labelA = formatPlayerDisplayLabel(a.jerseyNumber, a.playerName, a.isBench);
    const labelB = formatPlayerDisplayLabel(b.jerseyNumber, b.playerName, b.isBench);
    return labelCollator.compare(labelA, labelB);
  });
}

/**
 * Aggregates per-game player points and penalties across the tournament snapshot.
 * Respects round-robin vs. all-games scope and ignores scheduled unplayed games.
 */
export function computeTournamentPlayerStats(
  snapshot: TournamentSnapshot,
  options?: ComputeTournamentPlayerStatsOptions
): ComputedPlayerTournamentStat[] {
  const scope = options?.scope ?? "all";
  const includeLive = options?.includeLive ?? true;
  const includeBench = options?.includeBench ?? false;

  const groupByTeamId = new Map<string, { id: string; name: string }>();
  for (const grp of snapshot.groups) {
    for (const tid of grp.teamIds) {
      if (!groupByTeamId.has(tid)) {
        groupByTeamId.set(tid, { id: grp.id, name: grp.name });
      }
    }
  }

  const teamNameById = new Map<string, string>();
  for (const t of snapshot.teams) {
    teamNameById.set(t.teamId, t.teamName);
  }

  interface Accumulator {
    playerKey: string;
    playerId?: string;
    jerseyNumber: string;
    playerName?: string;
    isBench?: boolean;
    teamId: string;
    teamName: string;
    groupId: string | null;
    groupName: string | null;
    gameIds: Set<string>;
    goals: number;
    assists: number;
    pim: number;
    penaltyCount: number;
  }

  const byKey = new Map<string, Accumulator>();

  const ingestTeamPlayers = (
    gameId: string,
    teamId: string,
    fallbackTeamName: string,
    players: PlayerGameStat[] | undefined
  ) => {
    if (!players || players.length === 0) return;
    const group = groupByTeamId.get(teamId) ?? null;
    const teamName = teamNameById.get(teamId) ?? fallbackTeamName;

    for (const p of players) {
      if (p.isBench && !includeBench) continue;
      const key = getPlayerAggregationKey(teamId, p);
      let acc = byKey.get(key);
      const normJersey = normalizeJerseyNumber(p.jerseyNumber);
      const trimmedName = p.playerName?.trim() || undefined;

      if (!acc) {
        acc = {
          playerKey: key,
          playerId: p.playerId?.trim() || undefined,
          jerseyNumber: normJersey,
          playerName: trimmedName,
          isBench: p.isBench,
          teamId,
          teamName,
          groupId: group?.id ?? null,
          groupName: group?.name ?? null,
          gameIds: new Set<string>(),
          goals: 0,
          assists: 0,
          pim: 0,
          penaltyCount: 0,
        };
        byKey.set(key, acc);
      } else {
        if (!acc.playerId && p.playerId?.trim()) {
          acc.playerId = p.playerId.trim();
        }
        if (!acc.jerseyNumber && normJersey) {
          acc.jerseyNumber = normJersey;
        }
        if (!acc.playerName && trimmedName) {
          acc.playerName = trimmedName;
        }
      }

      acc.gameIds.add(gameId);
      acc.goals += Math.max(0, p.goals || 0);
      acc.assists += Math.max(0, p.assists || 0);
      acc.pim += Math.max(0, p.pim || 0);
      acc.penaltyCount += p.penalties
        ? p.penalties.length
        : p.pim > 0
          ? 1
          : 0;
    }
  };

  for (const game of snapshot.games) {
    if (scope === "round-robin" && game.isPlayoff) continue;
    const eligible = isGameCompleted(game) || (includeLive && game.status === "live");
    if (!eligible) continue;

    ingestTeamPlayers(game.id, game.homeTeamId, game.homeTeamName, game.homePlayerStats);
    ingestTeamPlayers(game.id, game.awayTeamId, game.awayTeamName, game.awayPlayerStats);
  }

  return Array.from(byKey.values())
    .map((acc) => ({
      playerKey: acc.playerKey,
      playerId: acc.playerId,
      jerseyNumber: acc.jerseyNumber,
      playerName: acc.playerName,
      displayLabel: formatPlayerDisplayLabel(
        acc.jerseyNumber,
        acc.playerName,
        acc.isBench
      ),
      isBench: acc.isBench,
      teamId: acc.teamId,
      teamName: acc.teamName,
      groupId: acc.groupId,
      groupName: acc.groupName,
      gp: acc.gameIds.size,
      goals: acc.goals,
      assists: acc.assists,
      points: acc.goals + acc.assists,
      pim: acc.pim,
      penaltyCount: acc.penaltyCount,
    }))
    .sort(compareDefaultPlayerOrder);
}

/**
 * Sorts computed tournament player stats by a chosen metric and direction,
 * breaking ties deterministically via the default leaderboard comparator.
 */
export function sortTournamentPlayerStats(
  rows: ComputedPlayerTournamentStat[],
  sortKey: PlayerStatsSortKey,
  direction: SortDirection = "desc"
): ComputedPlayerTournamentStat[] {
  const factor = direction === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const diff = (a[sortKey] - b[sortKey]) * factor;
    if (diff !== 0) return diff;
    return compareDefaultPlayerOrder(a, b);
  });
}

/**
 * Computes whether a snapshot has any per-game player stats populated.
 */
export function snapshotHasPlayerStats(snapshot: TournamentSnapshot): boolean {
  return snapshot.games.some(
    (g) =>
      (g.homePlayerStats && g.homePlayerStats.length > 0) ||
      (g.awayPlayerStats && g.awayPlayerStats.length > 0)
  );
}
