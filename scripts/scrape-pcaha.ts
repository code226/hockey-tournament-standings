import fs from "fs";
import path from "path";
import { scrapePcahaPublicSchedule } from "@/lib/scraper/pcaha-public-scraper";

async function main() {
  const scheduleId = process.argv[2] ?? "202755";
  console.log(`Scraping public PCAHA schedule ${scheduleId}...`);
  const snapshot = await scrapePcahaPublicSchedule(scheduleId, {
    groupNames:
      scheduleId === "202755"
        ? ["Gold Group", "Blue Group", "Black Group", "White Group"]
        : ["Group A", "Group B", "Group C", "Group D"],
  });

  const outDir = path.join(process.cwd(), "data");
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, `schedule-${scheduleId}.json`);
  fs.writeFileSync(outPath, JSON.stringify(snapshot, null, 2));

  console.log(`\nScraped: ${snapshot.title} (${snapshot.dateRangeLabel})`);
  console.log(`Days scraped: ${snapshot.syncMeta.daysScraped}`);
  console.log(`Teams: ${snapshot.teams.length}`);
  console.log(`Games: ${snapshot.games.length} (Playoff: ${snapshot.games.filter((g) => g.isPlayoff).length})`);
  console.log(`Inferred groups (${snapshot.groups.length}):`);
  for (const grp of snapshot.groups) {
    const names = grp.teamIds.map(
      (id) => snapshot.teams.find((t) => t.teamId === id)?.teamName ?? id
    );
    console.log(`  - ${grp.name} (${grp.teamIds.length} teams): ${names.join(", ")}`);
  }
  console.log(`\nSaved snapshot to ${outPath}`);
}

main().catch((err) => {
  console.error("Scrape failed:", err);
  process.exit(1);
});
