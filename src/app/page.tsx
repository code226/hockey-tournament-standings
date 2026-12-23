import {
  buildPlayoffBracket,
  computeAllGroupStandings,
} from "@/lib/engine/standings";
import { getDefaultTournamentConfig } from "@/lib/config/tournaments";
import {
  getCandyCaneLivePreviewFixture,
  listAvailableTournaments,
  loadTournamentSnapshot,
} from "@/lib/store/tournament-store";
import { TournamentApp } from "@/components/TournamentApp";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const defaultTournament = getDefaultTournamentConfig();
  const [tournaments, loadedSnapshot] = await Promise.all([
    listAvailableTournaments(),
    loadTournamentSnapshot(defaultTournament.scheduleId),
  ]);
  const initialSnapshot = loadedSnapshot ?? getCandyCaneLivePreviewFixture();
  const initialStandings = computeAllGroupStandings(initialSnapshot);
  const initialBracket = buildPlayoffBracket(initialSnapshot, initialStandings);

  return (
    <TournamentApp
      initialTournaments={tournaments}
      initialPayload={{
        snapshot: initialSnapshot,
        groupStandings: initialStandings,
        playoffBracket: initialBracket,
      }}
    />
  );
}
