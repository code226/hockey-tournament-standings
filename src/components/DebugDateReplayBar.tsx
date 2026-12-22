"use client";

import React, { useEffect } from "react";
import { formatOrdinal } from "@/lib/engine/standings";
import type {
  SpBacktestMode,
  TeamCalculationAudit,
  TeamDayDelta,
  TournamentReplayDay,
} from "@/lib/types";

interface DebugDateReplayBarProps {
  days: TournamentReplayDay[];
  selectedDateKey: string | null;
  onSelectDateKey: (dateKey: string | null) => void;
  onResetToLive: () => void;
  spMode: SpBacktestMode;
  onChangeSpMode: (mode: SpBacktestMode) => void;
  usesTier2ExactSp: boolean;
  completedGamesThroughCutoff: number;
  totalGames: number;
  onCloseDebug: () => void;
  variant: "web" | "mobile";
  onOpenPinnedAudit?: () => void;
}

const SP_MODE_OPTIONS: {
  id: SpBacktestMode;
  shortLabel: string;
  fullLabel: string;
}[] = [
  { id: "prorated", shortLabel: "Prorated", fullLabel: "Prorated / Capped SP" },
  { id: "zero", shortLabel: "0 SP", fullLabel: "Game Points Only (0 SP)" },
  { id: "full", shortLabel: "Full SP", fullLabel: "Full SP (+1/game)" },
];

function shortenOpponent(name: string): string {
  return name.replace(/\s+MHA\b/i, "").trim();
}

