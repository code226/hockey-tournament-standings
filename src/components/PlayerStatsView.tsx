"use client";

import React, { useId, useMemo, useState } from "react";
import {
  computeTournamentPlayerStats,
  snapshotHasPlayerStats,
  sortTournamentPlayerStats,
  type PlayerStatsScope,
  type PlayerStatsSortKey,
  type SortDirection,
} from "@/lib/engine/player-stats";
import type { TournamentSnapshot } from "@/lib/types";

interface PlayerStatsViewProps {
  snapshot: TournamentSnapshot;
  pinnedTeamId: string;
  isMaterial: boolean;
  isDesktop: boolean;
  asOfLabel?: string;
  onExitDebug99: () => void;
  onBackToStandings?: () => void;
}

function shortenTeamName(name: string): string {
  return name.replace(/\s+MHA\b/i, "").trim();
}

const SORT_COLUMNS: { key: PlayerStatsSortKey; label: string; fullLabel: string }[] = [
  { key: "gp", label: "GP", fullLabel: "Games with stats" },
  { key: "goals", label: "G", fullLabel: "Goals" },
  { key: "assists", label: "A", fullLabel: "Assists" },
  { key: "points", label: "PTS", fullLabel: "Points" },
  { key: "pim", label: "PIM", fullLabel: "Penalty minutes" },
];

