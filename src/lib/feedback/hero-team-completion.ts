import { isGameCompleted } from "@/lib/engine/standings";
import { classifyPlayoffBannerRound } from "@/lib/engine/team-banner";
import type {
  ScrapedGame,
  TournamentLifecycleStatus,
  TournamentSnapshot,
} from "@/lib/types";

export interface HeroTeamCompletionParams {
  snapshot: TournamentSnapshot;
  pinnedTeamId: string | null | undefined;
  tournamentStatus?: TournamentLifecycleStatus;
}

const CONSOLATION_OR_BRONZE_PATTERN =
  /\b(bronze|consolation|placement|3rd|5th|7th)\b/i;

function isTeamInGame(game: ScrapedGame, teamId: string): boolean {
  return game.homeTeamId === teamId || game.awayTeamId === teamId;
}

function getTeamScoreOutcome(
  game: ScrapedGame,
  teamId: string
): "win" | "loss" | "tie" | "unknown" {
  if (game.homeScore === null || game.awayScore === null) return "unknown";
  const isHome = game.homeTeamId === teamId;
  const teamScore = isHome ? game.homeScore : game.awayScore;
  const oppScore = isHome ? game.awayScore : game.homeScore;
  if (teamScore > oppScore) return "win";
  if (teamScore < oppScore) return "loss";
  return "tie";
}

function isBronzeOrConsolationGame(game: ScrapedGame): boolean {
  return (
    game.isPlayoff &&
    Boolean(game.playoffLabel) &&
    CONSOLATION_OR_BRONZE_PATTERN.test(game.playoffLabel!)
  );
}

function isGoldOrChampionshipGame(game: ScrapedGame): boolean {
  return (
    game.isPlayoff && classifyPlayoffBannerRound(game.playoffLabel) === "gold"
  );
}

/**
 * Determines deterministically whether the user's chosen hero team (`pinnedTeamId`)
 * has finished its final game of the active tournament snapshot.
 *
 * Returns `false` while the hero team has not completed any game, still has any
 * scheduled or live game, has won an intermediate playoff round (QF/SF) awaiting
 * the next round, lost a Semi-Final while an uncompleted Bronze/Consolation game
 * remains, or finished round-robin in an active competitive tournament whose
 * playoff matchups have not yet been posted.
 */
export function hasHeroTeamFinishedTournament({
  snapshot,
  pinnedTeamId,
  tournamentStatus,
}: HeroTeamCompletionParams): boolean {
  if (!pinnedTeamId) return false;

  const allGames = snapshot.games;
  const teamGames = allGames.filter((g) => isTeamInGame(g, pinnedTeamId));

  // 1. Guard: hero team must have at least one completed game and zero remaining uncompleted games
  if (teamGames.length === 0) return false;
  if (!teamGames.some(isGameCompleted)) return false;
  if (teamGames.some((g) => !isGameCompleted(g))) return false;

  // 2. Festival mode has no playoff bracket: once all assigned games are final, team is done
  if (snapshot.ruleSet.standingsMode === "festival") {
    return true;
  }

  const allTournamentGamesCompleted =
    allGames.length > 0 && allGames.every(isGameCompleted);
  const allTournamentPlayoffGames = allGames.filter((g) => g.isPlayoff);
  const teamPlayoffGames = teamGames.filter((g) => g.isPlayoff);

  // 3. Hero team played at least one playoff game (all of which are completed by Step 1)
  if (teamPlayoffGames.length > 0) {
    // Completed any terminal playoff/medal/placement game (Gold, Championship, Bronze, Consolation, etc.)
    const hasCompletedTerminalPlayoff = teamPlayoffGames.some((g) => {
      const round = classifyPlayoffBannerRound(g.playoffLabel);
      return round === "gold" || round === null;
    });
    if (hasCompletedTerminalPlayoff) {
      return true;
    }

    // Inspect the highest/latest intermediate playoff game (semi-final > quarter-final)
    const latestPlayoff = [...teamPlayoffGames].sort((a, b) => {
      const rankOf = (g: ScrapedGame) => {
        const r = classifyPlayoffBannerRound(g.playoffLabel);
        if (r === "semi-final") return 2;
        if (r === "quarter-final") return 1;
        return 0;
      };
      const diff = rankOf(b) - rankOf(a);
      if (diff !== 0) return diff;
      return allGames.indexOf(b) - allGames.indexOf(a);
    })[0];

    const latestRound = classifyPlayoffBannerRound(latestPlayoff.playoffLabel);
    const outcome = getTeamScoreOutcome(latestPlayoff, pinnedTeamId);

    if (latestRound === "semi-final") {
      if (outcome === "win") {
        // Advanced to Gold/Championship: only done if tournament is entirely over with no pending Gold
        const hasCompletedGold = allTournamentPlayoffGames.some(
          (g) => isGoldOrChampionshipGame(g) && isGameCompleted(g)
        );
        return hasCompletedGold && allTournamentGamesCompleted;
      }

      if (outcome === "loss") {
        // Many tournaments schedule a Bronze/Consolation game for SF losers
        const hasUncompletedBronzeOrConsolation = allTournamentPlayoffGames.some(
          (g) => isBronzeOrConsolationGame(g) && !isGameCompleted(g)
        );
        if (hasUncompletedBronzeOrConsolation) {
          return false;
        }
        // If a Bronze game is already completed (without them), or the tournament is completed
        // with no Bronze game scheduled, their run is over.
        const hasCompletedGold = allTournamentPlayoffGames.some(
          (g) => isGoldOrChampionshipGame(g) && isGameCompleted(g)
        );
        return (
          hasCompletedGold ||
          allTournamentGamesCompleted ||
          tournamentStatus === "completed"
        );
      }

      return allTournamentGamesCompleted;
    }

    if (latestRound === "quarter-final") {
      if (outcome === "win") {
        // Advanced to Semi-Final: wait until next round completes
        return false;
      }
      if (outcome === "loss") {
        const hasUncompletedConsolation = allTournamentPlayoffGames.some(
          (g) => isBronzeOrConsolationGame(g) && !isGameCompleted(g)
        );
        return !hasUncompletedConsolation || allTournamentGamesCompleted;
      }
      return allTournamentGamesCompleted;
    }

    return allTournamentGamesCompleted;
  }

  // 4. Hero team played only round-robin games (no playoff games involving this team)
  if (allTournamentPlayoffGames.length > 0) {
    // Playoff matchups are already posted and do not include the hero team.
    // Confirm the hero team's owning group round-robin is complete (or all tournament games are complete).
    if (allTournamentGamesCompleted) {
      return true;
    }

    const owningGroup = snapshot.groups.find((g) =>
      g.teamIds.includes(pinnedTeamId)
    );
    if (!owningGroup) {
      return allTournamentGamesCompleted;
    }

    const groupTeamSet = new Set(owningGroup.teamIds);
    const owningGroupRrGames = allGames.filter(
      (g) =>
        !g.isPlayoff &&
        groupTeamSet.has(g.homeTeamId) &&
        groupTeamSet.has(g.awayTeamId)
    );
    return (
      owningGroupRrGames.length > 0 && owningGroupRrGames.every(isGameCompleted)
    );
  }

  // No playoff games exist in the snapshot: only consider finished if the whole tournament is completed
  if (allTournamentGamesCompleted && tournamentStatus === "completed") {
    return true;
  }

  return false;
}
