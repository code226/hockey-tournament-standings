"use client";

import React, { useId } from "react";
import {
  formatPlayerDisplayLabel,
  sortGamePlayerStats,
} from "@/lib/engine/player-stats";
import type { PlayerGameStat, ScrapedGame } from "@/lib/types";

interface GamePlayerStatsSectionProps {
  game: ScrapedGame;
  isMaterial: boolean;
}

function shortenTeamName(name: string): string {
  return name.replace(/\s+MHA\b/i, "").trim();
}

interface TeamGamePenaltyRow {
  period: string;
  time: string;
  playerLabel: string;
  infraction: string;
  durationLabel?: string;
  minutes: number;
}

function collectTeamPenalties(players: PlayerGameStat[]): TeamGamePenaltyRow[] {
  const rows: TeamGamePenaltyRow[] = [];
  for (const p of players) {
    if (!p.penalties || p.penalties.length === 0) continue;
    const playerLabel = formatPlayerDisplayLabel(
      p.jerseyNumber,
      p.playerName,
      p.isBench
    );
    for (const pen of p.penalties) {
      rows.push({
        period: pen.period,
        time: pen.time,
        playerLabel,
        infraction: pen.infraction,
        durationLabel: pen.durationLabel,
        minutes: pen.minutes,
      });
    }
  }
  return rows;
}

