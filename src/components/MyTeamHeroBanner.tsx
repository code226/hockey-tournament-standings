"use client";

import React from "react";
import type { MyTeamBannerState } from "@/lib/engine/team-banner";
import type { ComputedTeamStanding, PlatformStyle } from "@/lib/types";

interface MyTeamHeroBannerProps {
  bannerState: MyTeamBannerState;
  teamRow: ComputedTeamStanding;
  variant: PlatformStyle;
  debugEnabled: boolean;
  onAuditTeam: (teamId: string) => void;
  onSelectGame: (gameId: string) => void;
  onChangeTeam?: () => void;
}

function shortenTeamName(name: string): string {
  return name.replace(/\s+MHA\b/i, "").trim();
}

export function MyTeamHeroBanner({
  bannerState,
  teamRow,
  variant,
  debugEnabled,
  onAuditTeam,
  onSelectGame,
  onChangeTeam,
}: MyTeamHeroBannerProps) {
  const isDesktop = variant === "web";
  const isMaterial = variant === "material3";
  const containerClass = isDesktop
    ? "bg-black text-white rounded-[20px] p-6"
    : `bg-black text-white p-[18px] ${
        isMaterial ? "rounded-[22px]" : "rounded-[18px]"
      }`;

  const shortTeamName = shortenTeamName(teamRow.teamName);

  const renderHeaderActions = () => (
    <div className="flex items-center gap-2.5 shrink-0">
      {debugEnabled && (
        <button
          type="button"
          onClick={() => onAuditTeam(teamRow.teamId)}
          className={`${
            isDesktop ? "text-xs" : "text-[11px]"
          } font-bold px-2 py-0.5 rounded bg-white/15 text-[#ffce29] hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ffce29] cursor-pointer`}
        >
          Audit math
        </button>
      )}
      {isDesktop && onChangeTeam && (
        <button
          type="button"
          onClick={onChangeTeam}
          className="text-xs font-semibold text-[#f5e236] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f5e236] rounded cursor-pointer"
        >
          Change team
        </button>
      )}
    </div>
  );

  if (bannerState.kind === "playoff-score") {
    const {
      round,
      roundLabel,
      game,
      isTeamHome,
      teamName,
      opponentName,
      teamScore,
      opponentScore,
      statusLabel,
      outcome,
      subtitle,
    } = bannerState;

    const myTeamWon =
      teamScore !== null && opponentScore !== null && teamScore > opponentScore;
    const oppWon =
      teamScore !== null && opponentScore !== null && opponentScore > teamScore;

    return (
      <article
        data-testid="my-team-hero-banner"
        data-banner-kind="playoff-score"
        data-playoff-round={round}
        className={containerClass}
      >
        <header className="flex items-center justify-between gap-2 mb-3.5">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <span
              className={`font-bold tracking-tight ${
                isDesktop ? "text-[13.5px]" : "text-[13px]"
              } ${round === "gold" ? "text-[#ffce29]" : "text-[#e5e5de]"}`}
            >
              {roundLabel}
            </span>
            {game.status === "live" ? (
              <span className="inline-flex items-center gap-1.5 bg-[#f5e236] text-black text-[11px] font-extrabold px-2 py-0.5 rounded-md shrink-0">
                <span
                  className="w-1.5 h-1.5 rounded-full bg-black"
                  aria-hidden="true"
                />
                Live
              </span>
            ) : (
              <span className="inline-flex items-center bg-white/15 text-white text-[11px] font-bold px-2 py-0.5 rounded-md shrink-0">
                {statusLabel}
              </span>
            )}
          </div>
          {renderHeaderActions()}
        </header>

        {/* Two-row dark scoreboard keeps long team names readable on mobile & desktop */}
        <div
          data-testid="my-team-banner-playoff-score"
          className="flex flex-col divide-y divide-white/12 mb-3.5"
        >
          {/* Pinned team row */}
          <div className="flex items-center justify-between gap-3 pb-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="w-1 h-7 rounded-full bg-[#f5e236] shrink-0"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <div
                  className={`${
                    isDesktop ? "text-[17px]" : "text-[16px]"
                  } font-bold text-white leading-tight truncate`}
                  title={teamName}
                >
                  {shortenTeamName(teamName)}
                </div>
                <div className="text-[11px] text-[#a8a8a0] font-medium">
                  My team · {isTeamHome ? "Home" : "Away"}
                </div>
              </div>
            </div>
            <span
              className={`font-display ${
                isDesktop ? "text-[44px]" : "text-[38px]"
              } font-bold leading-none tabular-nums shrink-0 ${
                myTeamWon || outcome.tone === "live"
                  ? "text-[#f5e236]"
                  : "text-white"
              }`}
            >
              {teamScore ?? "–"}
            </span>
          </div>

          {/* Opponent row */}
          <div className="flex items-center justify-between gap-3 pt-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="w-1 h-7 rounded-full bg-white/20 shrink-0"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <div
                  className={`${
                    isDesktop ? "text-[16.5px]" : "text-[15.5px]"
                  } font-semibold leading-tight truncate ${
                    oppWon ? "text-white" : "text-[#c6c6bf]"
                  }`}
                  title={opponentName}
                >
                  {shortenTeamName(opponentName)}
                </div>
                <div className="text-[11px] text-[#8d8d86] font-medium">
                  {isTeamHome ? "Away" : "Home"}
                </div>
              </div>
            </div>
            <span
              className={`font-display ${
                isDesktop ? "text-[44px]" : "text-[38px]"
              } font-bold leading-none tabular-nums shrink-0 ${
                oppWon ? "text-white" : "text-[#9e9e96]"
              }`}
            >
              {opponentScore ?? "–"}
            </span>
          </div>
        </div>

        <footer className="flex items-center justify-between gap-3 pt-1">
          <p
            className={`${
              isDesktop ? "text-[13px]" : "text-[12.5px]"
            } text-[#c6c6bf] leading-snug min-w-0`}
          >
            <span
              className={`font-bold ${
                outcome.tone === "win" || outcome.tone === "live"
                  ? "text-[#ffce29]"
                  : "text-white"
              }`}
            >
              {outcome.label}
            </span>
            {subtitle ? ` · ${subtitle}` : ""}
          </p>
          <button
            type="button"
            onClick={() => onSelectGame(game.id)}
            className="text-xs font-bold text-[#f5e236] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f5e236] rounded whitespace-nowrap shrink-0 py-1 cursor-pointer"
          >
            Game details →
          </button>
        </footer>
      </article>
    );
  }

  if (bannerState.kind === "in-progress") {
    const { liveGame } = bannerState;
    const isTeamHome = liveGame.homeTeamId === teamRow.teamId;
    const opponentName = isTeamHome
      ? liveGame.awayTeamName
      : liveGame.homeTeamName;
    const hasScore = liveGame.homeScore !== null && liveGame.awayScore !== null;

    return (
      <article
        data-testid="my-team-hero-banner"
        data-banner-kind="in-progress"
        className={containerClass}
      >
        <header className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 bg-[#f5e236] text-black text-[11px] font-extrabold px-2 py-0.5 rounded-md shrink-0">
              <span
                className="w-1.5 h-1.5 rounded-full bg-black"
                aria-hidden="true"
              />
              Live
            </span>
            <span
              className={`${
                isDesktop ? "text-[13.5px]" : "text-[13px]"
              } text-[#b5b5ae] font-medium truncate`}
            >
              {isDesktop ? `${shortTeamName} · 1st game` : "1st game"}
            </span>
          </div>
          {renderHeaderActions()}
        </header>

        <div
          data-testid="my-team-banner-status"
          className={`font-display ${
            isDesktop ? "text-[44px]" : "text-[38px]"
          } font-bold leading-[1.08] mt-2.5 mb-3.5 tracking-tight`}
        >
          {bannerState.headline}
        </div>

        <div className="bg-white/[0.08] rounded-xl px-3.5 py-2.5 mb-3.5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[13px] font-bold text-white truncate">
              vs {shortenTeamName(opponentName)}
            </div>
            <div className="text-[11.5px] text-[#b5b5ae] tabular-nums">
              {liveGame.periodLabel && liveGame.clockRemaining
                ? `${liveGame.periodLabel} · ${liveGame.clockRemaining}`
                : liveGame.rink || liveGame.venue}
            </div>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            {hasScore && (
              <span className="font-display text-[22px] font-bold tabular-nums text-[#f5e236]">
                {isTeamHome
                  ? `${liveGame.homeScore} – ${liveGame.awayScore}`
                  : `${liveGame.awayScore} – ${liveGame.homeScore}`}
              </span>
            )}
            <button
              type="button"
              onClick={() => onSelectGame(liveGame.id)}
              className="text-xs font-bold text-[#f5e236] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f5e236] rounded cursor-pointer"
            >
              Details →
            </button>
          </div>
        </div>

        <p
          className={`${
            isDesktop ? "text-[13.5px]" : "text-[12.5px]"
          } text-[#c6c6bf] leading-snug`}
        >
          {bannerState.subtitle}
        </p>
      </article>
    );
  }

  if (bannerState.kind === "not-started") {
    const nextGame = bannerState.nextGame;
    const opponentName = nextGame
      ? nextGame.homeTeamId === teamRow.teamId
        ? nextGame.awayTeamName
        : nextGame.homeTeamName
      : null;

    return (
      <article
        data-testid="my-team-hero-banner"
        data-banner-kind="not-started"
        className={containerClass}
      >
        <header className="flex items-center justify-between gap-2">
          <span
            className={`${
              isDesktop ? "text-[13.5px]" : "text-[13px]"
            } text-[#b5b5ae] font-medium truncate`}
          >
            {isDesktop
              ? `${shortTeamName} · ${
                  bannerState.tournamentStarted
                    ? "team status"
                    : "tournament status"
                }`
              : bannerState.tournamentStarted
                ? "Team status"
                : "Tournament status"}
          </span>
          {renderHeaderActions()}
        </header>

        <div
          data-testid="my-team-banner-status"
          className={`font-display ${
            isDesktop ? "text-[44px]" : "text-[38px]"
          } font-bold leading-[1.08] mt-2.5 mb-3.5 tracking-tight`}
        >
          {bannerState.headline}
        </div>

        {nextGame && opponentName && (
          <div className="bg-white/[0.08] rounded-xl px-3.5 py-2.5 mb-3.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] uppercase tracking-wide text-[#a8a8a0] font-semibold">
                First game
              </div>
              <div className="text-[13.5px] font-bold text-white truncate">
                vs {shortenTeamName(opponentName)}
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="text-[12.5px] font-semibold text-[#f5e236] tabular-nums">
                {nextGame.dateLabel}
              </div>
              {nextGame.timeLabel && (
                <div className="text-[11.5px] text-[#c6c6bf] tabular-nums">
                  {nextGame.timeLabel}
                </div>
              )}
            </div>
          </div>
        )}

        <p
          className={`${
            isDesktop ? "text-[13.5px]" : "text-[12.5px]"
          } text-[#c6c6bf] leading-snug`}
        >
          {bannerState.subtitle}
        </p>
      </article>
    );
  }

  // Default: Normal round-robin Current Rank display (>= 1 completed game)
  return (
    <article
      data-testid="my-team-hero-banner"
      data-banner-kind="rank"
      className={containerClass}
    >
      <header className="flex items-center justify-between gap-2">
        <span
          className={`${
            isDesktop ? "text-[13.5px]" : "text-[13px]"
          } text-[#b5b5ae] font-medium truncate`}
        >
          {isDesktop ? `${shortTeamName} · current rank` : "Current rank"}
        </span>
        {renderHeaderActions()}
      </header>
      <div
        data-testid="my-team-banner-rank"
        className={`font-display ${
          isDesktop ? "text-[64px] mt-1.5 mb-4" : "text-[56px] mt-1 mb-3.5"
        } font-bold leading-[1.04] tracking-tight tabular-nums`}
      >
        {bannerState.rankOrdinal}
      </div>
      <div
        className={`grid grid-cols-3 ${
          isDesktop ? "gap-3 mb-4" : "gap-2 mb-3.5"
        }`}
      >
        <div>
          <div className={`${isDesktop ? "text-[13px]" : "text-xs"} text-[#a8a8a0]`}>
            Points
          </div>
          <div
            className={`${
              isDesktop ? "text-[22px]" : "text-[20px]"
            } font-bold tabular-nums`}
          >
            {teamRow.pts}
          </div>
        </div>
        <div>
          <div className={`${isDesktop ? "text-[13px]" : "text-xs"} text-[#a8a8a0]`}>
            Record
          </div>
          <div
            className={`${
              isDesktop ? "text-[22px]" : "text-[20px]"
            } font-bold tabular-nums`}
          >
            {teamRow.w}–{teamRow.l}–{teamRow.t}
          </div>
        </div>
        <div>
          <div className={`${isDesktop ? "text-[13px]" : "text-xs"} text-[#a8a8a0]`}>
            Goal avg
          </div>
          <div
            className={`${
              isDesktop ? "text-[22px]" : "text-[20px]"
            } font-bold tabular-nums`}
          >
            {teamRow.goalAvgFormatted}
          </div>
        </div>
      </div>
      <p
        className={`${
          isDesktop ? "text-[13.5px]" : "text-[12.5px]"
        } text-[#c6c6bf] leading-snug`}
      >
        {bannerState.subtitle}
      </p>
    </article>
  );
}
