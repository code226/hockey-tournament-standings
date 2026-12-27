import crypto from "crypto";
import { after, NextResponse } from "next/server";
import { getTournamentConfig } from "@/lib/config/tournaments";
import {
  buildPlayoffBracket,
  computeAllGroupStandings,
} from "@/lib/engine/standings";
import {
  getSupportedTournamentsPollingContext,
  isSnapshotStale,
  loadTournamentSnapshot,
  syncTournamentFromPcaha,
  triggerBackgroundSyncForLiveTournaments,
} from "@/lib/store/tournament-store";

export const dynamic = "force-dynamic";

const READ_CACHE_CONTROL = "public, s-maxage=60, stale-while-revalidate=240";

export async function GET(
  request: Request,
  context: { params: Promise<{ scheduleId: string }> }
) {
  const { scheduleId } = await context.params;
  const config = getTournamentConfig(scheduleId);

  if (!config) {
    return NextResponse.json(
      { error: `Tournament schedule '${scheduleId}' is not supported.` },
      { status: 404 }
    );
  }

  const canonicalId = config.scheduleId;
  let snapshot = await loadTournamentSnapshot(canonicalId);

  // If a supported schedule has no cached or seeded snapshot yet, perform initial sync
  if (!snapshot) {
    try {
      const res = await syncTournamentFromPcaha(canonicalId, true);
      snapshot = res.snapshot;
    } catch (err) {
      return NextResponse.json(
        {
          error: "Failed to sync tournament schedule from Spordle API",
          detail: err instanceof Error ? err.message : String(err),
        },
        { status: 502 }
      );
    }
  }

  if (!snapshot) {
    return NextResponse.json(
      { error: `Tournament schedule '${scheduleId}' not found.` },
      { status: 404 }
    );
  }

  const nowMs = Date.now();
  const preloaded = new Map([[canonicalId, snapshot]]);
  const { policy: polling, liveEntries } =
    await getSupportedTournamentsPollingContext(canonicalId, {
      nowMs,
      preloadedSnapshots: preloaded,
    });

  // Non-blocking single-flight background Spordle scrape (every 5 min) ONLY while a supported tournament is live
  const staleLiveEntries = liveEntries.filter(
    (entry) => !entry.snapshot || isSnapshotStale(entry.snapshot, nowMs)
  );
  if (staleLiveEntries.length > 0) {
    after(async () => {
      await triggerBackgroundSyncForLiveTournaments(staleLiveEntries);
    });
  }

  const groupStandings = computeAllGroupStandings(snapshot);
  const playoffBracket = buildPlayoffBracket(snapshot, groupStandings);

  const payload = {
    snapshot,
    groupStandings,
    playoffBracket,
    polling,
  };

  const bodyStr = JSON.stringify(payload);
  const etag = `"${crypto.createHash("sha1").update(bodyStr).digest("hex").slice(0, 16)}"`;
  const ifNoneMatch = request.headers.get("if-none-match");

  if (ifNoneMatch && ifNoneMatch === etag) {
    return new NextResponse(null, {
      status: 304,
      headers: {
        ETag: etag,
        "Cache-Control": READ_CACHE_CONTROL,
      },
    });
  }

  return new NextResponse(bodyStr, {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      ETag: etag,
      "Cache-Control": READ_CACHE_CONTROL,
    },
  });
}
