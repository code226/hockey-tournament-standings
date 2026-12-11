import fs from "fs";
import { chromium, type Browser, type Page } from "playwright-core";
import type {
  GameStatus,
  ScrapedGame,
  ScrapedTeamStanding,
  TournamentGroup,
  TournamentSnapshot,
} from "@/lib/types";
import { getRuleSetForSchedule } from "@/lib/rules/presets";

const DEFAULT_CHROME_CANDIDATES = [
  process.env.PLAYWRIGHT_CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter((p): p is string => Boolean(p));

export function resolveChromeExecutable(): string {
  for (const candidate of DEFAULT_CHROME_CANDIDATES) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(
    "Could not locate a Chrome/Chromium binary. Set PLAYWRIGHT_CHROME_PATH to your browser executable."
  );
}

export function parseGameStatus(raw: string): GameStatus {
  const upper = raw.trim().toUpperCase();
  if (upper.includes("FINAL/SO") || upper === "SO") return "final_so";
  if (upper.includes("FINAL/OT") || upper === "OT") return "final_ot";
  if (upper.includes("FINAL")) return "final";
  if (
    upper.includes("LIVE") ||
    upper.includes("IN PROGRESS") ||
    upper.includes("1ST") ||
    upper.includes("2ND") ||
    upper.includes("3RD")
  ) {
    return "live";
  }
  return "scheduled";
}

export function normalizeDayLabel(raw: string): string {
  const cleaned = raw.replace(/\s+/g, "").trim();
  const m = cleaned.match(/^(Mo|Tu|We|Th|Fr|Sa|Su)(\d{1,2})$/i);
  if (!m) return raw.replace(/\s+/g, " ").trim();
  const map: Record<string, string> = {
    mo: "Mon",
    tu: "Tue",
    we: "Wed",
    th: "Thu",
    fr: "Fri",
    sa: "Sat",
    su: "Sun",
  };
  const day = map[m[1].toLowerCase()] ?? m[1];
  return `${day} ${m[2]}`;
}

export function isPlayoffLabel(label: string | null): boolean {
  if (!label) return false;
  const trimmed = label.trim();
  // Exclude bare game status strings like "FINAL", "FINAL/OT", "FINAL/SO"
  if (/^final(\/(ot|so))?$/i.test(trimmed)) return false;
  return /\b(semi[\s-]*final|quarter[\s-]*final|gold\s+medal|bronze\s+medal|medal\s+game|championship|playoff|consolation)\b/i.test(
    trimmed
  );
}

export function splitVenueAndRink(venueRaw: string): {
  venue: string;
  rink: string;
} {
  const cleaned = venueRaw.split("·")[0]?.trim() || venueRaw.trim();
  const dashMatch = cleaned.match(/^(.*?)\s*-\s*([A-Za-z0-9 #]+)$/);
  if (dashMatch) {
    const base = dashMatch[1].trim();
    const rinkPart = dashMatch[2].trim();
    const rinkLabel = /^\d+$/.test(rinkPart) ? `Rink ${rinkPart}` : rinkPart;
    return { venue: base, rink: rinkLabel };
  }
  return { venue: cleaned, rink: cleaned };
}

/**
 * Infers round-robin tournament groups via connected components of non-playoff games.
 * In pool-play tournaments (like the 20-team U18C Gold Classic), teams only play opponents
 * within their assigned pool during round-robin, so connected components recover exact pools.
 */
export function inferGroupsFromGames(
  teams: ScrapedTeamStanding[],
  games: ScrapedGame[],
  groupNames: string[] = ["Group A", "Group B", "Group C", "Group D", "Group E"]
): TournamentGroup[] {
  if (teams.length === 0) return [];

  const rrGames = games.filter((g) => !g.isPlayoff);
  const adj = new Map<string, Set<string>>();
  for (const t of teams) {
    adj.set(t.teamId, new Set());
  }
  for (const g of rrGames) {
    if (!adj.has(g.homeTeamId)) adj.set(g.homeTeamId, new Set());
    if (!adj.has(g.awayTeamId)) adj.set(g.awayTeamId, new Set());
    adj.get(g.homeTeamId)!.add(g.awayTeamId);
    adj.get(g.awayTeamId)!.add(g.homeTeamId);
  }

  const visited = new Set<string>();
  const components: string[][] = [];

  for (const t of teams) {
    if (visited.has(t.teamId)) continue;
    const queue = [t.teamId];
    const comp: string[] = [];
    visited.add(t.teamId);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      comp.push(cur);
      for (const nxt of adj.get(cur) ?? []) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          queue.push(nxt);
        }
      }
    }
    components.push(comp);
  }

  // Sort components largest-first, then alphabetically by top team for deterministic naming
  const teamNameMap = new Map(teams.map((t) => [t.teamId, t.teamName]));
  components.sort((a, b) => {
    if (b.length !== a.length) return b.length - a.length;
    const aMin = a.map((id) => teamNameMap.get(id) ?? id).sort()[0] ?? "";
    const bMin = b.map((id) => teamNameMap.get(id) ?? id).sort()[0] ?? "";
    return aMin.localeCompare(bMin);
  });

  // If everything is in 1 component (no games yet or single pool), return single group
  if (components.length === 1) {
    return [
      {
        id: "group-a",
        name: groupNames[0] ?? "Group A",
        teamIds: components[0],
      },
    ];
  }

  // Merge isolated singleton teams (0 games) into last group only if most components have >= 3 teams
  const realGroups = components.filter((c) => c.length >= 2);
  const orphans = components.filter((c) => c.length < 2).flat();
  const finalComponents = realGroups.length > 0 ? realGroups : components;
  if (orphans.length > 0 && realGroups.length > 0) {
    finalComponents.push(orphans);
  }

  return finalComponents.map((teamIds, idx) => {
    const name =
      groupNames[idx] ?? `Group ${String.fromCharCode(65 + idx)}`;
    return {
      id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      name,
      teamIds,
    };
  });
}

async function extractGamesFromCurrentPage(
  page: Page,
  activeDateLabel: string
): Promise<ScrapedGame[]> {
  const rawRows = await page.evaluate(() => {
    // Locate the Schedule section heading and its associated table/list
    const headings = Array.from(document.querySelectorAll("h1,h2,h3,h4,h5"));
    const scheduleHeading = headings.find(
      (h) => h.textContent?.trim().toLowerCase() === "schedule"
    );
    const standingsHeading = headings.find(
      (h) => h.textContent?.trim().toLowerCase() === "standings"
    );

    const tables = Array.from(document.querySelectorAll("table"));
    // Schedule table appears before Standings heading (and does not have GP/PTS header)
    const scheduleTable = tables.find((tbl) => {
      const headerText = tbl.querySelector("thead")?.textContent ?? "";
      if (/\bGP\b/.test(headerText) && /\bPTS\b/.test(headerText)) return false;
      if (
        scheduleHeading &&
        !(
          scheduleHeading.compareDocumentPosition(tbl) &
          Node.DOCUMENT_POSITION_FOLLOWING
        )
      ) {
        return false;
      }
      if (
        standingsHeading &&
        !(
          tbl.compareDocumentPosition(standingsHeading) &
          Node.DOCUMENT_POSITION_FOLLOWING
        )
      ) {
        return false;
      }
      return true;
    });

    if (!scheduleTable) return [];

    const rows = Array.from(scheduleTable.querySelectorAll("tbody tr"));
    return rows.map((tr) => {
      const cells = Array.from(tr.querySelectorAll("td"));
      const metaCell = cells[0];
      const matchCell = cells[1] ?? cells[0];

      const metaLines = (metaCell?.innerText ?? "")
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);

      const teamLinks = Array.from(
        matchCell?.querySelectorAll('a[href*="/teams/"]') ?? []
      ).map((a) => {
        const href = a.getAttribute("href") ?? "";
        const idMatch = href.match(/\/teams\/(\d+)/);
        const img = a.querySelector("img") ?? a.parentElement?.querySelector("img");
        return {
          teamId: idMatch ? idMatch[1] : "",
          teamName: a.textContent?.trim() ?? "",
          logoUrl: img?.getAttribute("src") ?? undefined,
        };
      });

      const matchText = (matchCell?.innerText ?? "").trim();
      return {
        metaLines,
        teamLinks,
        matchText,
        fullRowText: ((tr as HTMLElement).innerText ?? "").trim(),
      };
    });
  });

  const games: ScrapedGame[] = [];
  for (const row of rawRows) {
    if (row.teamLinks.length < 2) continue;

    // Deduplicate team links (logo + name can sometimes both be <a> tags)
    const uniqueTeams: typeof row.teamLinks = [];
    for (const tl of row.teamLinks) {
      if (!tl.teamId) continue;
      const existing = uniqueTeams.find((u) => u.teamId === tl.teamId);
      if (existing) {
        if (!existing.teamName && tl.teamName) existing.teamName = tl.teamName;
        if (!existing.logoUrl && tl.logoUrl) existing.logoUrl = tl.logoUrl;
      } else {
        uniqueTeams.push({ ...tl });
      }
    }
    if (uniqueTeams.length < 2) continue;

    const [away, home] = uniqueTeams;
    const metaJoined = row.metaLines.join(" | ");

    // Game number is typically first token like U18T5041 (strip " · Tournament" suffix)
    const firstMetaToken = (row.metaLines[0] ?? "").split("·")[0]?.trim() ?? "";
    const gameNumber =
      row.metaLines
        .map((l) => l.split("·")[0]?.trim() ?? "")
        .find((l) => /^[A-Z0-9]{2,}\d{2,}$/i.test(l)) ??
      (firstMetaToken || `${away.teamId}-${home.teamId}`);

    // Status or scheduled time
    const statusLine =
      row.metaLines.find((l) =>
        /^(FINAL|FINAL\/OT|FINAL\/SO|LIVE|IN PROGRESS|POSTPONED|CANCELLED)/i.test(
          l
        )
      ) ?? "";
    const timeLine =
      row.metaLines.find((l) => /\b\d{1,2}:\d{2}\s*(AM|PM)\b/i.test(l)) ??
      row.matchText.match(/\b\d{1,2}:\d{2}\s*(AM|PM)\b/i)?.[0] ??
      "";

    // Venue line typically contains arena name or city (", BC")
    const venueLine =
      row.metaLines.find(
        (l) =>
          (l.includes("·") && !/tournament/i.test(l)) ||
          /,\s*[A-Z]{2}\b/.test(l) ||
          /rink|arena|complex|centre|center|ice|rec/i.test(l)
      ) ?? "";

    // Optional playoff badge/label (e.g., SEMI FINAL - 2nd vs. 3rd, GOLD MEDAL GAME, BRONZE MEDAL GAME)
    const allLines = row.fullRowText
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    const playoffLine =
      allLines.find((l) => isPlayoffLabel(l)) ?? null;

    // Score extraction: look for "N - M" or two standalone score numbers between team names
    let awayScore: number | null = null;
    let homeScore: number | null = null;
    const scorePair = row.matchText.match(/(\d+)\s*[-–]\s*(\d+)/);
    if (scorePair) {
      awayScore = parseInt(scorePair[1], 10);
      homeScore = parseInt(scorePair[2], 10);
    } else {
      // Sometimes rendered on separate lines between team names
      const matchLines = row.matchText
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);
      const numericLines = matchLines.filter((l) => /^\d+$/.test(l));
      if (numericLines.length >= 2) {
        awayScore = parseInt(numericLines[0], 10);
        homeScore = parseInt(numericLines[1], 10);
      }
    }

    const status = statusLine
      ? parseGameStatus(statusLine)
      : awayScore !== null && homeScore !== null
        ? "final"
        : "scheduled";

    const { venue, rink } = splitVenueAndRink(venueLine);
    const id = `${gameNumber}-${away.teamId}-${home.teamId}`.replace(
      /[^a-zA-Z0-9_-]/g,
      ""
    );

    games.push({
      id,
      gameNumber,
      dateLabel: activeDateLabel,
      isoDate: activeDateLabel,
      timeLabel: timeLine || (status === "scheduled" ? "TBD" : ""),
      status,
      statusRaw: statusLine || timeLine || "SCHEDULED",
      venue: venue || "Tournament Arena",
      rink: rink || "Rink 1",
      playoffLabel: playoffLine,
      isPlayoff: isPlayoffLabel(playoffLine),
      awayTeamId: away.teamId,
      awayTeamName: away.teamName,
      awayLogoUrl: away.logoUrl,
      awayScore,
      homeTeamId: home.teamId,
      homeTeamName: home.teamName,
      homeLogoUrl: home.logoUrl,
      homeScore,
    });
  }

  return games;
}

