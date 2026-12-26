import fs from "fs";
import path from "path";
import { hydrateSnapshotBoxscores } from "@/lib/scraper/spordle-api-scraper";
import type { TournamentSnapshot } from "@/lib/types";

function loadDotEnvFile(filename: string): void {
  const fullPath = path.join(process.cwd(), filename);
  if (!fs.existsSync(fullPath)) return;
  const content = fs.readFileSync(fullPath, "utf-8");
  for (const rawLine of content.split(/\r?\n/)) {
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
    if (key && !process.env[key]) {
      process.env[key] = val;
    }
  }
}

async function main() {
  loadDotEnvFile(".env.local");
  loadDotEnvFile(".env");

  const args = process.argv.slice(2);
  const force = args.includes("--force");
  const scheduleIds = args.filter((a) => !a.startsWith("--"));
  const targets = scheduleIds.length > 0 ? scheduleIds : ["202755", "201544"];

  for (const sid of targets) {
    const fp = path.join(process.cwd(), "data", `schedule-${sid}.json`);
    if (!fs.existsSync(fp)) {
      console.warn(`Skipping ${sid}: ${fp} does not exist.`);
      continue;
    }
    const existing = JSON.parse(fs.readFileSync(fp, "utf-8")) as TournamentSnapshot;
    const hydrated = await hydrateSnapshotBoxscores(existing, { force });
    const withStats = hydrated.games.filter(
      (g) => (g.homePlayerStats?.length ?? 0) > 0 || (g.awayPlayerStats?.length ?? 0) > 0
    ).length;
    fs.writeFileSync(fp, JSON.stringify(hydrated, null, 2) + "\n", "utf-8");
    console.log(
      `Hydrated data/schedule-${sid}.json: ${withStats}/${hydrated.games.length} games now have /boxscore player stats.`
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
