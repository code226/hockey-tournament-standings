import type { TournamentRuleSet } from "@/lib/types";

/**
 * Official 2026 U18C Gold Classic Tournament Rules preset
 * Derived from 2026-U18C-Gold-Classic-Tournament-Rules-.pdf
 */
export const U18C_GOLD_CLASSIC_RULES: TournamentRuleSet = {
  id: "u18c-gold-classic-2026",
  name: "2026 U18C Gold Classic Rules",
  division: "U18C",
  standingsMode: "competitive",
  points: {
    win: 2,
    tie: 1,
    loss: 0,
  },
  sportsmanship: {
    enabled: true,
    points: 1,
    maxPim: 12,
    disqualifyingPenalties: [
      "Major",
      "Misconduct",
      "Game Misconduct",
      "Gross Misconduct",
      "Match",
    ],
  },
  mercyRule: {
    runningTimeLead: 6,
    resumeStopTimeLead: 5,
    minorStopMinutes: 2,
    minorRunningMinutes: 3,
  },
  goalAverage: {
    maxGoalDiffPerGame: 6,
  },
  tieBreakers: {
    twoTeam: [
      "headToHead",
      "mostWins",
      "bestGoalAverage",
      "fewestPim",
      "coinToss",
    ],
    multiTeam: ["bestGoalAverage", "fewestPim", "coinToss"],
  },
  playoffs: {
    topPerGroupAdvance: 1,
    semiFinalPairings: [
      [1, 4],
      [2, 3],
    ],
    reseedAfterSemis: true,
    higherSeedIsHome: true,
    overtimeSummary: "5 min 4-on-4 sudden death → 3-shooter NHL shootout",
  },
  periods: {
    warmupMinutes: 5,
    roundRobin: [15, 20, 20],
    playoff: [15, 20, 20],
  },
};

export const U15C_TOURNAMENT_RULES: TournamentRuleSet = {
  ...U18C_GOLD_CLASSIC_RULES,
  id: "pcaha-u15c-2026",
  name: "2026 PCAHA U15C Tournament Rules",
  division: "U15C",
  standingsMode: "competitive",
};

export const U18C_MERRITT_RULES: TournamentRuleSet = {
  ...U18C_GOLD_CLASSIC_RULES,
  id: "merritt-u18c-2026",
  name: "2026 Merritt U18 Rec Tournament Rules",
  division: "U18C",
  standingsMode: "competitive",
  sportsmanship: {
    ...U18C_GOLD_CLASSIC_RULES.sportsmanship,
    enabled: false,
  },
};

export const CANDY_CANE_U9_RULES: TournamentRuleSet = {
  ...U18C_GOLD_CLASSIC_RULES,
  id: "candy-cane-u9-2026",
  name: "2026 Candy Cane Tournament Rules (U9)",
  division: "U9",
  standingsMode: "competitive",
  sportsmanship: {
    ...U18C_GOLD_CLASSIC_RULES.sportsmanship,
    maxPim: 10,
  },
};

export function getRuleSetForSchedule(scheduleId: string): TournamentRuleSet {
  if (scheduleId === "203665") {
    return CANDY_CANE_U9_RULES;
  }
  if (scheduleId === "201544" || scheduleId === "204458") {
    return U15C_TOURNAMENT_RULES;
  }
  if (scheduleId === "203850") {
    return U18C_MERRITT_RULES;
  }
  return U18C_GOLD_CLASSIC_RULES;
}
