import type { ScheduleMetadata } from "@vercel/schedules";
import {
  getSupportedTournaments,
  LIVE_SCRAPE_INTERVAL_SECONDS,
} from "@/lib/config/tournaments";
import { evaluateTournamentActivity } from "@/lib/schedules/tournament-activity";
import type { scrapeSpordleSchedule } from "@/lib/scraper/spordle-api-scraper";
import { getStorageAdapter } from "@/lib/store/storage-adapter";
import {
  loadTournamentSnapshot,
  syncTournamentFromPcaha,
} from "@/lib/store/tournament-store";
import type { SupportedTournamentConfig } from "@/lib/types";

const EXECUTION_DEDUPE_TTL_SECONDS = 3600;

export interface ScheduledSyncResult {
  executionId: string;
  skippedDuplicate: boolean;
  hasLiveTournament: boolean;
  synced: string[];
  skippedLock: string[];
  skippedInactive: string[];
  failed: { scheduleId: string; error: string }[];
}

export async function runScheduledTournamentSync(
  metadata: Pick<ScheduleMetadata, "executionId" | "name" | "scheduledAt">,
  options?: {
    tournaments?: SupportedTournamentConfig[];
    scraper?: typeof scrapeSpordleSchedule;
    nowMs?: number;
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
      hasLiveTournament: false,
      synced: [],
      skippedLock: [],
      skippedInactive: [],
      failed: [],
    };
  }

  const nowMs = options?.nowMs ?? metadata.scheduledAt.getTime();
  const targets = options?.tournaments ?? getSupportedTournaments();
  const snapshots = await Promise.all(
    targets.map((t) => loadTournamentSnapshot(t.scheduleId))
  );

  const synced: string[] = [];
  const skippedLock: string[] = [];
  const skippedInactive: string[] = [];
  const failed: { scheduleId: string; error: string }[] = [];
  let hasLiveTournament = false;

  for (let idx = 0; idx < targets.length; idx += 1) {
    const tournament = targets[idx];
    const existing = snapshots[idx];
    const activity = evaluateTournamentActivity(
      {
        scheduleId: tournament.scheduleId,
        config: tournament,
        snapshot: existing,
      },
      nowMs
    );

    if (!activity.inProgress) {
      skippedInactive.push(tournament.scheduleId);
      continue;
    }

    hasLiveTournament = true;
    try {
      const { skippedDueToCooldown } = await syncTournamentFromPcaha(
        tournament.scheduleId,
        false,
        {
          scraper: options?.scraper,
          lockTtlSeconds: LIVE_SCRAPE_INTERVAL_SECONDS,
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
    hasLiveTournament,
    synced,
    skippedLock,
    skippedInactive,
    failed,
  };
}
