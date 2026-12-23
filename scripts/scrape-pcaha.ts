import fs from "fs";
import path from "path";
import {
  getDefaultTournamentConfig,
  getSupportedTournaments,
  parsePcahaScheduleId,
} from "@/lib/config/tournaments";
import { scrapeSpordleSchedule } from "@/lib/scraper/spordle-api-scraper";
import type { TournamentSnapshot } from "@/lib/types";

function loadEnvFileIfPresent(fileName: string): void {
  const fp = path.join(process.cwd(), fileName);
  if (!fs.existsSync(fp)) return;
  const lines = fs.readFileSync(fp, "utf-8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

async function scrapeOne(scheduleIdOrUrl: string, fresh: boolean): Promise<void> {
  const scheduleId = parsePcahaScheduleId(scheduleIdOrUrl);
  if (!scheduleId) {
    throw new Error(
      `Invalid schedule ID or URL: "${scheduleIdOrUrl}". Pass a numeric ID (e.g. 202755), a PCAHA URL (https://games.pcaha.ca/schedules/202755), or --all.`
    );
  }

  const outDir = path.join(process.cwd(), "data");
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, `schedule-${scheduleId}.json`);

  let previousSnapshot: TournamentSnapshot | null = null;
  if (!fresh && fs.existsSync(outPath)) {
    try {
      previousSnapshot = JSON.parse(
        fs.readFileSync(outPath, "utf-8")
      ) as TournamentSnapshot;
    } catch {
      previousSnapshot = null;
    }
  }

  console.log(`Fetching Spordle API schedule ${scheduleId}...`);
  const snapshot = await scrapeSpordleSchedule(scheduleId, {
    previousSnapshot,
  });

  fs.writeFileSync(outPath, JSON.stringify(snapshot, null, 2));

  console.log(`\nScraped: ${snapshot.title} (${snapshot.dateRangeLabel})`);
  console.log(`Source: ${snapshot.syncMeta.source} (${snapshot.syncMeta.dataTier})`);
  console.log(`Days scraped: ${snapshot.syncMeta.daysScraped}`);
  console.log(`Teams: ${snapshot.teams.length}`);
  console.log(
    `Games: ${snapshot.games.length} (Playoff: ${snapshot.games.filter((g) => g.isPlayoff).length})`
  );
  console.log(`Groups (${snapshot.groups.length}):`);
  for (const grp of snapshot.groups) {
    const names = grp.teamIds.map(
      (id) => snapshot.teams.find((t) => t.teamId === id)?.teamName ?? id
    );
    console.log(`  - ${grp.name} (${grp.teamIds.length} teams): ${names.join(", ")}`);
  }
  console.log(`\nSaved snapshot to ${outPath}`);
}

async function main() {
  loadEnvFileIfPresent(".env.local");
  loadEnvFileIfPresent(".env");

  const args = process.argv.slice(2);
  const fresh = args.includes("--fresh");
  const all = args.includes("--all");
  const positional = args.filter((a) => !a.startsWith("--"));

  if (all) {
    const targets = getSupportedTournaments();
    for (const t of targets) {
      await scrapeOne(t.scheduleId, fresh);
    }
    return;
  }

  const target = positional[0] ?? getDefaultTournamentConfig().scheduleId;
  await scrapeOne(target, fresh);
}

main().catch((err) => {
  console.error("Scrape failed:", err);
  process.exit(1);
});
