import type { ScheduleMetadata } from "@vercel/schedules";
import { getSupportedTournaments } from "@/lib/config/tournaments";
import type { scrapeSpordleSchedule } from "@/lib/scraper/spordle-api-scraper";
import { getStorageAdapter } from "@/lib/store/storage-adapter";
import { syncTournamentFromPcaha } from "@/lib/store/tournament-store";
import type { SupportedTournamentConfig } from "@/lib/types";

const EXECUTION_DEDUPE_TTL_SECONDS = 3600;

export interface ScheduledSyncResult {
  executionId: string;
  skippedDuplicate: boolean;
  synced: string[];
  skippedLock: string[];
  failed: { scheduleId: string; error: string }[];
}

export async function runScheduledTournamentSync(
  metadata: Pick<ScheduleMetadata, "executionId" | "name" | "scheduledAt">,
  options?: {
    tournaments?: SupportedTournamentConfig[];
    scraper?: typeof scrapeSpordleSchedule;
  }
): Promise<ScheduledSyncResult> {
  const adapter = getStorageAdapter();
  const claimed = await adapter.markScheduleExecution(
    metadata.executionId,
    EXECUTION_DEDUPE_TTL_SECONDS
  );

  if (!claimed) {
    return {
      executionId: metadata.executionId,
      skippedDuplicate: true,
      synced: [],
      skippedLock: [],
      failed: [],
    };
  }

  const targets = options?.tournaments ?? getSupportedTournaments();
  const synced: string[] = [];
  const skippedLock: string[] = [];
  const failed: { scheduleId: string; error: string }[] = [];

  for (const tournament of targets) {
    try {
      const { skippedDueToCooldown } = await syncTournamentFromPcaha(
        tournament.scheduleId,
        false,
        {
          scraper: options?.scraper,
          lockTtlSeconds: tournament.pollingIntervalSeconds,
        }
      );
      if (skippedDueToCooldown) {
        skippedLock.push(tournament.scheduleId);
      } else {
        synced.push(tournament.scheduleId);
      }
    } catch (err) {
      failed.push({
        scheduleId: tournament.scheduleId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return {
    executionId: metadata.executionId,
    skippedDuplicate: false,
    synced,
    skippedLock,
    failed,
  };
}
