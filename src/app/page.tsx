import {
  buildPlayoffBracket,
  computeAllGroupStandings,
} from "@/lib/engine/standings";
import { getDefaultTournamentConfig } from "@/lib/config/tournaments";
import {
  listAvailableTournaments,
  loadTournamentSnapshot,
} from "@/lib/store/tournament-store";
import { applyTournamentLogoMetadata } from "@/lib/branding/logos";
import { TournamentApp } from "@/components/TournamentApp";
import type { TournamentSnapshot } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const defaultTournament = getDefaultTournamentConfig();
  const [tournaments, loadedSnapshot] = await Promise.all([
    listAvailableTournaments(),
    loadTournamentSnapshot(defaultTournament.scheduleId),
  ]);
  const initialSnapshot: TournamentSnapshot =
    loadedSnapshot ??
    applyTournamentLogoMetadata({
      scheduleId: defaultTournament.scheduleId,
      title: defaultTournament.name,
      seasonLabel: "Tournament",
      dateRangeLabel: "",
      sourceUrl: defaultTournament.sourceUrl,
      scrapedAt: new Date().toISOString(),
      pollingIntervalSeconds: defaultTournament.pollingIntervalSeconds,
      teams: [],
      games: [],
      groups: defaultTournament.explicitGroups ?? [],
      ruleSet: defaultTournament.ruleSet,
      syncMeta: {
        source: "spordle-api",
        dataTier: "tier2-full",
        stale: false,
        lastError: null,
        daysScraped: 0,
      },
    });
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
