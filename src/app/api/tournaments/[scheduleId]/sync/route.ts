import { NextResponse } from "next/server";
import { getTournamentConfig } from "@/lib/config/tournaments";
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
  const isFixture = scheduleId === "candy-cane-preview";
  const config = isFixture ? null : getTournamentConfig(scheduleId);

  if (!isFixture && !config) {
    return NextResponse.json(
      { error: `Tournament schedule '${scheduleId}' is not supported.` },
      { status: 404 }
    );
  }

  const canonicalId = isFixture ? scheduleId : config!.scheduleId;
  const url = new URL(request.url);
  const force = url.searchParams.get("force") === "true";

  try {
    const { snapshot, skippedDueToCooldown } = await syncTournamentFromPcaha(
      canonicalId,
      force
    );
    const groupStandings = computeAllGroupStandings(snapshot);
    const playoffBracket = buildPlayoffBracket(snapshot, groupStandings);

    return NextResponse.json(
      {
        skippedDueToCooldown,
        snapshot,
        groupStandings,
        playoffBracket,
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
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
