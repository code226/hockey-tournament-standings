import type {
  TournamentLogoSurfaceHint,
  TournamentSnapshot,
} from "@/lib/types";

export interface TournamentLogoMeta {
  logoUrl: string;
  logoAlt: string;
  logoSurfaceHint: TournamentLogoSurfaceHint;
}

const GOLD_CLASSIC_LOGO: TournamentLogoMeta = {
  logoUrl: "/logos/gold-classic.png",
  logoAlt: "CMHA Gold Classic Tournament logo",
  logoSurfaceHint: "light-pill",
};

const CANDY_CANE_LOGO: TournamentLogoMeta = {
  logoUrl: "/logos/candy-cane.png",
  logoAlt: "CMHA Candy Cane Tournament logo",
  logoSurfaceHint: "transparent",
};

const LOGO_BY_SCHEDULE_ID: Record<string, TournamentLogoMeta> = {
  "202755": GOLD_CLASSIC_LOGO,
  "203665": CANDY_CANE_LOGO,
  "candy-cane-preview": CANDY_CANE_LOGO,
};

/**
 * Resolves tournament logo metadata first by scheduleId, then by title keyword fallback.
 * Returns null if the tournament has no configured branding asset.
 */
export function resolveTournamentLogo(
  scheduleId: string,
  title?: string
): TournamentLogoMeta | null {
  const byId = LOGO_BY_SCHEDULE_ID[scheduleId.trim()];
  if (byId) return byId;

  if (title) {
    if (/gold\s+classic/i.test(title)) return GOLD_CLASSIC_LOGO;
    if (/candy\s+cane/i.test(title)) return CANDY_CANE_LOGO;
  }

  return null;
}

/**
 * Attaches resolved logo metadata onto a TournamentSnapshot while preserving
 * any explicit logoUrl/logoAlt/logoSurfaceHint already present on the snapshot.
 */
export function applyTournamentLogoMetadata(
  snapshot: TournamentSnapshot
): TournamentSnapshot {
  const resolved = resolveTournamentLogo(snapshot.scheduleId, snapshot.title);
  if (!resolved && !snapshot.logoUrl) {
    return snapshot;
  }
  return {
    ...snapshot,
    logoUrl: snapshot.logoUrl ?? resolved?.logoUrl,
    logoAlt: snapshot.logoAlt ?? resolved?.logoAlt,
    logoSurfaceHint: snapshot.logoSurfaceHint ?? resolved?.logoSurfaceHint,
  };
}

/**
 * Derives a crisp 1–2 character monogram from a tournament title for fallback badges.
 * Example: "CMHA GOLD CLASSIC" -> "GC", "Candy Cane Tournament (Live Preview)" -> "CC"
 */
export function getTournamentMonogram(title: string): string {
  const cleaned = title
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b(cmha|mha|tournament|tourney|hockey|annual|\d{4}(-\d{2})?)\b/gi, " ")
    .trim();

  const words = (cleaned || title)
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean);

  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase();
  }
  return "HT";
}
