export type StandingsMode = "competitive" | "festival";

export type GameStatus = "scheduled" | "live" | "final" | "final_ot" | "final_so";

export type TieBreakerCriterion =
  | "headToHead"
  | "mostWins"
  | "bestGoalAverage"
  | "fewestPim"
  | "coinToss";

export interface TournamentRuleSet {
  id: string;
  name: string;
  division: string;
  standingsMode: StandingsMode;
  points: {
    win: number;
    tie: number;
    loss: number;
  };
  sportsmanship: {
    enabled: boolean;
    points: number;
    maxPim: number;
    disqualifyingPenalties: string[];
  };
  mercyRule: {
    runningTimeLead: number;
    resumeStopTimeLead: number;
    minorStopMinutes: number;
    minorRunningMinutes: number;
  };
  goalAverage: {
    maxGoalDiffPerGame: number;
  };
  tieBreakers: {
    twoTeam: TieBreakerCriterion[];
    multiTeam: TieBreakerCriterion[];
  };
  playoffs: {
    topPerGroupAdvance: number;
    semiFinalPairings: [number, number][];
    reseedAfterSemis: boolean;
    higherSeedIsHome: boolean;
    overtimeSummary: string;
  };
  periods: {
    warmupMinutes: number;
    roundRobin: [number, number, number];
    playoff: [number, number, number];
  };
}

export interface PeriodScore {
  period: string;
  home: number | null;
  away: number | null;
}

export interface ScoringEvent {
  period: string;
  time: string;
  teamName: string;
  scorerJersey: string;
  assists: string[];
}

export interface PlayerPenaltyEvent {
  period: string;
  time: string;
  infraction: string;
  durationLabel?: string;
  minutes: number;
}

export interface PlayerGameStat {
  playerId?: string;
  jerseyNumber: string;
  playerName?: string;
  position?: string;
  isBench?: boolean;
  goals: number;
  assists: number;
  points: number;
  pim: number;
  penalties?: PlayerPenaltyEvent[];
}

export interface ComputedPlayerTournamentStat {
  playerKey: string;
  playerId?: string;
  jerseyNumber: string;
  playerName?: string;
  displayLabel: string;
  isBench?: boolean;
  teamId: string;
  teamName: string;
  groupId: string | null;
  groupName: string | null;
  gp: number;
  goals: number;
  assists: number;
  points: number;
  pim: number;
  penaltyCount: number;
}

export interface TeamGamePenaltySummary {
  pim: number;
  regularTimePim?: number;
  penaltyOccurrences?: number;
  sportsmanshipAwarded?: number;
  hasDisqualifyingPenalty: boolean;
  disqualifyingNote?: string;
}

export interface ScrapedGame {
  id: string;
  spordleGameId?: number;
  gameNumber: string;
  dateLabel: string;
  isoDate: string;
  startTimeIso?: string;
  updatedAt?: string;
  timeLabel: string;
  status: GameStatus;
  statusRaw: string;
  periodLabel?: string;
  clockRemaining?: string;
  venue: string;
  rink: string;
  playoffLabel: string | null;
  isPlayoff: boolean;
  awayTeamId: string;
  awayTeamName: string;
  awayLogoUrl?: string;
  awayScore: number | null;
  homeTeamId: string;
  homeTeamName: string;
  homeLogoUrl?: string;
  homeScore: number | null;
  // Optional Tier 2 game report data (populated when full boxscore is available)
  periodScores?: PeriodScore[];
  scoring?: ScoringEvent[];
  awayPenalties?: TeamGamePenaltySummary;
  homePenalties?: TeamGamePenaltySummary;
  awayPlayerStats?: PlayerGameStat[];
  homePlayerStats?: PlayerGameStat[];
}

export interface ScrapedTeamStanding {
  teamId: string;
  teamName: string;
  logoUrl?: string;
  gp: number;
  w: number;
  rw: number;
  otw: number;
  sow: number;
  t: number;
  l: number;
  rl: number;
  otl: number;
  sol: number;
  sp: number | null;
  pts: number;
  gf: number;
  ga: number;
  diff: number;
  pim: number;
  pimPerGp: string;
}

export interface TournamentGroup {
  id: string;
  name: string;
  teamIds: string[];
}

export type TournamentLifecycleStatus =
  | "upcoming"
  | "in-progress"
  | "completed"
  | "unknown";

export interface TournamentPollingPolicy {
  /** True when at least one supported tournament is currently in progress. */
  hasLiveTournament: boolean;
  /** True when the requested/current tournament itself is currently in progress. */
  isTournamentLive: boolean;
  /** Lifecycle status of the requested/current tournament. */
  tournamentStatus: TournamentLifecycleStatus;
  /** Schedule IDs of all supported tournaments currently in progress. */
  liveScheduleIds: string[];
  /** True when automatic backend Spordle scraping is active. */
  scrapingActive: boolean;
  /** Backend Spordle scrape cadence in seconds (300s when live, null when stopped). */
  scrapeIntervalSeconds: number | null;
  /** Frontend query cadence in seconds (60s when live, 86400s when idle). */
  frontendPollIntervalSeconds: number;
  /** Earliest ISO timestamp when an upcoming supported tournament begins, if any. */
  nextTournamentStartAt: string | null;
}

