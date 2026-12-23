import { handleSchedule } from "@vercel/schedules";
import { runScheduledTournamentSync } from "@/lib/schedules/sync-tournaments";

export const dynamic = "force-dynamic";

export const POST = handleSchedule(async (metadata) => {
  const result = await runScheduledTournamentSync(metadata);
  console.log(
    JSON.stringify({
      event: "vercel_schedule_sync",
      name: metadata.name,
      scheduledAt: metadata.scheduledAt.toISOString(),
      ...result,
    })
  );
});
