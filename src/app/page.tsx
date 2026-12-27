import { cookies } from "next/headers";
import {
  buildPlayoffBracket,
  computeAllGroupStandings,
} from "@/lib/engine/standings";
import {
  getDefaultTournamentConfig,
  getSupportedTournaments,
  getTournamentConfig,
} from "@/lib/config/tournaments";
import {
  resolveInitialPreferencesFromCookies,
  resolvePinnedTeamForSnapshot,
} from "@/lib/preferences/user-preferences";
import {
  listAvailableTournamentsWithOnboardingTeams,
  loadTournamentSnapshot,
} from "@/lib/store/tournament-store";
import { applyTournamentLogoMetadata } from "@/lib/branding/logos";
import { TournamentApp } from "@/components/TournamentApp";
import type { TournamentSnapshot } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const cookieStore = await cookies();
  const supported = getSupportedTournaments();
  const cookiePrefs = resolveInitialPreferencesFromCookies(
    cookieStore,
    supported.map((t) => t.scheduleId)
  );

  const selectedConfig =
    (cookiePrefs.scheduleId
      ? getTournamentConfig(cookiePrefs.scheduleId)
      : null) ?? getDefaultTournamentConfig();

  const {
    tournaments,
    onboardingTeamsBySchedule,
    polling: initialPolling,
    snapshotsBySchedule,
  } = await listAvailableTournamentsWithOnboardingTeams({
    currentScheduleId: selectedConfig.scheduleId,
  });

  const loadedSnapshot =
    snapshotsBySchedule.get(selectedConfig.scheduleId) ??
    (await loadTournamentSnapshot(selectedConfig.scheduleId));

  const initialSnapshot: TournamentSnapshot =
    loadedSnapshot ??
    applyTournamentLogoMetadata({
      scheduleId: selectedConfig.scheduleId,
      title: selectedConfig.name,
      seasonLabel: "Tournament",
      dateRangeLabel: "",
      startDate: selectedConfig.startDate,
      endDate: selectedConfig.endDate,
      timeZone: selectedConfig.timeZone,
      sourceUrl: selectedConfig.sourceUrl,
      scrapedAt: new Date().toISOString(),
      pollingIntervalSeconds: selectedConfig.pollingIntervalSeconds,
      teams: [],
      games: [],
      groups: selectedConfig.explicitGroups ?? [],
      ruleSet: selectedConfig.ruleSet,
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
  const initialPinnedTeamId = resolvePinnedTeamForSnapshot(
    initialSnapshot,
    cookiePrefs.pinnedTeamId
  );

  return (
    <TournamentApp
      initialTournaments={tournaments}
      initialPayload={{
        snapshot: initialSnapshot,
        groupStandings: initialStandings,
        playoffBracket: initialBracket,
        polling: initialPolling,
      }}
      initialHasOnboarded={cookiePrefs.hasOnboarded}
      initialPinnedTeamId={initialPinnedTeamId}
      initialOnboardingTeams={
        cookiePrefs.hasOnboarded ? undefined : onboardingTeamsBySchedule
      }
    />
  );
}