export function DebugDateReplayBar({
  days,
  selectedDateKey,
  onSelectDateKey,
  onResetToLive,
  spMode,
  onChangeSpMode,
  usesTier2ExactSp,
  completedGamesThroughCutoff,
  totalGames,
  onCloseDebug,
  variant,
  onOpenPinnedAudit,
}: DebugDateReplayBarProps) {
  // Position in the ordered sequence [...days, Live]:
  // 0 .. days.length-1 = specific day, days.length = Live
  const currentIdx =
    selectedDateKey === null
      ? days.length
      : days.findIndex((d) => d.dateKey === selectedDateKey);
  const resolvedIdx = currentIdx === -1 ? days.length : currentIdx;

  const canStepPrev = days.length > 0 && resolvedIdx > 0;
  const canStepNext = days.length > 0 && resolvedIdx < days.length;

  const handleStepPrev = () => {
    if (!canStepPrev) return;
    const prevIdx = resolvedIdx - 1;
    onSelectDateKey(days[prevIdx]?.dateKey ?? null);
  };

  const handleStepNext = () => {
    if (!canStepNext) return;
    const nextIdx = resolvedIdx + 1;
    if (nextIdx >= days.length) {
      onResetToLive();
    } else {
      onSelectDateKey(days[nextIdx].dateKey);
    }
  };

  // Keyboard navigation: Left/Right arrows step days, Home = first day, End = Live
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
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === "ArrowLeft") {
        if (days.length > 0 && resolvedIdx > 0) {
          e.preventDefault();
          onSelectDateKey(days[resolvedIdx - 1].dateKey);
        }
      } else if (e.key === "ArrowRight") {
        if (days.length > 0 && resolvedIdx < days.length) {
          e.preventDefault();
          const nextIdx = resolvedIdx + 1;
          if (nextIdx >= days.length) {
            onResetToLive();
          } else {
            onSelectDateKey(days[nextIdx].dateKey);
          }
        }
      } else if (e.key === "Home" && days.length > 0) {
        e.preventDefault();
        onSelectDateKey(days[0].dateKey);
      } else if (e.key === "End") {
        e.preventDefault();
        onResetToLive();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [days, resolvedIdx, onSelectDateKey, onResetToLive]);

  const activeLabel =
    selectedDateKey === null
      ? "Live"
      : days.find((d) => d.dateKey === selectedDateKey)?.label ?? "Live";

  const isMobile = variant === "mobile";

  return (
    <div
      role="region"
      aria-label="Date replay debug bar"
      data-testid="debug-date-replay-bar"
      className={`bg-[#141414] text-white border-b border-[#2d2d2d] ${
        isMobile ? "px-3.5 py-2.5 text-xs" : "px-6 lg:px-8 py-2.5 text-xs"
      }`}
    >
      <div
        className={`${
          isMobile
            ? "flex flex-col gap-2"
            : "max-w-[1360px] mx-auto flex flex-wrap items-center justify-between gap-2.5"
        }`}
      >
        {/* Left: Label + Prev/Next + Date Pills */}
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1.5 bg-[#f5e236] text-black font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-[6px] text-[10.5px] shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-black" />
            Replay
          </span>

          <div className="inline-flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleStepPrev}
              disabled={!canStepPrev}
              data-testid="replay-prev-btn"
              title="Previous tournament day (←)"
              className="px-2 py-1 rounded-[7px] font-bold border border-[#3a3a3a] bg-[#222] text-white hover:bg-[#303030] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition"
            >
              ← Prev
            </button>
            <button
              type="button"
              onClick={handleStepNext}
              disabled={!canStepNext}
              data-testid="replay-next-btn"
              title="Next tournament day (→)"
              className="px-2 py-1 rounded-[7px] font-bold border border-[#3a3a3a] bg-[#222] text-white hover:bg-[#303030] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition"
            >
              Next →
            </button>
          </div>

          {/* Clickable Date Pills */}
          <div
            className="flex items-center gap-1 overflow-x-auto py-0.5 max-w-full"
            role="tablist"
            aria-label="Tournament replay days"
          >
            {days.map((d) => {
              const active = selectedDateKey === d.dateKey;
              return (
                <button
                  key={d.dateKey}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`replay-day-${d.dateKey}`}
                  onClick={() => onSelectDateKey(d.dateKey)}
                  title={`${d.label}: ${d.gameCount} games (${d.roundRobinCount} RR, ${d.playoffCount} PO)`}
                  className={`px-2.5 py-1 rounded-[7px] font-bold whitespace-nowrap cursor-pointer transition ${
                    active
                      ? "bg-[#f5e236] text-black"
                      : "bg-[#242424] text-[#d6d6cf] hover:bg-[#323232]"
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
              data-testid="replay-day-live"
              onClick={onResetToLive}
              title="Reset to full live standings (End)"
              className={`px-2.5 py-1 rounded-[7px] font-bold whitespace-nowrap cursor-pointer transition ${
                selectedDateKey === null
                  ? "bg-[#0e6396] text-white"
                  : "bg-[#242424] text-[#d6d6cf] hover:bg-[#323232]"
              }`}
            >
              Live
            </button>
          </div>
        </div>

        {/* Right: SP Mode Selector + Progress + Audit + Close */}
        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2">
          {!usesTier2ExactSp ? (
            <div
              className="inline-flex items-center gap-1 bg-[#222] border border-[#363636] rounded-[8px] p-0.5"
              role="group"
              aria-label="Tier 1 Sportsmanship Point backtest mode"
            >
              <span className="text-[10.5px] font-semibold text-[#a8a8a0] pl-1.5 pr-0.5">
                SP:
              </span>
              {SP_MODE_OPTIONS.map((opt) => {
                const active = spMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`replay-sp-${opt.id}`}
                    onClick={() => onChangeSpMode(opt.id)}
                    title={opt.fullLabel}
                    className={`px-2 py-0.5 rounded-[6px] font-bold text-[11px] cursor-pointer transition ${
                      active
                        ? "bg-white text-black"
                        : "text-[#cfcfc8] hover:text-white"
                    }`}
                  >
                    {opt.shortLabel}
                  </button>
                );
              })}
            </div>
          ) : (
            <span className="px-2 py-0.5 rounded-[6px] bg-[#0e6396]/30 text-[#8fd0ff] font-semibold text-[11px]">
              Tier 2 exact SP
            </span>
          )}

          <span
            data-testid="replay-status-summary"
            className="text-[11px] text-[#b5b5ae] tabular-nums"
          >
            {activeLabel} · {completedGamesThroughCutoff}/{totalGames} final
          </span>

          {onOpenPinnedAudit && (
            <button
              type="button"
              onClick={onOpenPinnedAudit}
              data-testid="replay-open-audit-btn"
              className="px-2 py-1 rounded-[7px] font-bold bg-[#262626] border border-[#444] text-[#f5e236] hover:bg-[#333] cursor-pointer transition"
            >
              Audit
            </button>
          )}

          <button
            type="button"
            onClick={onCloseDebug}
            aria-label="Exit debug replay mode"
            title="Exit debug replay mode (Shift+D)"
            className="px-1.5 py-1 rounded-[6px] text-[#a8a8a0] hover:text-white hover:bg-[#2c2c2c] font-bold cursor-pointer transition"
          >
            ✕
          </button>
        </div>
      </div>
    </div>
  );
}

interface TeamCalculationAuditModalProps {
  audit: TeamCalculationAudit | null;
  cutoffLabel: string;
  delta?: TeamDayDelta | null;
  onClose: () => void;
}

export function TeamCalculationAuditModal({
  audit,
  cutoffLabel,
  delta,
  onClose,
}: TeamCalculationAuditModalProps) {
  useEffect(() => {
    if (!audit) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [audit, onClose]);

  if (!audit) return null;

  const totalGamePts = audit.games.reduce((sum, g) => sum + g.gamePts, 0);
  const hasTier2Cols = audit.spMode === "tier2-exact";

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Calculation audit for ${audit.teamName}`}
      data-testid="calculation-audit-modal"
    >
      <div
        className="w-full sm:max-w-2xl bg-[#f8f8f4] sm:rounded-[22px] rounded-t-[24px] p-5 sm:p-6 max-h-[88vh] overflow-y-auto shadow-2xl flex flex-col gap-4 text-black"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span className="inline-flex items-center bg-black text-[#f5e236] text-[11px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-[6px]">
                Calculation Audit
              </span>
              <span className="text-xs font-semibold text-[#6b6b64]">
                As of {cutoffLabel} · {audit.groupName}
              </span>
            </div>
            <h3 className="font-display text-xl font-bold leading-tight truncate">
              {audit.teamName}
            </h3>
            <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-[#555] tabular-nums">
              <span className="font-bold text-black">
                Rank: {formatOrdinal(audit.rank)}
              </span>
              <span>
                Record: {audit.w}W–{audit.l}L–{audit.t}T ({audit.gp} GP)
              </span>
              {delta && delta.previousRank !== null && delta.rankDelta !== 0 && (
                <span
                  className={`font-bold ${
                    delta.rankDelta > 0 ? "text-[#137333]" : "text-[#c5221f]"
                  }`}
                >
                  {delta.rankDelta > 0
                    ? `▲${delta.rankDelta}`
                    : `▼${Math.abs(delta.rankDelta)}`}{" "}
                  vs prev day
                </span>
              )}
              {delta && delta.ptsDelta > 0 && (
                <span className="font-bold text-[#0e6396]">
                  +{delta.ptsDelta} PTS
                </span>
              )}
              {delta && delta.gpDelta > 0 && (
                <span className="text-[#6b6b64]">+{delta.gpDelta} GP</span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="text-sm font-bold text-[#0e6396] px-2 py-1 shrink-0 cursor-pointer"
          >
            Close
          </button>
        </div>

        {/* Formula Verification Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="bg-white rounded-[16px] p-4 border border-[#e7e7e0]">
            <div className="text-[11.5px] font-semibold uppercase tracking-wide text-[#6b6b64] mb-1">
              Points Formula (W×2 + T×1 + SP×1)
            </div>
            <div
              data-testid="audit-points-formula"
              className="font-mono text-[15px] font-extrabold text-black tabular-nums"
            >
              {audit.pointsFormula}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-[#555]">
              <span className="font-semibold text-black">SP: {audit.sp}</span>
              {audit.spIsEstimated && (
                <span className="bg-[#fbf89b] text-black font-bold px-1.5 py-0.5 rounded text-[10.5px]">
                  Est. SP
                </span>
              )}
            </div>
            <p className="text-[11.5px] text-[#6b6b64] mt-1 leading-snug">
              {audit.spNote}
            </p>
          </div>

          <div className="bg-white rounded-[16px] p-4 border border-[#e7e7e0]">
            <div className="text-[11.5px] font-semibold uppercase tracking-wide text-[#6b6b64] mb-1">
              Goal Avg (+{audit.maxGoalDiffPerGame} Max Diff Cap)
            </div>
            <div
              data-testid="audit-goal-avg-formula"
              className="font-mono text-[15px] font-extrabold text-black tabular-nums"
            >
              {audit.goalAvgFormula}
            </div>
            <div className="mt-2 text-xs text-[#555] tabular-nums flex flex-wrap gap-x-3 gap-y-0.5">
              <span>
                Raw GF/GA: <strong>{audit.rawGf}–{audit.rawGa}</strong>
              </span>
              <span>
                Capped GF/GA: <strong>{audit.cappedGf}–{audit.cappedGa}</strong>
              </span>
            </div>
            <div className="mt-1 text-xs text-[#555] tabular-nums">
              {audit.pimLabel}: <strong>{audit.pim}</strong>
            </div>
          </div>
        </div>

        {/* Tie-Breaker Applied */}
        <div className="bg-white rounded-[14px] px-4 py-3 border border-[#e7e7e0] flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-[#6b6b64]">
            Tie-breaker step applied:
          </span>
          <span
            data-testid="audit-tiebreaker"
            className={`font-bold text-right ${
              audit.tieBreakReason ? "text-[#0e6396]" : "text-[#444]"
            }`}
          >
            {audit.tieBreakReason ?? "None (clear on total points)"}
          </span>
        </div>

        {/* Per-Game Audit Table */}
        <div className="bg-white rounded-[16px] border border-[#e7e7e0] overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#efefe9] flex items-center justify-between">
            <span className="text-xs font-bold text-black">
              Round-robin games included through {cutoffLabel} ({audit.games.length})
            </span>
            <span className="text-[11px] text-[#6b6b64]">
              Max ±{audit.maxGoalDiffPerGame} goal diff per game
            </span>
          </div>

          {audit.games.length === 0 ? (
            <div className="px-4 py-5 text-xs text-[#6b6b64]">
              No completed round-robin games through {cutoffLabel}.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-[#efefe9] text-[#707069] font-semibold">
                    <th className="text-left py-2 pl-4 pr-2">Date</th>
                    <th className="text-left py-2 px-2">Opponent</th>
                    <th className="text-center py-2 px-1.5">Res</th>
                    <th className="text-center py-2 px-2">Raw</th>
                    <th className="text-center py-2 px-2">Capped</th>
                    <th className="text-center py-2 px-2">Pts</th>
                    {hasTier2Cols && (
                      <>
                        <th className="text-center py-2 px-1.5">SP</th>
                        <th className="text-center py-2 pr-4 pl-1.5">PIM</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {audit.games.map((g) => (
                    <tr
                      key={g.gameId}
                      className={`border-b border-[#f1f1eb] ${
                        g.capApplied ? "bg-[#fbf89b]/35" : ""
                      }`}
                    >
                      <td className="py-2.5 pl-4 pr-2 whitespace-nowrap text-[#555]">
                        {g.dateLabel}
                      </td>
                      <td className="py-2.5 px-2 font-semibold text-black">
                        {g.isHome ? "vs " : "@ "}
                        {shortenOpponent(g.opponentName)}
                      </td>
                      <td className="py-2.5 px-1.5 text-center font-bold">
                        {g.result}
                      </td>
                      <td className="py-2.5 px-2 text-center font-semibold">
                        {g.rawScore}
                      </td>
                      <td className="py-2.5 px-2 text-center">
                        <span className="font-bold">{g.cappedScore}</span>
                        {g.capApplied && (
                          <span className="ml-1 inline-block bg-black text-[#f5e236] text-[10px] font-extrabold px-1.5 py-0.5 rounded">
                            +{audit.maxGoalDiffPerGame} cap
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-2 text-center font-bold">
                        +{g.gamePts}
                      </td>
                      {hasTier2Cols && (
                        <>
                          <td className="py-2.5 px-1.5 text-center font-semibold text-[#0e6396]">
                            {g.spAwarded ?? "–"}
                          </td>
                          <td className="py-2.5 pr-4 pl-1.5 text-center text-[#555]">
                            {g.pim ?? "–"}
                          </td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-[#f5f5f0] font-bold text-black">
                    <td colSpan={3} className="py-2.5 pl-4 pr-2">
                      Totals ({audit.games.length} GP)
                    </td>
                    <td className="py-2.5 px-2 text-center">
                      {audit.rawGf}–{audit.rawGa}
                    </td>
                    <td className="py-2.5 px-2 text-center">
                      {audit.cappedGf}–{audit.cappedGa}
                    </td>
                    <td className="py-2.5 px-2 text-center">
                      {totalGamePts}
                      {audit.sp > 0 ? `+${audit.sp}SP` : ""}
                    </td>
                    {hasTier2Cols && (
                      <>
                        <td className="py-2.5 px-1.5 text-center">
                          {audit.sp}
                        </td>
                        <td className="py-2.5 pr-4 pl-1.5 text-center">
                          {audit.pim}
                        </td>
                      </>
                    )}
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
