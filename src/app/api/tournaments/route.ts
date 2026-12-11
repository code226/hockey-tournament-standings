import { NextResponse } from "next/server";
import { listAvailableTournaments } from "@/lib/store/tournament-store";

export const dynamic = "force-dynamic";

export async function GET() {
  const tournaments = listAvailableTournaments();
  return NextResponse.json({ tournaments });
}
