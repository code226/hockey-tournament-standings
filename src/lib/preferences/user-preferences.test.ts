import { describe, expect, it } from "vitest";
import { U18C_GOLD_CLASSIC_RULES } from "@/lib/rules/presets";
import {
  formatLastTeamCookieValue,
  normalizeSupportedScheduleId,
  parseLastTeamCookieValue,
  PREF_KEYS,
  readClientPreferences,
  resolveInitialPreferencesFromCookies,
  resolveOwningGroupId,
  resolvePinnedTeamForSnapshot,
  serializePreferenceCookie,
  writeOnboardingCompletion,
  writePinnedTeamPreference,
  writeSelectedTournamentPreference,
  type CookieStoreLike,
  type StorageLike,
} from "@/lib/preferences/user-preferences";
import type { TournamentSnapshot } from "@/lib/types";

class MemoryStorage implements StorageLike {
  readonly map = new Map<string, string>();
  shouldThrow = false;

  getItem(key: string): string | null {
    if (this.shouldThrow) throw new Error("Storage disabled");
    return this.map.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.shouldThrow) throw new Error("QuotaExceededError");
    this.map.set(key, value);
  }
}

function makeCookieStore(entries: Record<string, string>): CookieStoreLike {
  return {
    get(name: string) {
      return name in entries ? { value: entries[name] } : undefined;
    },
  };
}

function makeSnapshot(overrides?: Partial<TournamentSnapshot>): TournamentSnapshot {
  return {
    scheduleId: "204458",
    title: "PIRATES CUP TOURNAMENT - U15 C",
    seasonLabel: "2026-27",
    dateRangeLabel: "Dec 27 - 30",
    sourceUrl: "https://games.pcaha.ca/schedules/204458",
    scrapedAt: "2026-12-27T00:00:00.000Z",
    pollingIntervalSeconds: 300,
    teams: [
      {
        teamId: "100",
        teamName: "Burnaby U15 C1",
        gp: 0,
        w: 0,
        rw: 0,
        otw: 0,
        sow: 0,
        t: 0,
        l: 0,
        rl: 0,
        otl: 0,
        sol: 0,
        sp: 0,
        pts: 0,
        gf: 0,
        ga: 0,
        diff: 0,
        pim: 0,
        pimPerGp: "0.0",
      },
      {
        teamId: "200",
        teamName: "Coquitlam U15 C2",
        gp: 0,
        w: 0,
        rw: 0,
        otw: 0,
        sow: 0,
        t: 0,
        l: 0,
        rl: 0,
        otl: 0,
        sol: 0,
        sp: 0,
        pts: 0,
        gf: 0,
        ga: 0,
        diff: 0,
        pim: 0,
        pimPerGp: "0.0",
      },
      {
        teamId: "300",
        teamName: "Port Moody U15 C2",
        gp: 0,
        w: 0,
        rw: 0,
        otw: 0,
        sow: 0,
        t: 0,
        l: 0,
        rl: 0,
        otl: 0,
        sol: 0,
        sp: 0,
        pts: 0,
        gf: 0,
        ga: 0,
        diff: 0,
        pim: 0,
        pimPerGp: "0.0",
      },
    ],
    games: [],
    groups: [
      { id: "group-a", name: "Group A", teamIds: ["100", "200"] },
      { id: "group-b", name: "Group B", teamIds: ["300"] },
    ],
    ruleSet: U18C_GOLD_CLASSIC_RULES,
    syncMeta: {
      source: "spordle-api",
      dataTier: "tier2-full",
      stale: false,
      lastError: null,
      daysScraped: 4,
    },
    ...overrides,
  };
}

const SUPPORTED = ["202755", "201544", "204458", "203850"];