export interface SupportedTournamentConfig {
  scheduleId: string;
  sourceUrl: string;
  name: string;
  ruleSet: TournamentRuleSet;
  groupNames?: string[];
  explicitGroups?: TournamentGroup[];
  startDate?: string;
  endDate?: string;
  timeZone?: string;
  pollingIntervalSeconds: number;
  enabled: boolean;
  isDefault?: boolean;
}

export type TournamentLogoSurfaceHint = "light-pill" | "transparent";

export interface TournamentSnapshot {
  scheduleId: string;
  title: string;
  seasonLabel: string;
  dateRangeLabel: string;
  startDate?: string;
  endDate?: string;
  timeZone?: string;
  sourceUrl: string;
  logoUrl?: string;
  logoAlt?: string;
  logoSurfaceHint?: TournamentLogoSurfaceHint;
  scrapedAt: string;
  pollingIntervalSeconds: number;
  teams: ScrapedTeamStanding[];
  games: ScrapedGame[];
  groups: TournamentGroup[];
  ruleSet: TournamentRuleSet;
  coinTossOverrides?: Record<string, string[]>;
  syncMeta: {
    source: "spordle-api" | "pcaha-public-scrape" | "fixture";
    dataTier: "tier1-public" | "tier2-full";
    stale: boolean;
    lastError: string | null;
    daysScraped: number;
  };
}

export interface ComputedTeamStanding {
  rank: number;
  teamId: string;
  teamName: string;
  logoUrl?: string;
  gp: number;
  w: number;
  l: number;
  t: number;
  sp: number;
  pts: number;
  rawGf: number;
  rawGa: number;
  cappedGf: number;
  cappedGa: number;
  goalAvg: number;
  goalAvgFormatted: string;
  pim: number;
  tieBreakReason: string | null;
  isCoinTossPending: boolean;
  clinched: boolean;
  eliminated: boolean;
}

export interface ComputedGroupStandings {
  groupId: string;
  groupName: string;
  rows: ComputedTeamStanding[];
  clinchedTeamId: string | null;
  clinchedMessage: string | null;
  roundRobinGamesTotal: number;
  roundRobinGamesCompleted: number;
}

export interface LastGameScenario {
  label: string;
  outcome: string;
  tone: "positive" | "neutral";
}

export interface PlayoffBracketMatchup {
  id: string;
  round: "quarter-final" | "semi-final" | "bronze" | "gold";
  label: string;
  homeSeed?: number;
  homeTeamName: string;
  homeScore: number | null;
  awaySeed?: number;
  awayTeamName: string;
  awayScore: number | null;
  status: GameStatus;
  dateLabel?: string;
  timeLabel?: string;
  venue?: string;
  gameId?: string;
}

export type PlatformStyle = "ios" | "material3" | "web";
export type PlatformPreference = "auto" | PlatformStyle;

export type SpBacktestMode = "prorated" | "zero" | "full";

export interface TournamentReplayDay {
  key: string;
  label: string;
  gameCount: number;
  roundRobinCount: number;
  playoffCount: number;
}

export interface TeamDayDelta {
  teamId: string;
  rankDelta: number; // positive = moved up (e.g., 3rd -> 1st = +2)
  ptsDelta: number;
  gpDelta: number;
  prevRank: number | null;
  prevPts: number | null;
}

export interface TeamGameAuditRow {
  gameId: string;
  gameNumber: string;
  dateLabel: string;
  opponentName: string;
  isHome: boolean;
  goalsFor: number;
  goalsAgainst: number;
  cappedGf: number;
  cappedGa: number;
  capApplied: boolean;
  result: "W" | "L" | "T";
  gamePts: number;
  spNote: string;
}

export interface TeamCalculationAudit {
  teamId: string;
  teamName: string;
  groupName: string;
  asOfLabel: string;
  rank: number;
  gp: number;
  w: number;
  l: number;
  t: number;
  sp: number;
  pts: number;
  rawGf: number;
  rawGa: number;
  cappedGf: number;
  cappedGa: number;
  goalAvgFormatted: string;
  pim: number;
  pointsFormula: string;
  goalAvgFormula: string;
  tieBreakReason: string | null;
  sportsmanshipEnabled: boolean;
  spIsEstimated: boolean;
  spBacktestMode: SpBacktestMode;
  pimNote: string;
  games: TeamGameAuditRow[];
}
