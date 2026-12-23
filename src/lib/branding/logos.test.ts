import { describe, expect, it } from "vitest";
import {
  applyTournamentLogoMetadata,
  getTournamentMonogram,
  resolveTournamentLogo,
} from "@/lib/branding/logos";
import { U18C_GOLD_CLASSIC_RULES } from "@/lib/rules/presets";
import {
  getCandyCaneLivePreviewFixture,
  listAvailableTournaments,
  loadTournamentSnapshot,
} from "@/lib/store/tournament-store";
import type { TournamentSnapshot } from "@/lib/types";

function makeBaseSnapshot(
  overrides?: Partial<TournamentSnapshot>
): TournamentSnapshot {
  return {
    scheduleId: "999999",
    title: "Spring Invitational",
    seasonLabel: "2026-27 Tournament",
    dateRangeLabel: "Mar 1 - 4",
    sourceUrl: "https://games.pcaha.ca/schedules/999999",
    scrapedAt: "2026-12-22T12:00:00.000Z",
    pollingIntervalSeconds: 300,
    teams: [],
    games: [],
    groups: [],
    ruleSet: U18C_GOLD_CLASSIC_RULES,
    syncMeta: {
      source: "spordle-api",
      dataTier: "tier2-full",
      stale: false,
      lastError: null,
      daysScraped: 0,
    },
    ...overrides,
  };
}

describe("Tournament Branding Logo Registry", () => {
  it("resolves bundled logos for Gold Classic (202755) and Candy Cane (203665, candy-cane-preview)", () => {
    expect(resolveTournamentLogo("202755")).toEqual({
      logoUrl: "/logos/gold-classic.png",
      logoAlt: "CMHA Gold Classic Tournament logo",
      logoSurfaceHint: "light-pill",
    });

    expect(resolveTournamentLogo("203665")).toEqual({
      logoUrl: "/logos/candy-cane.png",
      logoAlt: "CMHA Candy Cane Tournament logo",
      logoSurfaceHint: "transparent",
    });

    expect(resolveTournamentLogo("candy-cane-preview")).toEqual({
      logoUrl: "/logos/candy-cane.png",
      logoAlt: "CMHA Candy Cane Tournament logo",
      logoSurfaceHint: "transparent",
    });
  });

  it("matches by title keywords when scheduleId is new and returns null for unknown tournaments", () => {
    expect(resolveTournamentLogo("300001", "2027 Gold Classic U18")).toMatchObject({
      logoUrl: "/logos/gold-classic.png",
    });
    expect(resolveTournamentLogo("300002", "Annual Candy Cane Jamboree")).toMatchObject({
      logoUrl: "/logos/candy-cane.png",
    });
    expect(resolveTournamentLogo("999999", "Spring Invitational")).toBeNull();
  });

  it("computes clean monogram initials for fallback badges", () => {
    expect(getTournamentMonogram("CMHA GOLD CLASSIC")).toBe("GC");
    expect(getTournamentMonogram("Candy Cane Tournament (Live Preview)")).toBe("CC");
    expect(getTournamentMonogram("Spring Invitational")).toBe("SI");
    expect(getTournamentMonogram("Classic")).toBe("CL");
  });

  it("preserves explicit snapshot logoUrl while filling missing configured metadata", () => {
    const custom = applyTournamentLogoMetadata(
      makeBaseSnapshot({
        scheduleId: "202755",
        logoUrl: "/logos/custom-gold.png",
      })
    );
    expect(custom.logoUrl).toBe("/logos/custom-gold.png");
    expect(custom.logoAlt).toBe("CMHA Gold Classic Tournament logo");

    const unknown = applyTournamentLogoMetadata(makeBaseSnapshot());
    expect(unknown.logoUrl).toBeUndefined();
  });

  it("enriches store snapshots, preview fixture, and tournament summary list with logos", async () => {
    const preview = getCandyCaneLivePreviewFixture();
    expect(preview.logoUrl).toBe("/logos/candy-cane.png");
    expect(preview.logoAlt).toMatch(/Candy Cane/i);

    const gold = await loadTournamentSnapshot("202755");
    expect(gold?.logoUrl).toBe("/logos/gold-classic.png");
    expect(gold?.logoSurfaceHint).toBe("light-pill");

    const list = await listAvailableTournaments();
    const goldSummary = list.find((t) => t.scheduleId === "202755");
    const candySummary = list.find((t) => t.scheduleId === "candy-cane-preview");
    expect(goldSummary?.logoUrl).toBe("/logos/gold-classic.png");
    expect(candySummary?.logoUrl).toBe("/logos/candy-cane.png");
  });
});
