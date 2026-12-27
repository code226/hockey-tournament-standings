"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { TournamentLogo } from "@/components/TournamentLogo";
import type { OnboardingTeamOption } from "@/lib/preferences/user-preferences";
import type { TournamentSummary } from "@/lib/store/tournament-store";
import type { TournamentSnapshot } from "@/lib/types";

interface FirstTimeSetupProps {
  tournaments: TournamentSummary[];
  initialTeamsBySchedule: Record<string, OnboardingTeamOption[]>;
  onPrefetchTournament?: (scheduleId: string) => void;
  onComplete: (scheduleId: string, teamId: string) => Promise<void> | void;
  onSkip: () => void;
}

function CheckIcon({ className }: { className?: string }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M20 6L9 17l-5-5" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </svg>
  );
}

function extractTeamsFromSnapshot(
  snapshot: TournamentSnapshot
): OnboardingTeamOption[] {
  const byId = new Map(snapshot.teams.map((t) => [t.teamId, t]));
  const options: OnboardingTeamOption[] = [];
  const seen = new Set<string>();

  for (const group of snapshot.groups) {
    const groupTeams = group.teamIds
      .map((id) => byId.get(id))
      .filter((t): t is NonNullable<typeof t> => Boolean(t))
      .sort((a, b) => a.teamName.localeCompare(b.teamName));

    for (const team of groupTeams) {
      if (seen.has(team.teamId)) continue;
      seen.add(team.teamId);
      options.push({
        teamId: team.teamId,
        teamName: team.teamName,
        groupId: group.id,
        groupName: group.name,
      });
    }
  }

  const remaining = snapshot.teams
    .filter((t) => !seen.has(t.teamId))
    .sort((a, b) => a.teamName.localeCompare(b.teamName));
  for (const team of remaining) {
    options.push({
      teamId: team.teamId,
      teamName: team.teamName,
      groupId: snapshot.groups[0]?.id ?? "all",
      groupName: snapshot.groups[0]?.name ?? "All Teams",
    });
  }

  return options;
}