export function PlayerStatsView({
  snapshot,
  pinnedTeamId,
  isMaterial,
  isDesktop,
  asOfLabel,
  onExitDebug99,
  onBackToStandings,
}: PlayerStatsViewProps) {
  const captionId = useId();
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedGroupId, setSelectedGroupId] = useState<string>("all");
  const [selectedTeamId, setSelectedTeamId] = useState<string>("all");
  const [scope, setScope] = useState<PlayerStatsScope>("all");
  const [sortKey, setSortKey] = useState<PlayerStatsSortKey>("points");
  const [sortDir, setSortDir] = useState<SortDirection>("desc");
  const [sortAnnouncement, setSortAnnouncement] = useState<string>("");

  const hasPlayoffGames = useMemo(
    () => snapshot.games.some((g) => g.isPlayoff),
    [snapshot.games]
  );

  const hasAnyPlayerStats = useMemo(
    () => snapshotHasPlayerStats(snapshot),
    [snapshot]
  );

  const allPlayers = useMemo(
    () => computeTournamentPlayerStats(snapshot, { scope, includeLive: true }),
    [snapshot, scope]
  );

  // Team dropdown options narrowed by selected group
  const teamOptions = useMemo(() => {
    const groupTeamIds =
      selectedGroupId === "all"
        ? null
        : new Set(
            snapshot.groups.find((g) => g.id === selectedGroupId)?.teamIds ?? []
          );
    return [...snapshot.teams]
      .filter((t) => !groupTeamIds || groupTeamIds.has(t.teamId))
      .sort((a, b) => a.teamName.localeCompare(b.teamName));
  }, [snapshot.groups, snapshot.teams, selectedGroupId]);

  const effectiveTeamId =
    selectedTeamId !== "all" &&
    teamOptions.some((t) => t.teamId === selectedTeamId)
      ? selectedTeamId
      : "all";

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = allPlayers.filter((p) => {
      if (selectedGroupId !== "all" && p.groupId !== selectedGroupId) {
        return false;
      }
      if (effectiveTeamId !== "all" && p.teamId !== effectiveTeamId) {
        return false;
      }
      if (q) {
        const haystack = `${p.displayLabel} ${p.teamName} ${p.groupName ?? ""}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
    return sortTournamentPlayerStats(filtered, sortKey, sortDir);
  }, [allPlayers, selectedGroupId, effectiveTeamId, searchQuery, sortKey, sortDir]);

  const totals = useMemo(() => {
    let goals = 0;
    let assists = 0;
    let points = 0;
    let pim = 0;
    for (const p of filteredAndSorted) {
      goals += p.goals;
      assists += p.assists;
      points += p.points;
      pim += p.pim;
    }
    return {
      players: filteredAndSorted.length,
      goals,
      assists,
      points,
      pim,
    };
  }, [filteredAndSorted]);

  const handleSort = (nextKey: PlayerStatsSortKey) => {
    let nextDir: SortDirection;
    if (sortKey === nextKey) {
      nextDir = sortDir === "desc" ? "asc" : "desc";
    } else {
      nextDir = "desc";
    }
    setSortKey(nextKey);
    setSortDir(nextDir);
    const col = SORT_COLUMNS.find((c) => c.key === nextKey);
    setSortAnnouncement(
      `Sorted by ${col?.fullLabel ?? nextKey}, ${nextDir === "asc" ? "ascending" : "descending"}, ${filteredAndSorted.length} players`
    );
  };

  const hasActiveFilters =
    searchQuery.trim() !== "" ||
    selectedGroupId !== "all" ||
    effectiveTeamId !== "all";

  const clearFilters = () => {
    setSearchQuery("");
    setSelectedGroupId("all");
    setSelectedTeamId("all");
  };

  const cardClass = isDesktop
    ? "bg-[#f5f5f0] rounded-[20px]"
    : isMaterial
      ? "bg-[#f4f4ef] rounded-[20px]"
      : "bg-white rounded-[16px] shadow-[0_1px_2px_rgba(0,0,0,0.04)]";
  const dividerClass = isDesktop
    ? "border-[#e7e7e0]"
    : isMaterial
      ? "border-[#e7e7e0]"
      : "border-[#efefe9]";

  return (
    <div
      data-testid="debug99-player-stats-page"
      className="flex flex-col gap-4"
    >
      {/* Debug 99 Header Ribbon */}
      <div
        className={`bg-[#1d3447] text-white ${
          isDesktop ? "rounded-[20px] px-6 py-4" : "rounded-[16px] px-4 py-3.5"
        } flex flex-wrap items-center justify-between gap-3`}
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center bg-[#ffce29] text-black text-[11px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-md">
              Debug 99
            </span>
            <span className="text-xs font-semibold text-white/80">
              Player Stats &amp; Points Awarded
            </span>
            {asOfLabel && (
              <span className="text-[11px] font-bold bg-white/15 text-[#ffce29] px-2 py-0.5 rounded-md">
                {asOfLabel}
              </span>
            )}
          </div>
          <h1
            className={`font-display font-bold tracking-tight mt-1 ${
              isDesktop ? "text-[24px]" : "text-[20px]"
            }`}
          >
            {snapshot.title} · Player Leaders
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isDesktop && onBackToStandings && (
            <button
              type="button"
              onClick={onBackToStandings}
              className="text-xs font-bold px-3 py-1.5 rounded-lg bg-white/12 hover:bg-white/22 text-white cursor-pointer transition"
            >
              ← Standings
            </button>
          )}
          <button
            type="button"
            data-testid="exit-debug99-btn"
            onClick={onExitDebug99}
            className="text-xs font-bold px-3 py-1.5 rounded-lg bg-[#ffce29] hover:opacity-90 text-black cursor-pointer transition"
          >
            Exit Debug 99
          </button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      {hasAnyPlayerStats && (
        <div
          className={`grid ${
            isDesktop ? "grid-cols-5 gap-3" : "grid-cols-3 sm:grid-cols-5 gap-2"
          }`}
        >
          {[
            { label: "Players", value: totals.players },
            { label: "Goals", value: totals.goals },
            { label: "Assists", value: totals.assists },
            { label: "Points", value: totals.points, accent: true },
            { label: "Total PIM", value: totals.pim },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className={`${
                kpi.accent ? "bg-black text-white" : cardClass
              } px-4 py-3 ${isDesktop ? "rounded-[16px]" : "rounded-[14px]"}`}
            >
              <div
                className={`text-[11.5px] font-semibold ${
                  kpi.accent ? "text-[#b5b5ae]" : "text-[#6b6b64]"
                }`}
              >
                {kpi.label}
              </div>
              <div className="font-display text-2xl font-bold tabular-nums mt-0.5">
                {kpi.value}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Empty State when snapshot has no player-level stats */}
      {!hasAnyPlayerStats ? (
        <div
          data-testid="player-stats-empty-state"
          className={`${cardClass} p-6 sm:p-8 text-center flex flex-col items-center gap-3`}
        >
          <div className="text-base font-bold text-black">
            No player-level boxscore stats available yet
          </div>
          <p className="text-sm text-[#6b6b64] max-w-md leading-relaxed">
            {snapshot.title} ({snapshot.scheduleId}) does not have per-game player
            goals, assists, or penalties in this snapshot yet. Switch to a completed
            tournament or sync once games are played.
          </p>
          {isDesktop && onBackToStandings && (
            <button
              type="button"
              onClick={onBackToStandings}
              className="mt-1 bg-black text-white text-xs font-bold px-4 py-2 rounded-[10px] cursor-pointer hover:opacity-90"
            >
              Return to Standings
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Filters & Phase Scope Bar */}
          <div
            className={`${cardClass} ${
              isDesktop ? "px-5 py-4" : "px-3.5 py-3"
            } flex flex-wrap items-center gap-2.5`}
          >
            <input
              type="search"
              aria-label="Search players or teams"
              data-testid="player-stats-search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search #jersey, player, or team…"
              className="flex-1 min-w-[180px] bg-white border border-[#deded6] rounded-[10px] px-3 py-1.5 text-sm text-black placeholder:text-[#888880] focus:outline-none focus:border-[#0e6396]"
            />

            {snapshot.groups.length > 1 && (
              <select
                aria-label="Filter by group"
                data-testid="player-stats-group-filter"
                value={selectedGroupId}
                onChange={(e) => {
                  setSelectedGroupId(e.target.value);
                  setSelectedTeamId("all");
                }}
                className="bg-white border border-[#deded6] rounded-[10px] px-3 py-1.5 text-xs font-semibold text-black cursor-pointer focus:outline-none focus:border-[#0e6396]"
              >
                <option value="all">All groups</option>
                {snapshot.groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            )}

            <select
              aria-label="Filter by team"
              data-testid="player-stats-team-filter"
              value={effectiveTeamId}
              onChange={(e) => setSelectedTeamId(e.target.value)}
              className="bg-white border border-[#deded6] rounded-[10px] px-3 py-1.5 text-xs font-semibold text-black max-w-[240px] cursor-pointer focus:outline-none focus:border-[#0e6396]"
            >
              <option value="all">All teams</option>
              {teamOptions.map((t) => (
                <option key={t.teamId} value={t.teamId}>
                  {shortenTeamName(t.teamName)}
                </option>
              ))}
            </select>

            {hasPlayoffGames && (
              <div
                role="group"
                aria-label="Game scope"
                className="inline-flex items-center bg-white border border-[#deded6] rounded-[10px] p-0.5 text-xs font-semibold"
              >
                {(
                  [
                    { id: "all", label: "All games" },
                    { id: "round-robin", label: "Round robin" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={scope === opt.id}
                    onClick={() => setScope(opt.id)}
                    className={`px-2.5 py-1 rounded-[8px] cursor-pointer transition ${
                      scope === opt.id
                        ? "bg-black text-white"
                        : "text-[#555] hover:text-black"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="text-xs font-bold text-[#0e6396] hover:underline px-1.5 cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>

          {/* Sortable Leaderboard Table */}
          <section className={`${cardClass} overflow-hidden`}>
            <div role="status" aria-live="polite" className="sr-only">
              {sortAnnouncement}
            </div>

            {filteredAndSorted.length === 0 ? (
              <div className="px-6 py-10 text-center text-sm text-[#6b6b64]">
                No players match the current filters.{" "}
                <button
                  type="button"
                  onClick={clearFilters}
                  className="text-[#0e6396] font-bold hover:underline cursor-pointer"
                >
                  Clear filters
                </button>
              </div>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-labelledby={captionId}
                className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-[#0e6396]"
              >
                <table className="w-full border-collapse tabular-nums min-w-[340px]">
                  <caption id={captionId} className="sr-only">
                    {snapshot.title} player scoring and penalty statistics
                  </caption>
                  <thead>
                    <tr
                      className={`border-b ${dividerClass} text-xs font-semibold text-[#777770]`}
                    >
                      <th scope="col" className="w-10 pl-3.5 pr-1 py-2.5 text-center">
                        #
                      </th>
                      <th scope="col" className="py-2.5 px-2 text-left">
                        Player
                      </th>
                      {isDesktop && (
                        <th scope="col" className="py-2.5 px-2 text-left">
                          Team
                        </th>
                      )}
                      {SORT_COLUMNS.map((col, idx) => {
                        const isSorted = sortKey === col.key;
                        const ariaSort = isSorted
                          ? sortDir === "asc"
                            ? "ascending"
                            : "descending"
                          : undefined;
                        return (
                          <th
                            key={col.key}
                            scope="col"
                            aria-sort={ariaSort}
                            className={`p-0 text-center ${
                              idx === SORT_COLUMNS.length - 1 ? "pr-2.5" : ""
                            }`}
                          >
                            <button
                              type="button"
                              aria-description="Sortable"
                              data-testid={`sort-col-${col.key}`}
                              onClick={() => handleSort(col.key)}
                              title={`Sort by ${col.fullLabel}`}
                              className={`w-full min-h-[34px] px-2 py-2 inline-flex items-center justify-center gap-0.5 cursor-pointer transition focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#0e6396] ${
                                isSorted
                                  ? "text-black font-extrabold"
                                  : "text-[#777770] hover:text-black font-semibold"
                              }`}
                            >
                              <span>{col.label}</span>
                              {isSorted && (
                                <span
                                  aria-hidden="true"
                                  className="text-[10px] leading-none"
                                >
                                  {sortDir === "desc" ? "▼" : "▲"}
                                </span>
                              )}
                            </button>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAndSorted.map((row, idx) => {
                      const isPinnedTeam = row.teamId === pinnedTeamId;
                      return (
                        <tr
                          key={row.playerKey}
                          className={`border-b ${dividerClass} last:border-b-0 ${
                            isPinnedTeam ? "bg-[#fbf89b]" : ""
                          }`}
                        >
                          <td className="pl-3.5 pr-1 py-2.5 text-center text-xs font-semibold text-[#6b6b64]">
                            {idx + 1}
                          </td>
                          <th
                            scope="row"
                            className="py-2.5 px-2 text-left font-bold text-[14px] text-black"
                          >
                            <div className="leading-tight">{row.displayLabel}</div>
                            {!isDesktop && (
                              <div className="text-[11px] font-medium text-[#6b6b64] truncate max-w-[165px]">
                                {shortenTeamName(row.teamName)}
                              </div>
                            )}
                          </th>
                          {isDesktop && (
                            <td className="py-2.5 px-2 text-left text-[13.5px] text-[#333]">
                              <div className="font-medium truncate max-w-[240px]">
                                {shortenTeamName(row.teamName)}
                              </div>
                              {row.groupName && snapshot.groups.length > 1 && (
                                <div className="text-[11px] text-[#777770]">
                                  {row.groupName}
                                </div>
                              )}
                            </td>
                          )}
                          <td className="py-2.5 px-2 text-center text-[13.5px] text-[#444]">
                            {row.gp}
                          </td>
                          <td className="py-2.5 px-2 text-center text-[14px] font-semibold">
                            {row.goals}
                          </td>
                          <td className="py-2.5 px-2 text-center text-[14px]">
                            {row.assists}
                          </td>
                          <td className="py-2.5 px-2 text-center text-[14.5px] font-extrabold text-black">
                            {row.points}
                          </td>
                          <td className="py-2.5 pl-2 pr-3.5 text-center text-[13.5px] text-[#444]">
                            {row.pim}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <div
              className={`border-t ${dividerClass} ${
                isDesktop ? "px-6 py-3.5" : "px-4 py-3"
              } text-xs text-[#707069] leading-relaxed`}
            >
              Points awarded = Goals (G) + Assists (A) from Spordle game boxscores.
              GP reflects games with a recorded goal, assist, or penalty.
            </div>
          </section>
        </>
      )}
    </div>
  );
}
