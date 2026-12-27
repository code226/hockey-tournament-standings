import { formatOrdinal, isGameCompleted } from "@/lib/engine/standings";
import type {
  ComputedTeamStanding,
  ScrapedGame,
  TournamentGroup,
} from "@/lib/types";

export type PlayoffBannerRound = "quarter-final" | "semi-final" | "gold";

export interface PlayoffBannerOutcome {
  label: string;
  tone: "win" | "loss" | "tie" | "live";
}

export type MyTeamBannerState =
  | {
      kind: "not-started";
      headline: "Not started";
      tournamentStarted: boolean;
      nextGame: ScrapedGame | null;
      subtitle: string;
    }
  | {
      kind: "in-progress";
      headline: "In progress";
      liveGame: ScrapedGame;
      subtitle: string;
    }
  | {
      kind: "playoff-score";
      round: PlayoffBannerRound;
      roundLabel: string;
      game: ScrapedGame;
      isTeamHome: boolean;
      teamName: string;
      opponentName: string;
      teamScore: number | null;
      opponentScore: number | null;
      statusLabel: string;
      outcome: PlayoffBannerOutcome;
      subtitle: string;
    }
  | {
      kind: "rank";
      rank: number;
      rankOrdinal: string;
      subtitle: string;
    };

const PLAYOFF_ROUND_PRIORITY: Record<PlayoffBannerRound, number> = {
  "quarter-final": 1,
  "semi-final": 2,
  gold: 3,
};

/**
 * Returns true if at least one game in the tournament has started (live) or completed.
 */
export function hasTournamentStarted(games: ScrapedGame[]): boolean {
  return games.some((g) => g.status === "live" || isGameCompleted(g));
}

/**
 * Classifies a playoff game's label into the three elimination/medal rounds
 * eligible for the My Team playoff score black banner:
 * Quarter-Final, Semi-Final, or Gold Medal / Championship Game.
 * Returns null for Bronze, Consolation, Placement, or unrecognized labels.
 */
export function classifyPlayoffBannerRound(
  label: string | null | undefined
): PlayoffBannerRound | null {
  if (!label) return null;
  const trimmed = label.trim();
  if (!trimmed) return null;

  if (/\b(qf|quarter[\s-]*finals?)\b/i.test(trimmed)) {
    return "quarter-final";
  }
  if (/\b(sf|semi[\s-]*finals?)\b/i.test(trimmed)) {
    return "semi-final";
  }
  if (/\b(bronze|consolation|placement|3rd|5th|7th)\b/i.test(trimmed)) {
    return null;
  }
  if (/\b(gold(\s+medal)?|championship|finals?)\b/i.test(trimmed)) {
    return "gold";
  }
  return null;
}

/**
 * Formats a clean, concise title for the playoff black hero banner eyebrow.
 */
export function formatPlayoffBannerTitle(
  round: PlayoffBannerRound,
  playoffLabel: string | null | undefined
): string {
  if (round === "quarter-final") return "Quarter-Final";
  if (round === "semi-final") return "Semi-Final";
  if (playoffLabel && /championship/i.test(playoffLabel) && !/gold/i.test(playoffLabel)) {
    return "Championship Game";
  }
  return "Gold Medal Game";
}

function formatBannerGameStatus(g: ScrapedGame): string {
  if (g.status === "live") return "Live";
  if (g.status === "final_ot") return "Final/OT";
  if (g.status === "final_so") return "Final/SO";
  if (g.status === "final") return "Final";
  return g.timeLabel || "Scheduled";
}

function trimTeamNameForCopy(name: string): string {
  return name.replace(/\s+MHA\b/i, "").trim();
}

/**
 * Finds the active (live) or highest-round completed Quarter-Final, Semi-Final,
 * or Gold Medal / Championship game for the specified team.
 *
 * Scheduled (unplayed) playoff games are intentionally excluded so:
 * - No empty/null scores replace the rank banner before puck drop
 * - Debug date-replay on round-robin days never leaks future playoff games
 */
export function findActiveBannerPlayoffGame(
  teamId: string,
  games: ScrapedGame[]
): { game: ScrapedGame; round: PlayoffBannerRound } | null {
  const candidates: Array<{
    game: ScrapedGame;
    round: PlayoffBannerRound;
    index: number;
  }> = [];

  games.forEach((g, index) => {
    if (!g.isPlayoff) return;
    if (g.homeTeamId !== teamId && g.awayTeamId !== teamId) return;
    if (g.status !== "live" && !isGameCompleted(g)) return;

    const round = classifyPlayoffBannerRound(g.playoffLabel);
    if (!round) return;

    candidates.push({ game: g, round, index });
  });

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    // Live playoff game always takes top priority
    const aLive = a.game.status === "live" ? 1 : 0;
    const bLive = b.game.status === "live" ? 1 : 0;
    if (aLive !== bLive) return bLive - aLive;

    // Higher round takes priority: gold > semi-final > quarter-final
    const roundDiff =
      PLAYOFF_ROUND_PRIORITY[b.round] - PLAYOFF_ROUND_PRIORITY[a.round];
    if (roundDiff !== 0) return roundDiff;

    // Tie-breaker: later game in schedule order
    return b.index - a.index;
  });

  return { game: candidates[0].game, round: candidates[0].round };
}

export interface ResolveMyTeamBannerParams {
  teamRow: ComputedTeamStanding;
  group: TournamentGroup | undefined;
  games: ScrapedGame[];
  spEnabled: boolean;
  liveProjection: string | null;
}

