import crypto from "crypto";
import { NextResponse } from "next/server";
import {
  buildPlayoffBracket,
  computeAllGroupStandings,
} from "@/lib/engine/standings";
import {
  loadTournamentSnapshot,
  syncTournamentFromPcaha,
} from "@/lib/store/tournament-store";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ scheduleId: string }> }
) {
  const { scheduleId } = await context.params;
  let snapshot = loadTournamentSnapshot(scheduleId);

  // If scheduleId is a numeric PCAHA schedule not yet cached locally, attempt a live public scrape
  if (!snapshot && /^\d+$/.test(scheduleId)) {
    try {
      const res = await syncTournamentFromPcaha(scheduleId, true);
      snapshot = res.snapshot;
    } catch (err) {
      return NextResponse.json(
        {
          error: "Failed to scrape public PCAHA schedule",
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

  const groupStandings = computeAllGroupStandings(snapshot);
  const playoffBracket = buildPlayoffBracket(snapshot, groupStandings);

  const payload = {
    snapshot,
    groupStandings,
    playoffBracket,
  };

  const bodyStr = JSON.stringify(payload);
  const etag = `"${crypto.createHash("sha1").update(bodyStr).digest("hex").slice(0, 16)}"`;
  const ifNoneMatch = request.headers.get("if-none-match");

  if (ifNoneMatch && ifNoneMatch === etag) {
    return new NextResponse(null, {
      status: 304,
      headers: { ETag: etag },
    });
  }

  return new NextResponse(bodyStr, {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      ETag: etag,
      "Cache-Control": "no-cache",
    },
  });
}