function TeamGamePlayerCard({
  teamName,
  sideLabel,
  players,
  cardClass,
  dividerClass,
}: {
  teamName: string;
  sideLabel: "Home" | "Away";
  players: PlayerGameStat[];
  cardClass: string;
  dividerClass: string;
}) {
  const captionId = useId();
  const sorted = sortGamePlayerStats(players);
  const penalties = collectTeamPenalties(sorted);

  const totalGoals = sorted.reduce((sum, p) => sum + p.goals, 0);
  const totalAssists = sorted.reduce((sum, p) => sum + p.assists, 0);
  const totalPoints = totalGoals + totalAssists;
  const totalPim = sorted.reduce((sum, p) => sum + p.pim, 0);

  return (
    <div className={`${cardClass} overflow-hidden`}>
      <div
        className={`px-4 py-3 border-b ${dividerClass} flex flex-wrap items-center justify-between gap-2`}
      >
        <div className="min-w-0">
          <div className="text-[11px] font-bold uppercase tracking-wide text-[#777770]">
            {sideLabel}
          </div>
          <div className="text-[15px] font-bold text-black truncate">
            {shortenTeamName(teamName)}
          </div>
        </div>
        <div className="text-xs font-semibold text-[#555] tabular-nums">
          {totalPoints} PTS · {totalPim} PIM
        </div>
      </div>

      {sorted.length === 0 ? (
        <div className="px-4 py-3.5 text-xs text-[#707069]">
          No player points or penalties recorded for this team.
        </div>
      ) : (
        <>
          <div
            tabIndex={0}
            role="region"
            aria-labelledby={captionId}
            className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-[#0e6396]"
          >
            <table className="w-full border-collapse tabular-nums">
              <caption id={captionId} className="sr-only">
                {teamName} player points and penalties in this game
              </caption>
              <thead>
                <tr
                  className={`border-b ${dividerClass} text-[11.5px] font-semibold text-[#777770]`}
                >
                  <th scope="col" className="text-left py-2 pl-4 pr-2">
                    Player
                  </th>
                  <th scope="col" className="text-center py-2 px-2 w-10">
                    G
                  </th>
                  <th scope="col" className="text-center py-2 px-2 w-10">
                    A
                  </th>
                  <th scope="col" className="text-center py-2 px-2 w-11">
                    PTS
                  </th>
                  <th scope="col" className="text-center py-2 pl-2 pr-4 w-12">
                    PIM
                  </th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((p, idx) => {
                  const label = formatPlayerDisplayLabel(
                    p.jerseyNumber,
                    p.playerName,
                    p.isBench
                  );
                  const pts = p.goals + p.assists;
                  return (
                    <tr
                      key={`${p.playerId ?? p.jerseyNumber ?? idx}-${p.isBench ? "bench" : "skater"}`}
                      className={`border-b ${dividerClass} last:border-b-0 text-[13.5px]`}
                    >
                      <th
                        scope="row"
                        className="text-left font-semibold text-black py-2.5 pl-4 pr-2"
                      >
                        {label}
                      </th>
                      <td className="text-center py-2.5 px-2 text-[#333]">
                        {p.goals}
                      </td>
                      <td className="text-center py-2.5 px-2 text-[#555]">
                        {p.assists}
                      </td>
                      <td className="text-center py-2.5 px-2 font-extrabold text-black">
                        {pts}
                      </td>
                      <td
                        className={`text-center py-2.5 pl-2 pr-4 ${
                          p.pim > 0 ? "font-bold text-[#9a3412]" : "text-[#777770]"
                        }`}
                      >
                        {p.pim}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {penalties.length > 0 && (
            <div className={`border-t ${dividerClass} bg-black/[0.015] px-4 py-3`}>
              <div className="text-[11px] font-bold uppercase tracking-wide text-[#6b6b64] mb-1.5">
                Penalties awarded ({penalties.length})
              </div>
              <div className="flex flex-col gap-1.5">
                {penalties.map((pen, idx) => (
                  <div
                    key={`${pen.period}-${pen.time}-${pen.playerLabel}-${idx}`}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 flex items-baseline gap-1.5 flex-wrap">
                      {(pen.period || pen.time) && (
                        <span className="text-[#707069] tabular-nums shrink-0">
                          {[pen.period, pen.time].filter(Boolean).join(" · ")}
                        </span>
                      )}
                      <span className="font-semibold text-black">
                        {pen.playerLabel}
                      </span>
                      <span className="text-[#555]">{pen.infraction}</span>
                    </div>
                    <span className="text-[11px] font-bold text-[#9a3412] bg-[#ffedd5] px-1.5 py-0.5 rounded shrink-0 tabular-nums">
                      {pen.minutes}m
                      {pen.durationLabel &&
                      pen.durationLabel.toLowerCase() !== "minor"
                        ? ` · ${pen.durationLabel}`
                        : ""}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function GamePlayerStatsSection({
  game,
  isMaterial,
}: GamePlayerStatsSectionProps) {
  const cardClass = isMaterial
    ? "bg-[#f4f4ef] rounded-[20px]"
    : "bg-white rounded-[16px] shadow-[0_1px_2px_rgba(0,0,0,0.04)]";
  const dividerClass = isMaterial ? "border-[#e7e7e0]" : "border-[#efefe9]";

  const homePlayers = game.homePlayerStats ?? [];
  const awayPlayers = game.awayPlayerStats ?? [];
  const hasAnyStats = homePlayers.length > 0 || awayPlayers.length > 0;

  return (
    <div
      data-testid="game-player-stats-section"
      className="flex flex-col gap-2.5"
    >
      <div className="flex items-center justify-between gap-2 pl-0.5">
        <span className="text-[13px] font-semibold text-[#6b6b64]">
          Player stats · Points &amp; penalties
        </span>
        <span className="inline-flex items-center bg-[#1d3447] text-[#ffce29] text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-md">
          Debug 99
        </span>
      </div>

      {!hasAnyStats ? (
        <div
          data-testid="game-player-stats-empty"
          className={`${cardClass} px-4 py-3.5 text-xs text-[#707069] leading-relaxed`}
        >
          Player-level points and penalties are not available for this game yet.
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <TeamGamePlayerCard
            teamName={game.homeTeamName}
            sideLabel="Home"
            players={homePlayers}
            cardClass={cardClass}
            dividerClass={dividerClass}
          />
          <TeamGamePlayerCard
            teamName={game.awayTeamName}
            sideLabel="Away"
            players={awayPlayers}
            cardClass={cardClass}
            dividerClass={dividerClass}
          />
        </div>
      )}
    </div>
  );
}
