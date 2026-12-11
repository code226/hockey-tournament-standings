import {
  buildPlayoffBracket,
  computeAllGroupStandings,
} from "@/lib/engine/standings";
import {
  getCandyCaneLivePreviewFixture,
  listAvailableTournaments,
  loadTournamentSnapshot,
} from "@/lib/store/tournament-store";
import { TournamentApp } from "@/components/TournamentApp";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const tournaments = listAvailableTournaments();
  // Default to the real scraped U18C Gold Classic (202755) if present, else live preview
  const initialSnapshot =
    loadTournamentSnapshot("202755") ?? getCandyCaneLivePreviewFixture();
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
