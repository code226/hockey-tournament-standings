import { describe, expect, it } from "vitest";
import {
  buildPcahaScheduleUrl,
  DEFAULT_POLLING_INTERVAL_SECONDS,
  getDefaultTournamentConfig,
  getSupportedTournaments,
  getTournamentConfig,
  parsePcahaScheduleId,
} from "@/lib/config/tournaments";

describe("Supported Tournaments Registry", () => {
  it("parses canonical schedule IDs from numeric IDs and PCAHA URLs", () => {
    expect(parsePcahaScheduleId("202755")).toBe("202755");
    expect(parsePcahaScheduleId("  202755  ")).toBe("202755");
    expect(parsePcahaScheduleId("https://games.pcaha.ca/schedules/202755")).toBe("202755");
    expect(parsePcahaScheduleId("https://games.pcaha.ca/schedules/202755/")).toBe("202755");
    expect(
      parsePcahaScheduleId("https://games.pcaha.ca/schedules/202755?tab=standings")
    ).toBe("202755");
    expect(parsePcahaScheduleId("invalid-id")).toBeNull();
    expect(parsePcahaScheduleId("https://games.pcaha.ca/teams/12345")).toBeNull();
    expect(parsePcahaScheduleId("")).toBeNull();
  });

  it("configures 202755 (CMHA Gold Classic) as the default supported tournament", () => {
    const supported = getSupportedTournaments();
    expect(supported.length).toBeGreaterThanOrEqual(1);

    const def = getDefaultTournamentConfig();
    expect(def.scheduleId).toBe("202755");
    expect(def.name).toBe("CMHA Gold Classic");
    expect(def.sourceUrl).toBe(buildPcahaScheduleUrl("202755"));
    expect(def.groupNames).toEqual([
      "Gold Group",
      "Blue Group",
      "Black Group",
      "White Group",
    ]);
    expect(def.pollingIntervalSeconds).toBe(DEFAULT_POLLING_INTERVAL_SECONDS);
    expect(def.enabled).toBe(true);
  });

  it("resolves tournament config by ID or full URL and rejects unsupported IDs", () => {
    const byId = getTournamentConfig("202755");
    const byUrl = getTournamentConfig("https://games.pcaha.ca/schedules/202755");
    expect(byId).not.toBeNull();
    expect(byUrl).toEqual(byId);

    const abbotsford = getTournamentConfig("https://games.pcaha.ca/schedules/201544");
    expect(abbotsford?.scheduleId).toBe("201544");
    expect(abbotsford?.name).toBe("Abbotsford U15 Rec Tournament");

    const piratesCup = getTournamentConfig("https://games.pcaha.ca/schedules/204458");
    expect(piratesCup?.scheduleId).toBe("204458");
    expect(piratesCup?.name).toBe("Pirates Cup Tournament - U15 C");

    const merritt = getTournamentConfig("https://games.pcaha.ca/schedules/203850");
    expect(merritt?.scheduleId).toBe("203850");
    expect(merritt?.name).toBe("Merritt U18 Rec Tournament");
    expect(merritt?.ruleSet.sportsmanship.enabled).toBe(false);

    expect(getTournamentConfig("999999")).toBeNull();
    expect(getTournamentConfig("https://games.pcaha.ca/schedules/999999")).toBeNull();
    expect(getTournamentConfig("not-a-schedule")).toBeNull();
  });
});