/**
 * Resolves the My Team black hero banner state deterministically:
 * 1. Active (live) or completed Quarter-Final / Semi-Final / Gold Medal game -> playoff score banner
 * 2. Team has 0 completed games and is currently playing Game 1 live -> "In progress" (no rank)
 * 3. Team has 0 completed games and no live game (or tournament not started) -> "Not started" (no rank)
 * 4. Team has >= 1 completed game -> normal "Current rank" banner
 */
export function resolveMyTeamBannerState({
  teamRow,
  group,
  games,
  spEnabled,
  liveProjection,
}: ResolveMyTeamBannerParams): MyTeamBannerState {
  const teamId = teamRow.teamId;
  const tournamentStarted = hasTournamentStarted(games);
  const teamGames = games.filter(
    (g) => g.homeTeamId === teamId || g.awayTeamId === teamId
  );

  // 1. Playoff elimination / medal game score banner (QF, SF, Gold Medal / Championship)
  const activePlayoff = findActiveBannerPlayoffGame(teamId, games);
  if (activePlayoff) {
    const { game, round } = activePlayoff;
    const isTeamHome = game.homeTeamId === teamId;
    const teamName = isTeamHome ? game.homeTeamName : game.awayTeamName;
    const opponentName = isTeamHome ? game.awayTeamName : game.homeTeamName;
    const teamScore = isTeamHome ? game.homeScore : game.awayScore;
    const opponentScore = isTeamHome ? game.awayScore : game.homeScore;
    const roundLabel = formatPlayoffBannerTitle(round, game.playoffLabel);
    const statusLabel = formatBannerGameStatus(game);

    let outcome: PlayoffBannerOutcome;
    let subtitle: string;

    if (game.status === "live") {
      outcome = { label: "In progress", tone: "live" };
      const liveMeta =
        game.periodLabel && game.clockRemaining
          ? `${game.periodLabel} · ${game.clockRemaining}`
          : game.timeLabel || game.dateLabel;
      subtitle = [liveMeta, game.rink].filter(Boolean).join(" · ");
    } else if (teamScore !== null && opponentScore !== null) {
      const suffix =
        game.status === "final_ot"
          ? " in OT"
          : game.status === "final_so"
            ? " in SO"
            : "";
      if (teamScore > opponentScore) {
        const winLabel =
          round === "gold"
            ? roundLabel === "Championship Game"
              ? "Tournament champions"
              : "Gold medal winners"
            : `Won ${teamScore}–${opponentScore}${suffix}`;
        outcome = { label: winLabel, tone: "win" };
        subtitle = [
          round === "gold" ? `Won ${teamScore}–${opponentScore}${suffix}` : null,
          game.dateLabel,
          game.rink,
        ]
          .filter(Boolean)
          .join(" · ");
      } else if (teamScore < opponentScore) {
        const lossLabel =
          round === "gold"
            ? roundLabel === "Championship Game"
              ? "Runner-up"
              : "Silver medal"
            : `Lost ${teamScore}–${opponentScore}${suffix}`;
        outcome = { label: lossLabel, tone: "loss" };
        subtitle = [
          round === "gold" ? `Lost ${teamScore}–${opponentScore}${suffix}` : null,
          game.dateLabel,
          game.rink,
        ]
          .filter(Boolean)
          .join(" · ");
      } else {
        outcome = { label: `Tied ${teamScore}–${opponentScore}`, tone: "tie" };
        subtitle = [game.dateLabel, game.rink].filter(Boolean).join(" · ");
      }
    } else {
      outcome = { label: statusLabel, tone: "tie" };
      subtitle = [game.dateLabel, game.rink].filter(Boolean).join(" · ");
    }

    return {
      kind: "playoff-score",
      round,
      roundLabel,
      game,
      isTeamHome,
      teamName,
      opponentName,
      teamScore,
      opponentScore,
      statusLabel,
      outcome,
      subtitle,
    };
  }

  // 2. Pre-first-completion states: do NOT show current rank before Game 1 finishes
  const completedTeamGames = teamGames.filter(isGameCompleted);
  if (completedTeamGames.length === 0) {
    const liveGame = teamGames.find((g) => g.status === "live") ?? null;
    if (liveGame) {
      return {
        kind: "in-progress",
        headline: "In progress",
        liveGame,
        subtitle:
          "First game is underway. Current rank will appear once Game 1 completes.",
      };
    }

    const nextGame = teamGames.find((g) => g.status === "scheduled") ?? null;
    const nextGameText = nextGame
      ? `First game ${nextGame.dateLabel}${nextGame.timeLabel ? ` · ${nextGame.timeLabel}` : ""}`
      : null;

    const subtitle = !tournamentStarted
      ? nextGameText
        ? `Tournament games have not started yet · ${nextGameText}`
        : "Tournament games have not started yet."
      : nextGameText
        ? `${nextGameText} · Current rank will appear after Game 1 completes.`
        : "First game has not started yet. Current rank will appear after Game 1 completes.";

    return {
      kind: "not-started",
      headline: "Not started",
      tournamentStarted,
      nextGame,
      subtitle,
    };
  }

  // 3. Normal round-robin rank display (>= 1 completed game)
  const shortName = trimTeamNameForCopy(teamRow.teamName);
  const rankSubtitle =
    liveProjection ??
    (teamRow.clinched
      ? `${shortName} clinched ${group?.name ?? "their group"} and advance to the semi-finals.`
      : spEnabled
        ? `${group?.name ?? "Tournament"} · ${teamRow.sp} SP earned · ${teamRow.pim} PIM`
        : `${group?.name ?? "Tournament"} · ${teamRow.pim} PIM`);

  return {
    kind: "rank",
    rank: teamRow.rank,
    rankOrdinal: formatOrdinal(teamRow.rank),
    subtitle: rankSubtitle,
  };
}