export function FirstTimeSetup({
  tournaments,
  initialTeamsBySchedule,
  onPrefetchTournament,
  onComplete,
  onSkip,
}: FirstTimeSetupProps) {
  const [selectedScheduleId, setSelectedScheduleId] = useState<string>("");
  const [selectedTeamId, setSelectedTeamId] = useState<string>("");
  const [teamQuery, setTeamQuery] = useState<string>("");
  const [teamsBySchedule, setTeamsBySchedule] = useState<
    Record<string, OnboardingTeamOption[]>
  >(initialTeamsBySchedule);
  const [loadingScheduleId, setLoadingScheduleId] = useState<string | null>(
    null
  );
  const [teamLoadError, setTeamLoadError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const headingId = useId();
  const searchInputId = useId();
  const tournamentFieldsetRef = useRef<HTMLFieldSetElement | null>(null);
  const teamFieldsetRef = useRef<HTMLFieldSetElement | null>(null);

  useEffect(() => {
    document.title = "Choose Tournament & Team | Hockey Tournament Standings";
  }, []);

  const selectedTournament = useMemo(
    () => tournaments.find((t) => t.scheduleId === selectedScheduleId) ?? null,
    [tournaments, selectedScheduleId]
  );

  const currentTeams = useMemo(
    () => (selectedScheduleId ? teamsBySchedule[selectedScheduleId] ?? [] : []),
    [selectedScheduleId, teamsBySchedule]
  );

  const filteredTeams = useMemo(() => {
    const q = teamQuery.trim().toLowerCase();
    if (!q) return currentTeams;
    return currentTeams.filter(
      (team) =>
        team.teamName.toLowerCase().includes(q) ||
        team.groupName.toLowerCase().includes(q)
    );
  }, [currentTeams, teamQuery]);

  const groupedTeams = useMemo(() => {
    const groups: { groupId: string; groupName: string; teams: OnboardingTeamOption[] }[] = [];
    const indexByGroup = new Map<string, number>();

    for (const team of filteredTeams) {
      const idx = indexByGroup.get(team.groupId);
      if (idx === undefined) {
        indexByGroup.set(team.groupId, groups.length);
        groups.push({
          groupId: team.groupId,
          groupName: team.groupName,
          teams: [team],
        });
      } else {
        groups[idx].teams.push(team);
      }
    }
    return groups;
  }, [filteredTeams]);

  const selectedTeam = useMemo(
    () => currentTeams.find((t) => t.teamId === selectedTeamId) ?? null,
    [currentTeams, selectedTeamId]
  );

  const handleSelectTournament = async (scheduleId: string) => {
    setSelectedScheduleId(scheduleId);
    setSelectedTeamId("");
    setTeamQuery("");
    setValidationError(null);
    setTeamLoadError(null);

    onPrefetchTournament?.(scheduleId);

    // If teams were not preloaded on SSR (e.g. cold cache), fetch them now
    if (!teamsBySchedule[scheduleId] || teamsBySchedule[scheduleId].length === 0) {
      setLoadingScheduleId(scheduleId);
      try {
        const res = await fetch(`/api/tournaments/${scheduleId}`);
        if (!res.ok) {
          throw new Error("Unable to load teams for this tournament.");
        }
        const data = (await res.json()) as { snapshot: TournamentSnapshot };
        const extracted = extractTeamsFromSnapshot(data.snapshot);
        setTeamsBySchedule((prev) => ({
          ...prev,
          [scheduleId]: extracted,
        }));
      } catch {
        setTeamLoadError(
          "Could not load the team list right now. Check your connection and try again."
        );
      } finally {
        setLoadingScheduleId((prev) => (prev === scheduleId ? null : prev));
      }
    }
  };

  const handleSelectTeam = (teamId: string) => {
    setSelectedTeamId(teamId);
    setValidationError(null);
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (!selectedScheduleId) {
      setValidationError("Please choose a tournament first.");
      tournamentFieldsetRef.current?.focus();
      return;
    }

    if (currentTeams.length > 0 && !selectedTeamId) {
      setValidationError("Please pick a hero team to pin before continuing.");
      teamFieldsetRef.current?.focus();
      return;
    }

    setValidationError(null);
    setIsSubmitting(true);
    try {
      await onComplete(selectedScheduleId, selectedTeamId);
    } finally {
      setIsSubmitting(false);
    }
  };

  const isLoadingTeams =
    selectedScheduleId !== "" && loadingScheduleId === selectedScheduleId;
  const showSearch = currentTeams.length > 6;
  const showGroupHeadings = groupedTeams.length > 1;

  return (
    <div className="min-h-screen bg-[#f8f8f4] text-black">
      <main
        data-testid="first-time-setup"
        className="max-w-[780px] mx-auto px-4 sm:px-6 pt-5 sm:pt-10 pb-32 sm:pb-14"
      >
        {/* Black Hero Intro Card */}
        <header className="bg-black text-white rounded-[22px] p-5 sm:p-7 shadow-sm mb-6">
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.08em] text-white/80">
            <span
              className="w-2.5 h-2.5 rounded-full bg-[#f5e236] shrink-0"
              aria-hidden="true"
            />
            <span>Hockey Tournament Standings</span>
          </div>
          <h1
            id={headingId}
            className="font-display text-[28px] sm:text-[34px] font-bold tracking-tight leading-[1.15] mt-2.5"
          >
            Choose your tournament &amp; team
          </h1>
          <p className="text-sm sm:text-[15px] text-white/75 mt-2 max-w-[58ch] leading-relaxed">
            Pick the tournament you are following and pin your hero team for
            live standings, tie-breakers, and playoff scores. You can switch
            anytime.
          </p>
        </header>

        <form
          aria-labelledby={headingId}
          noValidate
          onSubmit={handleSubmit}
          className="flex flex-col gap-6"
        >
          {/* Step 1: Choose Tournament */}
          <fieldset
            ref={tournamentFieldsetRef}
            tabIndex={-1}
            data-testid="setup-tournament-fieldset"
            className="border-0 p-0 m-0 focus:outline-none"
          >
            <legend className="font-display text-lg font-bold text-black mb-3 flex items-center gap-2">
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-black text-white text-xs font-extrabold tabular-nums">
                1
              </span>
              <span>Choose a tournament</span>
            </legend>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {tournaments.map((t) => {
                const isSelected = selectedScheduleId === t.scheduleId;
                const radioId = `setup-tournament-${t.scheduleId}`;
                return (
                  <div key={t.scheduleId} className="relative">
                    <input
                      id={radioId}
                      type="radio"
                      name="tournament"
                      value={t.scheduleId}
                      checked={isSelected}
                      onChange={() => handleSelectTournament(t.scheduleId)}
                      data-testid={`setup-tournament-radio-${t.scheduleId}`}
                      className="sr-only peer"
                    />
                    <label
                      htmlFor={radioId}
                      data-testid={`setup-tournament-card-${t.scheduleId}`}
                      className={`min-h-[76px] w-full flex items-center gap-3.5 rounded-[16px] p-3.5 cursor-pointer border-2 transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#0e6396] ${
                        isSelected
                          ? "bg-black text-white border-black shadow-sm"
                          : "bg-white text-black border-[#e7e7e0] hover:border-[#b8b8ae]"
                      }`}
                    >
                      <TournamentLogo
                        logoUrl={t.logoUrl}
                        logoAlt={t.logoAlt}
                        title={t.title}
                        surfaceHint={t.logoSurfaceHint}
                        variant={isSelected ? "web" : "ios"}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block font-display text-[15px] font-bold leading-snug">
                          {t.title}
                        </span>
                        <span
                          className={`block text-xs mt-0.5 tabular-nums ${
                            isSelected ? "text-white/75" : "text-[#6b6b64]"
                          }`}
                        >
                          {[
                            t.dateRangeLabel,
                            t.teamCount > 0 ? `${t.teamCount} teams` : null,
                          ]
                            .filter(Boolean)
                            .join(" · ") || "PCAHA Tournament"}
                        </span>
                      </span>
                      <span
                        aria-hidden="true"
                        className={`w-6 h-6 rounded-full shrink-0 inline-flex items-center justify-center border-2 transition-colors ${
                          isSelected
                            ? "bg-[#f5e236] border-[#f5e236] text-black"
                            : "border-[#c4c4bb] bg-transparent text-transparent"
                        }`}
                      >
                        <CheckIcon className="w-3.5 h-3.5" />
                      </span>
                    </label>
                  </div>
                );
              })}
            </div>
          </fieldset>

          {/* Step 2: Pin Hero Team */}
          <fieldset
            ref={teamFieldsetRef}
            tabIndex={-1}
            data-testid="setup-team-fieldset"
            className="border-0 p-0 m-0 focus:outline-none"
          >
            <legend className="font-display text-lg font-bold text-black mb-3 flex items-center gap-2">
              <span
                className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-extrabold tabular-nums ${
                  selectedScheduleId
                    ? "bg-black text-white"
                    : "bg-[#deded6] text-[#555]"
                }`}
              >
                2
              </span>
              <span>Pin your hero team</span>
            </legend>

            {!selectedScheduleId ? (
              <div className="bg-white border border-dashed border-[#cfcfc6] rounded-[18px] p-6 text-center">
                <p className="text-sm text-[#6b6b64]">
                  Choose a tournament above to see its teams and pin your hero
                  team.
                </p>
              </div>
            ) : (
              <div
                className="bg-white border border-[#e7e7e0] rounded-[18px] p-4 sm:p-5 flex flex-col gap-4"
                aria-busy={isLoadingTeams}
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="text-xs font-bold uppercase tracking-[0.06em] text-[#6b6b64]">
                    {selectedTournament?.title}
                  </div>
                  <div className="text-xs font-semibold text-[#6b6b64] tabular-nums">
                    {isLoadingTeams
                      ? "Loading teams…"
                      : `${currentTeams.length} teams`}
                  </div>
                </div>

                {showSearch && !isLoadingTeams && (
                  <search className="flex flex-col gap-1.5">
                    <label
                      htmlFor={searchInputId}
                      className="text-xs font-bold text-[#333]"
                    >
                      Filter teams
                    </label>
                    <div className="relative">
                      <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6b6b64]">
                        <SearchIcon />
                      </span>
                      <input
                        id={searchInputId}
                        type="search"
                        value={teamQuery}
                        onChange={(e) => setTeamQuery(e.target.value)}
                        autoCorrect="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        enterKeyHint="search"
                        placeholder="Search by team or group name…"
                        data-testid="setup-team-search"
                        className="w-full min-h-[48px] text-base rounded-xl border border-[#767676] bg-white pl-10 pr-3.5 py-2.5 text-black placeholder:text-[#6b6b64] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0e6396]"
                      />
                    </div>
                  </search>
                )}

                {teamQuery.trim() !== "" && !isLoadingTeams && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="text-xs font-semibold text-[#6b6b64]"
                  >
                    {filteredTeams.length === 0
                      ? `No teams match "${teamQuery.trim()}".`
                      : `Showing ${filteredTeams.length} of ${currentTeams.length} teams.`}
                  </div>
                )}

                {isLoadingTeams ? (
                  <div className="py-6 flex flex-col items-center gap-3 text-sm text-[#6b6b64]">
                    <progress
                      aria-label="Loading tournament teams"
                      className="w-40 h-2 accent-[#0e6396]"
                    />
                    <span>Loading tournament teams…</span>
                  </div>
                ) : teamLoadError ? (
                  <div
                    role="alert"
                    className="rounded-xl bg-[#fef2f2] border border-[#fca5a5] text-[#991b1b] px-4 py-3 text-sm font-semibold"
                  >
                    {teamLoadError}
                  </div>
                ) : currentTeams.length === 0 ? (
                  <p className="text-sm text-[#6b6b64] py-2">
                    No teams have been posted for this tournament yet. You can
                    continue to view the schedule.
                  </p>
                ) : filteredTeams.length === 0 ? (
                  <div className="py-4 text-center">
                    <button
                      type="button"
                      onClick={() => setTeamQuery("")}
                      className="text-sm font-bold text-[#0e6396] underline underline-offset-2 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0e6396] rounded"
                    >
                      Clear filter
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-4">
                    {groupedTeams.map((grp) => (
                      <div key={grp.groupId} className="flex flex-col gap-2">
                        {showGroupHeadings && (
                          <h2 className="text-xs font-extrabold uppercase tracking-[0.06em] text-[#6b6b64] px-0.5">
                            {grp.groupName}
                          </h2>
                        )}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {grp.teams.map((team) => {
                            const isSelected = selectedTeamId === team.teamId;
                            const teamRadioId = `setup-team-${selectedScheduleId}-${team.teamId}`;
                            return (
                              <div key={team.teamId} className="relative">
                                <input
                                  id={teamRadioId}
                                  type="radio"
                                  name="heroTeam"
                                  value={team.teamId}
                                  checked={isSelected}
                                  onChange={() => handleSelectTeam(team.teamId)}
                                  data-testid={`setup-team-radio-${team.teamId}`}
                                  className="sr-only peer"
                                />
                                <label
                                  htmlFor={teamRadioId}
                                  data-testid={`setup-team-card-${team.teamId}`}
                                  className={`min-h-[48px] w-full flex items-center justify-between gap-2.5 rounded-xl px-3.5 py-2.5 cursor-pointer border transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#0e6396] ${
                                    isSelected
                                      ? "bg-[#fbf89b] border-2 border-black text-black font-bold"
                                      : "bg-[#f8f8f4] border-[#e5e5dd] hover:border-[#b8b8ae] text-black font-semibold"
                                  }`}
                                >
                                  <span className="text-sm leading-snug">
                                    {team.teamName}
                                  </span>
                                  {isSelected ? (
                                    <span className="inline-flex items-center gap-1 shrink-0 rounded-full bg-black text-white text-[11px] font-bold px-2 py-0.5">
                                      <CheckIcon className="w-3 h-3 text-[#f5e236]" />
                                      <span>Pinned</span>
                                    </span>
                                  ) : (
                                    <span
                                      aria-hidden="true"
                                      className="w-4 h-4 rounded-full border-2 border-[#c4c4bb] shrink-0"
                                    />
                                  )}
                                </label>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </fieldset>

          {validationError && (
            <div
              role="alert"
              data-testid="setup-validation-error"
              className="rounded-xl bg-[#fef2f2] border border-[#fca5a5] text-[#991b1b] px-4 py-3 text-sm font-semibold"
            >
              {validationError}
            </div>
          )}

          {/* Action Bar: Sticky on mobile, clean footer card on desktop */}
          <div className="fixed inset-x-0 bottom-0 z-20 bg-white/95 backdrop-blur-sm border-t border-[#e2e2da] px-4 py-3 sm:static sm:bg-white sm:border sm:border-[#e7e7e0] sm:rounded-[18px] sm:p-4 sm:backdrop-blur-none">
            <div className="max-w-[780px] mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="min-w-0 text-xs text-[#6b6b64]">
                {selectedTournament && selectedTeam ? (
                  <p className="truncate">
                    <span className="font-bold text-black">
                      {selectedTeam.teamName}
                    </span>{" "}
                    · {selectedTournament.title}
                  </p>
                ) : selectedTournament ? (
                  <p className="truncate">
                    Selected{" "}
                    <span className="font-bold text-black">
                      {selectedTournament.title}
                    </span>{" "}
                    — now pick your team
                  </p>
                ) : (
                  <p>Pick a tournament and hero team to get started.</p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={onSkip}
                  disabled={isSubmitting}
                  data-testid="setup-skip-button"
                  className="min-h-[48px] px-4 py-2.5 rounded-xl text-sm font-bold text-[#555] hover:bg-black/5 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0e6396] disabled:opacity-50"
                >
                  Skip for now
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  data-testid="setup-submit-button"
                  className="min-h-[48px] px-5 py-2.5 rounded-xl bg-black text-white text-sm font-bold hover:bg-[#1f1f1f] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0e6396] disabled:opacity-60"
                >
                  {isSubmitting ? "Opening standings…" : "View standings"}
                </button>
              </div>
            </div>
          </div>
        </form>
      </main>
    </div>
  );
}
