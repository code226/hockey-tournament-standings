"use client";

import React, { useEffect } from "react";
import { formatOrdinal } from "@/lib/engine/standings";
import type {
  SpBacktestMode,
  TeamCalculationAudit,
  TournamentReplayDay,
} from "@/lib/types";

interface DebugDateReplayBarProps {
  days: TournamentReplayDay[];
  selectedDateKey: string | null; // null = Live / All games
  onSelectDateKey: (key: string | null) => void;
  spBacktestMode: SpBacktestMode;
  onChangeSpBacktestMode: (mode: SpBacktestMode) => void;
  sportsmanshipEnabled?: boolean;
  isTier1: boolean;
  onCloseDebug: () => void;
  compact?: boolean;
}

export function DebugDateReplayBar({
  days,
  selectedDateKey,
  onSelectDateKey,
  spBacktestMode,
  onChangeSpBacktestMode,
  sportsmanshipEnabled = true,
  isTier1,
  onCloseDebug,
  compact = false,
}: DebugDateReplayBarProps) {
  // Timeline slots: [day0, day1, ..., dayN-1, null (Live)]
  const activeIndex =
    selectedDateKey === null
      ? days.length
      : days.findIndex((d) => d.key === selectedDateKey);

  const canGoPrev = activeIndex > 0;
  const canGoNext = activeIndex >= 0 && activeIndex < days.length;

  const handlePrev = () => {
    if (!canGoPrev) return;
    const prevIdx = activeIndex - 1;
    onSelectDateKey(days[prevIdx]?.key ?? null);
  };

  const handleNext = () => {
    if (!canGoNext) return;
    const nextIdx = activeIndex + 1;
    if (nextIdx >= days.length) {
      onSelectDateKey(null);
    } else {
      onSelectDateKey(days[nextIdx].key);
    }
  };

  // Keyboard shortcuts: Left/Right arrows step days, 0/Escape resets to Live
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "ArrowLeft" && canGoPrev) {
        e.preventDefault();
        const prevIdx = activeIndex - 1;
        onSelectDateKey(days[prevIdx]?.key ?? null);
      } else if (e.key === "ArrowRight" && canGoNext) {
        e.preventDefault();
        const nextIdx = activeIndex + 1;
        onSelectDateKey(nextIdx >= days.length ? null : days[nextIdx].key);
      } else if (e.key === "0") {
        e.preventDefault();
        onSelectDateKey(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeIndex, canGoNext, canGoPrev, days, onSelectDateKey]);

  const activeDay =
    selectedDateKey === null
      ? null
      : days.find((d) => d.key === selectedDateKey) ?? null;

  return (
    <div
      data-testid="debug-date-replay-bar"
      className={`bg-[#1d3447] text-white border-b border-[#2c4b66] ${
        compact ? "rounded-[14px] px-3 py-2.5" : "px-6 lg:px-8 py-2.5"
      }`}
    >
      <div className="max-w-[1360px] mx-auto flex flex-wrap items-center justify-between gap-2.5">
        {/* Left: Badge + Prev/Next + Day Pills */}
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span className="inline-flex items-center gap-1.5 bg-[#ffce29] text-black text-[11px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-md shrink-0">
            <span>Debug Replay</span>
          </span>

          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={handlePrev}
              disabled={!canGoPrev}
              aria-label="Previous tournament day"
              className="px-2 py-1 rounded-md text-xs font-bold bg-white/10 hover:bg-white/20 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition"
            >
              ← Prev
            </button>
            <button
              type="button"
              onClick={handleNext}
              disabled={!canGoNext}
              aria-label="Next tournament day"
              className="px-2 py-1 rounded-md text-xs font-bold bg-white/10 hover:bg-white/20 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition"
            >
              Next →
            </button>
          </div>

          <div
            role="tablist"
            aria-label="Tournament replay dates"
            className="flex items-center gap-1 overflow-x-auto max-w-full py-0.5"
          >
            {days.map((d) => {
              const active = selectedDateKey === d.key;
              return (
                <button
                  key={d.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelectDateKey(d.key)}
                  title={`${d.label} · ${d.gameCount} games (${d.roundRobinCount} RR${d.playoffCount ? `, ${d.playoffCount} Playoff` : ""})`}
                  className={`px-2.5 py-1 rounded-md text-xs font-bold whitespace-nowrap cursor-pointer transition ${
                    active
                      ? "bg-[#ffce29] text-black shadow-sm"
                      : "bg-white/10 text-white/90 hover:bg-white/20"
                  }`}
                >
                  {d.label}
                </button>
              );
            })}
            <button
              type="button"
              role="tab"
              aria-selected={selectedDateKey === null}
              onClick={() => onSelectDateKey(null)}
              className={`px-2.5 py-1 rounded-md text-xs font-bold whitespace-nowrap cursor-pointer transition ${
                selectedDateKey === null
                  ? "bg-[#1c82d9] text-white shadow-sm"
                  : "bg-white/10 text-white/90 hover:bg-white/20"
              }`}
            >
              Live
            </button>
          </div>
        </div>

        {/* Right: SP Mode Selector + Status + Close */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {sportsmanshipEnabled ? (
            <div className="inline-flex items-center gap-1 bg-black/25 rounded-lg p-0.5">
              <span className="text-[11px] text-white/75 font-semibold px-1.5">
                SP:
              </span>
              {(
                [
                  { id: "prorated", label: isTier1 ? "Prorated" : "Exact" },
                  { id: "zero", label: "0 SP" },
                  { id: "full", label: "Full SP" },
                ] as { id: SpBacktestMode; label: string }[]
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onChangeSpBacktestMode(m.id)}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-bold cursor-pointer transition ${
                    spBacktestMode === m.id
                      ? "bg-white text-black"
                      : "text-white/80 hover:text-white"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          ) : (
            <span
              data-testid="debug-sp-excluded-badge"
              className="inline-flex items-center bg-black/25 text-white/80 text-[11px] font-semibold px-2 py-0.5 rounded-lg"
            >
              SP excluded
            </span>
          )}

          {!compact && (
            <span className="text-[11.5px] text-white/75 hidden xl:inline">
              {activeDay
                ? `Through ${activeDay.label} · ${activeDay.gameCount} games`
                : !sportsmanshipEnabled
                  ? "Sportsmanship rule excluded"
                  : isTier1
                    ? "Tier 1 cumulative SP"
                    : "Tier 2 exact per-game SP & PIM"}
            </span>
          )}

          <button
            type="button"
            onClick={onCloseDebug}
            aria-label="Exit debug replay mode"
            className="text-[11px] font-bold px-2 py-1 rounded-md bg-white/10 hover:bg-white/20 text-white cursor-pointer"
          >
            Exit
          </button>
        </div>
      </div>
    </div>
  );
}

interface TeamCalculationAuditModalProps {
  audit: TeamCalculationAudit | null;
  onClose: () => void;
}

export function TeamCalculationAuditModal({
  audit,
  onClose,
}: TeamCalculationAuditModalProps) {
  useEffect(() => {
    if (!audit) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [audit, onClose]);

  if (!audit) return null;

  return (
    <div
      data-testid="calculation-audit-modal"
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white text-black w-full sm:max-w-2xl rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[88vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#1d3447] text-white px-5 py-4 flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#ffce29]">
              Calculation Audit · {audit.asOfLabel}
            </div>
            <h3 className="font-display text-xl font-bold leading-tight mt-0.5">
              {audit.teamName}
            </h3>
            <p className="text-xs text-white/80 mt-0.5">
              {audit.groupName} · Ranked {formatOrdinal(audit.rank)} ({audit.gp} GP)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-bold px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
          >
            Close
          </button>
        </div>

        {/* Formula Summary */}
        <div className="p-5 overflow-y-auto flex flex-col gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="bg-[#f5f5f0] rounded-xl p-3.5">
              <div className="text-[11px] font-bold uppercase tracking-wide text-[#6b6b64]">
                Points Formula
              </div>
              <div className="font-mono text-sm font-bold text-black mt-1">
                {audit.pointsFormula}
              </div>
              <div className="text-xs text-[#6b6b64] mt-1">
                {!audit.sportsmanshipEnabled
                  ? "Sportsmanship point rule excluded"
                  : audit.spIsEstimated
                    ? "SP prorated from Tier 1 cumulative total"
                    : audit.spBacktestMode === "zero"
                      ? "SP overridden to 0 (Game Points Only)"
                      : audit.spBacktestMode === "full"
                        ? "SP overridden to +1 per game (Full SP)"
                        : "Exact Sportsmanship Points"}
              </div>
            </div>

            <div className="bg-[#f5f5f0] rounded-xl p-3.5">
              <div className="text-[11px] font-bold uppercase tracking-wide text-[#6b6b64]">
                Goal Average (+6 Cap)
              </div>
              <div className="font-mono text-sm font-bold text-black mt-1">
                {audit.goalAvgFormula}
              </div>
              <div className="text-xs text-[#6b6b64] mt-1">
                Raw GF/GA: {audit.rawGf}–{audit.rawGa} · Capped: {audit.cappedGf}–
                {audit.cappedGa}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#f5f5f0] rounded-xl px-3.5 py-2.5 text-xs">
            <span>
              <strong className="text-black">PIM:</strong> {audit.pim} ({audit.pimNote})
            </span>
            {audit.tieBreakReason && (
              <span className="font-bold text-[#0e6396]">
                Tie-breaker: {audit.tieBreakReason}
              </span>
            )}
          </div>

          {/* Per-Game Table */}
          <div>
            <div className="text-xs font-bold uppercase tracking-wide text-[#6b6b64] mb-2">
              Round-Robin Games Included ({audit.games.length})
            </div>
            {audit.games.length === 0 ? (
              <div className="text-sm text-[#6b6b64] bg-[#f5f5f0] rounded-xl p-4">
                No completed round-robin games through {audit.asOfLabel}.
              </div>
            ) : (
              <div className="border border-[#e7e7e0] rounded-xl overflow-x-auto">
                <table className="w-full border-collapse text-xs tabular-nums">
                  <thead>
                    <tr className="bg-[#f5f5f0] border-b border-[#e7e7e0] text-[#6b6b64]">
                      <th className="py-2 px-3 text-left">Date</th>
                      <th className="py-2 px-2 text-left">Opponent</th>
                      <th className="py-2 px-2 text-center">Raw</th>
                      <th className="py-2 px-2 text-center">Capped (+6)</th>
                      <th className="py-2 px-2 text-center">Result</th>
                      {audit.sportsmanshipEnabled && (
                        <th className="py-2 px-3 text-right">SP</th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {audit.games.map((g) => (
                      <tr
                        key={g.gameId}
                        className="border-b border-[#e7e7e0] last:border-b-0"
                      >
                        <td className="py-2 px-3 whitespace-nowrap text-[#555]">
                          {g.dateLabel}
                        </td>
                        <td className="py-2 px-2 font-semibold text-black">
                          {g.isHome ? "vs " : "@ "}
                          {g.opponentName}
                        </td>
                        <td className="py-2 px-2 text-center font-mono">
                          {g.goalsFor}–{g.goalsAgainst}
                        </td>
                        <td className="py-2 px-2 text-center font-mono">
                          {g.cappedGf}–{g.cappedGa}
                          {g.capApplied && (
                            <span className="ml-1 inline-block bg-[#fbf89b] text-black text-[10px] font-bold px-1.5 py-0.5 rounded">
                              +6 cap
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-2 text-center font-bold">
                          {g.result} (+{g.gamePts})
                        </td>
                        {audit.sportsmanshipEnabled && (
                          <td className="py-2 px-3 text-right text-[#444]">
                            {g.spNote}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
