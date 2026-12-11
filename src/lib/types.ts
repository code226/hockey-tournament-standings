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

export interface TeamGamePenaltySummary {
  pim: number;
  hasDisqualifyingPenalty: boolean;
  disqualifyingNote?: string;
}

export interface ScrapedGame {
  id: string;
  gameNumber: string;
  dateLabel: string;
  isoDate: string;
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

export interface TournamentSnapshot {
  scheduleId: string;
  title: string;
  seasonLabel: string;
  dateRangeLabel: string;
  sourceUrl: string;
  scrapedAt: string;
  pollingIntervalSeconds: number;
  teams: ScrapedTeamStanding[];
  games: ScrapedGame[];
  groups: TournamentGroup[];
  ruleSet: TournamentRuleSet;
  coinTossOverrides?: Record<string, string[]>;
  syncMeta: {
    source: "pcaha-public-scrape" | "fixture";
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
  round: "semi-final" | "bronze" | "gold";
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