describe("user-preferences", () => {
  it("identifies a first-time visitor when no cookies are present", () => {
    const resolved = resolveInitialPreferencesFromCookies(
      makeCookieStore({}),
      SUPPORTED
    );
    expect(resolved).toEqual({
      scheduleId: null,
      pinnedTeamId: null,
      hasOnboarded: false,
    });
  });

  it("restores saved tournament and matching pinned team from SSR cookies", () => {
    const resolved = resolveInitialPreferencesFromCookies(
      makeCookieStore({
        [PREF_KEYS.lastTournament]: "204458",
        [PREF_KEYS.onboarded]: "1",
        [PREF_KEYS.lastTeamCookie]: formatLastTeamCookieValue("204458", "300"),
      }),
      SUPPORTED
    );
    expect(resolved).toEqual({
      scheduleId: "204458",
      pinnedTeamId: "300",
      hasOnboarded: true,
    });
  });

  it("ignores mismatched hts_last_team cookie when scheduleId differs", () => {
    const resolved = resolveInitialPreferencesFromCookies(
      makeCookieStore({
        [PREF_KEYS.lastTournament]: "203850",
        [PREF_KEYS.onboarded]: "1",
        [PREF_KEYS.lastTeamCookie]: "204458:300",
      }),
      SUPPORTED
    );
    expect(resolved).toEqual({
      scheduleId: "203850",
      pinnedTeamId: null,
      hasOnboarded: true,
    });
  });

  it("falls back safely when cookie contains an unsupported or removed tournament ID", () => {
    const resolved = resolveInitialPreferencesFromCookies(
      makeCookieStore({
        [PREF_KEYS.lastTournament]: "999999",
      }),
      SUPPORTED
    );
    expect(resolved).toEqual({
      scheduleId: null,
      pinnedTeamId: null,
      hasOnboarded: false,
    });
  });

  it("treats explicit hts_onboarded=1 as onboarded even if stored tournament was removed", () => {
    const resolved = resolveInitialPreferencesFromCookies(
      makeCookieStore({
        [PREF_KEYS.lastTournament]: "200733",
        [PREF_KEYS.onboarded]: "1",
      }),
      SUPPORTED
    );
    expect(resolved).toEqual({
      scheduleId: null,
      pinnedTeamId: null,
      hasOnboarded: true,
    });
  });

  it("parses URL-encoded and raw last-team cookie values cleanly", () => {
    expect(parseLastTeamCookieValue("204458:179628")).toEqual({
      scheduleId: "204458",
      teamId: "179628",
    });
    expect(parseLastTeamCookieValue("204458%3A179628")).toEqual({
      scheduleId: "204458",
      teamId: "179628",
    });
    expect(parseLastTeamCookieValue("invalid")).toBeNull();
    expect(parseLastTeamCookieValue("notnum:123")).toBeNull();
    expect(parseLastTeamCookieValue(":123")).toBeNull();
    expect(parseLastTeamCookieValue("204458:")).toBeNull();
  });

  it("normalizes PCAHA schedule URLs or raw numeric IDs against supported tournaments", () => {
    expect(
      normalizeSupportedScheduleId(
        "https://games.pcaha.ca/schedules/204458",
        SUPPORTED
      )
    ).toBe("204458");
    expect(normalizeSupportedScheduleId("203850", SUPPORTED)).toBe("203850");
    expect(normalizeSupportedScheduleId("111111", SUPPORTED)).toBeNull();
  });

  it("writes onboarding completion and tournament switches to both localStorage and cookies", () => {
    const storage = new MemoryStorage();
    const writtenCookies: Record<string, string> = {};
    const cookieWriter = (name: string, value: string) => {
      writtenCookies[name] = value;
    };

    writeOnboardingCompletion("204458", "300", storage, cookieWriter);

    expect(storage.getItem(PREF_KEYS.lastTournament)).toBe("204458");
    expect(storage.getItem(PREF_KEYS.onboarded)).toBe("1");
    expect(storage.getItem(PREF_KEYS.teamForSchedule("204458"))).toBe("300");
    expect(writtenCookies).toEqual({
      [PREF_KEYS.lastTournament]: "204458",
      [PREF_KEYS.onboarded]: "1",
      [PREF_KEYS.lastTeamCookie]: "204458:300",
    });

    writeSelectedTournamentPreference("203850", storage, cookieWriter);
    expect(storage.getItem(PREF_KEYS.lastTournament)).toBe("203850");
    expect(writtenCookies[PREF_KEYS.lastTournament]).toBe("203850");

    writePinnedTeamPreference("203850", "178789", storage, cookieWriter);
    expect(storage.getItem(PREF_KEYS.teamForSchedule("203850"))).toBe("178789");
    expect(writtenCookies[PREF_KEYS.lastTeamCookie]).toBe("203850:178789");
  });

  it("reads localStorage fallback cleanly and handles throwing storage", () => {
    const storage = new MemoryStorage();
    storage.setItem(PREF_KEYS.lastTournament, "201544");
    storage.setItem(PREF_KEYS.teamForSchedule("201544"), "555");

    expect(readClientPreferences(storage, SUPPORTED)).toEqual({
      scheduleId: "201544",
      pinnedTeamId: "555",
      hasOnboarded: true,
    });

    storage.shouldThrow = true;
    expect(readClientPreferences(storage, SUPPORTED)).toEqual({
      scheduleId: null,
      pinnedTeamId: null,
      hasOnboarded: false,
    });
  });

  it("serializes cookies with SameSite=Lax, Path=/, and optional Secure flag", () => {
    expect(
      serializePreferenceCookie("hts_last_tournament", "204458", {
        maxAgeSeconds: 3600,
        secure: false,
      })
    ).toBe("hts_last_tournament=204458; Path=/; Max-Age=3600; SameSite=Lax");

    expect(
      serializePreferenceCookie("hts_last_team", "204458:300", {
        maxAgeSeconds: 3600,
        secure: true,
      })
    ).toBe(
      "hts_last_team=204458%3A300; Path=/; Max-Age=3600; SameSite=Lax; Secure"
    );
  });

  it("resolves pinned team and owning group deterministically", () => {
    const snap = makeSnapshot();

    expect(resolvePinnedTeamForSnapshot(snap, "300", "100")).toBe("300");
    expect(resolvePinnedTeamForSnapshot(snap, "999", "100")).toBe("100");
    expect(resolvePinnedTeamForSnapshot(snap, null, null)).toBe("200"); // Coquitlam fallback

    expect(resolveOwningGroupId(snap, "300", "group-a")).toBe("group-b");
    expect(resolveOwningGroupId(snap, "999", "group-b")).toBe("group-b");
    expect(resolveOwningGroupId(snap, null, "missing")).toBe("group-a");
  });
});
