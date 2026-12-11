import { NextResponse } from "next/server";
import {
  buildPlayoffBracket,
  computeAllGroupStandings,
} from "@/lib/engine/standings";
import { syncTournamentFromPcaha } from "@/lib/store/tournament-store";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ scheduleId: string }> }
) {
  const { scheduleId } = await context.params;
  const url = new URL(request.url);
  const force = url.searchParams.get("force") === "true";

  try {
    const { snapshot, skippedDueToCooldown } = await syncTournamentFromPcaha(
      scheduleId,
      force
    );
    const groupStandings = computeAllGroupStandings(snapshot);
    const playoffBracket = buildPlayoffBracket(snapshot, groupStandings);

    return NextResponse.json({
      skippedDueToCooldown,
      snapshot,
      groupStandings,
      playoffBracket,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: "Live sync failed",
        detail: err instanceof Error ? err.message : String(err),
      },
      { status: 502 }
    );
  }
}