async function extractStandingsFromPage(
  page: Page
): Promise<ScrapedTeamStanding[]> {
  const rows = await page.evaluate(() => {
    const tables = Array.from(document.querySelectorAll("table"));
    const standingsTable = tables.find((tbl) => {
      const ths = Array.from(tbl.querySelectorAll("thead th")).map((th) =>
        th.textContent?.trim().toUpperCase()
      );
      return ths.includes("GP") && ths.includes("PTS");
    });
    if (!standingsTable) return [];

    const headers = Array.from(standingsTable.querySelectorAll("thead th")).map(
      (th) => th.textContent?.trim().toUpperCase() ?? ""
    );

    return Array.from(standingsTable.querySelectorAll("tbody tr")).map((tr) => {
      const tds = Array.from(tr.querySelectorAll("td"));
      const map: Record<string, string> = {};
      headers.forEach((h, i) => {
        map[h] = tds[i]?.innerText?.trim() ?? "";
      });
      const teamLink = tr.querySelector('a[href*="/teams/"]');
      const href = teamLink?.getAttribute("href") ?? "";
      const idMatch = href.match(/\/teams\/(\d+)/);
      const img = tr.querySelector("img");
      return {
        teamId: idMatch ? idMatch[1] : map["TEAM"] ?? "",
        teamName: teamLink?.textContent?.trim() || map["TEAM"] || "",
        logoUrl: img?.getAttribute("src") ?? undefined,
        cols: map,
      };
    });
  });

  const num = (v?: string): number => {
    if (!v || v === "--" || v === "-") return 0;
    const n = parseInt(v, 10);
    return Number.isNaN(n) ? 0 : n;
  };

  return rows
    .filter((r) => Boolean(r.teamName))
    .map((r) => ({
      teamId: r.teamId,
      teamName: r.teamName,
      logoUrl: r.logoUrl,
      gp: num(r.cols["GP"]),
      w: num(r.cols["W"]),
      rw: num(r.cols["RW"]),
      otw: num(r.cols["OTW"]),
      sow: num(r.cols["SOW"]),
      t: num(r.cols["T"]),
      l: num(r.cols["L"]),
      rl: num(r.cols["RL"]),
      otl: num(r.cols["OTL"]),
      sol: num(r.cols["SOL"]),
      sp:
        r.cols["SP"] === undefined || r.cols["SP"] === "--"
          ? null
          : num(r.cols["SP"]),
      pts: num(r.cols["PTS"]),
      gf: num(r.cols["GF"]),
      ga: num(r.cols["GA"]),
      diff: num(r.cols["DIFF"]),
      pim: num(r.cols["PIM"]),
      pimPerGp: r.cols["PIM/GP"] ?? "0:00",
    }));
}

