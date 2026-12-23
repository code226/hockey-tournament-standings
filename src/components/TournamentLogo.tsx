"use client";

import React, { useState } from "react";
import { getTournamentMonogram } from "@/lib/branding/logos";
import type {
  PlatformStyle,
  TournamentLogoSurfaceHint,
} from "@/lib/types";

interface TournamentLogoProps {
  logoUrl?: string;
  logoAlt?: string;
  title: string;
  surfaceHint?: TournamentLogoSurfaceHint;
  variant: PlatformStyle;
}

export function TournamentLogo({
  logoUrl,
  logoAlt,
  title,
  surfaceHint = "light-pill",
  variant,
}: TournamentLogoProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  const isWeb = variant === "web";
  const isMaterial = variant === "material3";

  const sizeClass = isWeb ? "w-8 h-8" : "w-[26px] h-[26px]";
  const radiusClass = isWeb
    ? "rounded-[8px]"
    : isMaterial
      ? "rounded-[8px]"
      : "rounded-[6px]";

  const showImage = Boolean(logoUrl) && failedUrl !== logoUrl;

  if (!showImage) {
    const monogram = getTournamentMonogram(title);
    return (
      <span
        data-testid="tournament-logo-fallback"
        aria-label={logoAlt || `${title} badge`}
        title={title}
        className={`${sizeClass} ${radiusClass} shrink-0 inline-flex items-center justify-center font-display font-bold tracking-tight select-none ${
          isWeb
            ? "bg-[#ffce29] text-black text-xs"
            : "bg-[#1d3447] text-[#ffce29] text-[11px]"
        }`}
      >
        {monogram}
      </span>
    );
  }

  const framingClass =
    isWeb && surfaceHint === "light-pill"
      ? "bg-white/95 p-0.5 ring-1 ring-white/20"
      : isWeb
        ? "bg-transparent"
        : "bg-white/80 p-[1px] ring-1 ring-black/5";

  return (
    <span
      data-testid="tournament-logo"
      className={`${sizeClass} ${radiusClass} ${framingClass} shrink-0 inline-flex items-center justify-center overflow-hidden`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        data-testid="tournament-logo-img"
        src={logoUrl}
        alt={logoAlt || `${title} logo`}
        width={isWeb ? 32 : 26}
        height={isWeb ? 32 : 26}
        onError={() => setFailedUrl(logoUrl ?? null)}
        className="w-full h-full object-contain"
      />
    </span>
  );
}
