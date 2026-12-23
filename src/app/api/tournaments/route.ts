import { NextResponse } from "next/server";
import { listAvailableTournaments } from "@/lib/store/tournament-store";

export const dynamic = "force-dynamic";

const READ_CACHE_CONTROL = "public, s-maxage=60, stale-while-revalidate=240";

export async function GET() {
  const tournaments = await listAvailableTournaments();
  return NextResponse.json(
    { tournaments },
    {
      headers: {
        "Cache-Control": READ_CACHE_CONTROL,
      },
    }
  );
}