/**
 * Public scraper for https://games.pcaha.ca/schedules/:scheduleId
 * Reads only publicly visible DOM rendered by the public Spordle Play portal (no auth/login).
 */
export async function scrapePcahaPublicSchedule(
  scheduleId: string,
  options?: {
    groupNames?: string[];
    explicitGroups?: TournamentGroup[];
    timeoutMs?: number;
  }
): Promise<TournamentSnapshot> {
  const sourceUrl = `https://games.pcaha.ca/schedules/${scheduleId}`;
  const executablePath = resolveChromeExecutable();
  const timeoutMs = options?.timeoutMs ?? 45000;

  let browser: Browser | null = null;
  try {
    browser = await chromium.launch({
      executablePath,
      headless: true,
      args: ["--disable-gpu", "--no-sandbox"],
    });

    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      locale: "en-CA",
    });
    const page = await context.newPage();

    await page.goto(sourceUrl, { waitUntil: "networkidle", timeout: timeoutMs });
    // Wait for either a table or empty schedule notice to render
    await page
      .waitForSelector("table, h4, h1, h2", { timeout: 15000 })
      .catch(() => undefined);
    await page.waitForTimeout(1200);

    // Extract tournament title & date range metadata
    const headerMeta = await page.evaluate(() => {
      const h1 =
        document.querySelector("h1")?.textContent?.trim() ||
        document.querySelector("h2")?.textContent?.trim() ||
        document.title.split(" - ")[0]?.trim() ||
        "Hockey Tournament";
      const bodyText = document.body.innerText;
      const subtitleMatch = bodyText.match(
        /(\d{4}-\d{2}\s+Tournament)\s*\|\s*([^\n]+)/i
      );
      return {
        title: h1,
        seasonLabel: subtitleMatch?.[1]?.trim() ?? "2026-27 Tournament",
        dateRangeLabel: subtitleMatch?.[2]?.trim() ?? "",
      };
    });

    // Extract standings table first (static across date strip clicks)
    const teams = await extractStandingsFromPage(page);

    // Discover clickable date strip tiles (Spordle Play uses div.week-date for e.g. "We 11", "Th 12", ...)
    const dayTiles = await page.evaluate(() => {
      const weekDates = Array.from(document.querySelectorAll("div.week-date"));
      if (weekDates.length > 0) {
        return weekDates.map((el, index) => ({
          selectorType: "week-date" as const,
          index,
          label: (el.textContent ?? "").replace(/\s+/g, " ").trim(),
        }));
      }
      const candidates = Array.from(
        document.querySelectorAll("button, a, div, li")
      );
      const fallback: {
        selectorType: "fallback";
        index: number;
        label: string;
      }[] = [];
      candidates.forEach((el, index) => {
        const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
        if (
          /^(Mo|Tu|We|Th|Fr|Sa|Su)\s+\d{1,2}$/i.test(text) &&
          el.children.length <= 3
        ) {
          fallback.push({ selectorType: "fallback", index, label: text });
        }
      });
      return fallback;
    });

    const gameMap = new Map<string, ScrapedGame>();

    const collectAllPagesForDay = async (dayLabel: string) => {
      let guard = 0;
      while (guard < 20) {
        guard += 1;
        const pageGames = await extractGamesFromCurrentPage(page, dayLabel);
        let addedAny = false;
        for (const g of pageGames) {
          if (!gameMap.has(g.id)) addedAny = true;
          gameMap.set(g.id, g);
        }

        // Check for enabled next-page button (Bootstrap .pagination or ⟩ / › / Next)
        const clickedNext = await page.evaluate(() => {
          const paginationLinks = Array.from(
            document.querySelectorAll(
              ".pagination a, .pagination button, button, a"
            )
          );
          const nextBtn = paginationLinks.find((el) => {
            const txt = (el.textContent ?? "").trim();
            const aria = (el.getAttribute("aria-label") ?? "").toLowerCase();
            const isNext =
              txt === "⟩" ||
              txt === "›" ||
              txt === ">" ||
              aria === "next" ||
              aria.includes("go to next");
            if (!isNext) return false;
            const parentLi = el.closest("li");
            const disabled =
              (el as HTMLButtonElement).disabled ||
              el.getAttribute("aria-disabled") === "true" ||
              el.className.toLowerCase().includes("disabled") ||
              (parentLi?.className.toLowerCase().includes("disabled") ?? false);
            return !disabled;
          });
          if (nextBtn) {
            (nextBtn as HTMLElement).click();
            return true;
          }
          return false;
        });

        if (!clickedNext || (!addedAny && guard > 1)) break;
        await page.waitForTimeout(750);
      }
    };

    if (dayTiles.length > 0) {
      for (const day of dayTiles) {
        if (day.selectorType === "week-date") {
          await page.locator("div.week-date").nth(day.index).click();
        } else {
          await page.evaluate((idx) => {
            const els = Array.from(
              document.querySelectorAll("button, a, div, li")
            );
            (els[idx] as HTMLElement | undefined)?.click();
          }, day.index);
        }
        await page.waitForTimeout(900);
        await collectAllPagesForDay(normalizeDayLabel(day.label));
      }
    } else {
      await collectAllPagesForDay(headerMeta.dateRangeLabel || "Tournament");
    }

    const games = Array.from(gameMap.values());

    // Ensure every team appearing in scheduled games exists in the teams array
    // (handles substitute/out-of-association teams omitted from Spordle's flat standings table)
    const teamById = new Map(teams.map((t) => [t.teamId, t]));
    const activeTeamIds = new Set<string>();
    for (const g of games) {
      activeTeamIds.add(g.homeTeamId);
      activeTeamIds.add(g.awayTeamId);
      if (!teamById.has(g.homeTeamId)) {
        const entry: ScrapedTeamStanding = {
          teamId: g.homeTeamId,
          teamName: g.homeTeamName,
          logoUrl: g.homeLogoUrl,
          gp: 0, w: 0, rw: 0, otw: 0, sow: 0, t: 0, l: 0, rl: 0, otl: 0, sol: 0,
          sp: null, pts: 0, gf: 0, ga: 0, diff: 0, pim: 0, pimPerGp: "0:00",
        };
        teams.push(entry);
        teamById.set(g.homeTeamId, entry);
      }
      if (!teamById.has(g.awayTeamId)) {
        const entry: ScrapedTeamStanding = {
          teamId: g.awayTeamId,
          teamName: g.awayTeamName,
          logoUrl: g.awayLogoUrl,
          gp: 0, w: 0, rw: 0, otw: 0, sow: 0, t: 0, l: 0, rl: 0, otl: 0, sol: 0,
          sp: null, pts: 0, gf: 0, ga: 0, diff: 0, pim: 0, pimPerGp: "0:00",
        };
        teams.push(entry);
        teamById.set(g.awayTeamId, entry);
      }
    }

    // Filter out withdrawn 0-game placeholder teams when active teams have games
    const teamsForGrouping =
      games.length > 0
        ? teams.filter((t) => activeTeamIds.has(t.teamId))
        : teams;

    const groups =
      options?.explicitGroups && options.explicitGroups.length > 0
        ? options.explicitGroups
        : inferGroupsFromGames(
            teamsForGrouping,
            games,
            options?.groupNames ?? ["Group A", "Group B", "Group C", "Group D"]
          );

    return {
      scheduleId,
      title: headerMeta.title,
      seasonLabel: headerMeta.seasonLabel,
      dateRangeLabel: headerMeta.dateRangeLabel,
      sourceUrl,
      scrapedAt: new Date().toISOString(),
      pollingIntervalSeconds: 60,
      teams,
      games,
      groups,
      ruleSet: getRuleSetForSchedule(scheduleId),
      syncMeta: {
        source: "pcaha-public-scrape",
        dataTier: "tier1-public",
        stale: false,
        lastError: null,
        daysScraped: Math.max(1, dayTiles.length),
      },
    };
  } finally {
    if (browser) {
      await browser.close();
    }
  }
}
