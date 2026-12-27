import { NextResponse } from "next/server";
import { listAvailableTournamentsWithOnboardingTeams } from "@/lib/store/tournament-store";

export const dynamic = "force-dynamic";

const READ_CACHE_CONTROL = "public, s-maxage=60, stale-while-revalidate=240";

export async function GET() {
  const { tournaments, polling } =
    await listAvailableTournamentsWithOnboardingTeams();
  return NextResponse.json(
    { tournaments, polling },
    {
      headers: {
        "Cache-Control": READ_CACHE_CONTROL,
      },
    }
  );
}
