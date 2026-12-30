"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildTeamCalculationAudit,
  computeReplayDayDiff,
  extractTournamentDays,
  projectSnapshotAsOfDate,
} from "@/lib/engine/date-replay";
import {
  applySportsmanshipRule,
  buildPlayoffBracket,
  computeAllGroupStandings,
  computeLastGameScenarios,
  computeLiveRankProjection,
  isGameCompleted,
} from "@/lib/engine/standings";
import {
  hasTournamentStarted,
  resolveMyTeamBannerState,
} from "@/lib/engine/team-banner";
import {
  DebugDateReplayBar,
  TeamCalculationAuditModal,
} from "@/components/DebugDateReplayBar";
import { FeedbackPromptCard } from "@/components/FeedbackPromptCard";
import { FirstTimeSetup } from "@/components/FirstTimeSetup";
import { GamePlayerStatsSection } from "@/components/GamePlayerStatsSection";
import { MyTeamHeroBanner } from "@/components/MyTeamHeroBanner";
import { PlayerStatsView } from "@/components/PlayerStatsView";
import { SettingsDialog } from "@/components/SettingsDialog";
import { TournamentLogo } from "@/components/TournamentLogo";
import {
  createEmptyClientFeedbackState,
  dismissInlineFeedbackPrompt,
  flushPendingFeedback,
  getTournamentFeedbackRecord,
  markFeedbackSubmitted,
  markInlineFeedbackPromptShown,
  readClientFeedbackState,
  shouldShowInlineFeedbackPrompt,
  type ClientFeedbackState,
} from "@/lib/feedback/feedback-client";
import { hasHeroTeamFinishedTournament } from "@/lib/feedback/hero-team-completion";
import {
  formatLastTeamCookieValue,
  PREF_KEYS,
  readClientPreferences,
  readSavedTeamForSchedule,
  resolveOwningGroupId,
  resolvePinnedTeamForSnapshot,
  writeBrowserCookie,
  writeOnboardingCompletion,
  writePinnedTeamPreference,
  writeSelectedTournamentPreference,
  type OnboardingTeamOption,
} from "@/lib/preferences/user-preferences";
import { IDLE_FRONTEND_POLL_INTERVAL_SECONDS } from "@/lib/config/tournaments";
import { computeNextClientPollDelayMs } from "@/lib/schedules/tournament-activity";
import type { TournamentSummary } from "@/lib/store/tournament-store";
import type {
  ComputedGroupStandings,
  PlatformPreference,
  PlatformStyle,
  PlayoffBracketMatchup,
  ScrapedGame,
  SpBacktestMode,
  TeamDayDelta,
  TournamentPollingPolicy,
  TournamentSnapshot,
} from "@/lib/types";

interface TournamentPayload {
  snapshot: TournamentSnapshot;
  groupStandings: ComputedGroupStandings[];
  playoffBracket: PlayoffBracketMatchup[];
  polling?: TournamentPollingPolicy;
}

interface TournamentAppProps {
  initialTournaments: TournamentSummary[];
  initialPayload: TournamentPayload;
  initialHasOnboarded?: boolean;
  initialPinnedTeamId?: string | null;
  initialOnboardingTeams?: Record<string, OnboardingTeamOption[]>;
}

type MobileTab = "my-team" | "standings" | "games" | "players";
type DesktopView = "standings" | "players";
type AuthProvider = "guest" | "apple" | "google";

function formatShortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "just now";
  const parts = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "America/Vancouver",
  }).formatToParts(d);
  const hour = parts.find((p) => p.type === "hour")?.value ?? "";
  const minute = parts.find((p) => p.type === "minute")?.value ?? "";
  const dayPeriod = (
    parts.find((p) => p.type === "dayPeriod")?.value ?? ""
  ).toLowerCase();
  return `${hour}:${minute} ${dayPeriod}`;
}

function formatGameStatusLabel(g: ScrapedGame): string {
  if (g.status === "live") return "Live";
  if (g.status === "final_ot") return "Final/OT";
  if (g.status === "final_so") return "Final/SO";
  if (g.status === "final") return "Final";
  return g.timeLabel || "Scheduled";
}

function shortenTeamName(name: string): string {
  // Trim repetitive "MHA" / division suffixes for crisp mobile fit while keeping full name in tooltips
  return name.replace(/\s+MHA\b/i, "").trim();
}

function detectAutoPlatform(
  authProvider: AuthProvider,
  viewportWidth: number
): PlatformStyle {
  if (viewportWidth >= 1024) return "web";
  if (authProvider === "apple") return "ios";
  if (authProvider === "google") return "material3";
  if (typeof navigator !== "undefined") {
    const ua = navigator.userAgent || "";
    if (/iPhone|iPad|iPod|Macintosh/i.test(ua) && !/Android/i.test(ua)) {
      return "ios";
    }
    if (/Android/i.test(ua)) {
      return "material3";
    }
  }
  return "ios";
}

/* ---------- Icons ---------- */
function ShieldIcon({ active }: { active?: boolean }) {
  return (
    <svg
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={active ? 2.2 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 3l7 3v5c0 5-3 8.5-7 10-4-1.5-7-5-7-10V6l7-3z" />
    </svg>
  );
}

function StandingsIcon({ active }: { active?: boolean }) {
  return (
    <svg
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={active ? 2.2 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 6h16M4 12h12M4 18h8" />
    </svg>
  );
}

function GamesIcon({ active }: { active?: boolean }) {
  return (
    <svg
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={active ? 2.2 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3" y="4" width="18" height="17" rx="2" />
      <path d="M16 2v4M8 2v4M3 10h18" />
    </svg>
  );
}

function PlayersIcon({ active }: { active?: boolean }) {
  return (
    <svg
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={active ? 2.2 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  );
}

function RefreshIcon({ spinning }: { spinning?: boolean }) {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={spinning ? "animate-spin" : ""}
    >
      <path d="M21 12a9 9 0 1 1-2.64-6.36L21 8" />
      <path d="M21 3v5h-5" />
    </svg>
  );
}

function ChevronDownIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

function SettingsGearIcon() {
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
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

export function TournamentApp({
  initialTournaments,
  initialPayload,
  initialHasOnboarded = true,
  initialPinnedTeamId,
  initialOnboardingTeams,
}: TournamentAppProps) {
  const [tournaments, setTournaments] =
    useState<TournamentSummary[]>(initialTournaments);
  const [payload, setPayload] = useState<TournamentPayload>(initialPayload);
  const [showOnboarding, setShowOnboarding] = useState<boolean>(
    !initialHasOnboarded
  );
  const [selectedScheduleId, setSelectedScheduleId] = useState<string>(
    initialPayload.snapshot.scheduleId
  );
  const [pinnedTeamId, setPinnedTeamId] = useState<string>(() =>
    resolvePinnedTeamForSnapshot(initialPayload.snapshot, initialPinnedTeamId)
  );
  const [selectedGroupId, setSelectedGroupId] = useState<string>(() => {
    const resolvedTeam = resolvePinnedTeamForSnapshot(
      initialPayload.snapshot,
      initialPinnedTeamId
    );
    return resolveOwningGroupId(initialPayload.snapshot, resolvedTeam);
  });

  const pinnedTeamIdRef = useRef<string>(pinnedTeamId);
  pinnedTeamIdRef.current = pinnedTeamId;
  const prefetchedPayloadsRef = useRef<
    Map<string, Promise<TournamentPayload | null>>
  >(new Map());

  const [activeTab, setActiveTab] = useState<MobileTab>("my-team");
  const [selectedGameId, setSelectedGameId] = useState<string | null>(null);
  const [stylePref, setStylePref] = useState<PlatformPreference>("auto");
  const [authProvider, setAuthProvider] = useState<AuthProvider>("guest");
  const [viewportWidth, setViewportWidth] = useState<number>(1280);
  const [isOffline, setIsOffline] = useState<boolean>(false);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [showTeamPicker, setShowTeamPicker] = useState<boolean>(false);
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [teamSearch, setTeamSearch] = useState<string>("");
  const [debugEnabled, setDebugEnabled] = useState<boolean>(false);
  const [playerStatsDebugEnabled, setPlayerStatsDebugEnabled] =
    useState<boolean>(false);
  const [desktopView, setDesktopView] = useState<DesktopView>("standings");
  const [replayDateKey, setReplayDateKey] = useState<string | null>(null);
  const [spBacktestMode, setSpBacktestMode] = useState<SpBacktestMode>("prorated");
  const [auditTeamId, setAuditTeamId] = useState<string | null>(null);
  const [spRuleBySchedule, setSpRuleBySchedule] = useState<
    Record<string, boolean>
  >({});
  const [feedbackHydrated, setFeedbackHydrated] = useState<boolean>(false);
  const [feedbackStorageAvailable, setFeedbackStorageAvailable] =
    useState<boolean>(false);
  const [feedbackState, setFeedbackState] = useState<ClientFeedbackState>(
    createEmptyClientFeedbackState
  );
  const [inlinePromptActiveScheduleId, setInlinePromptActiveScheduleId] =
    useState<string | null>(null);
  const [inlinePromptClosedSchedules, setInlinePromptClosedSchedules] =
    useState<Record<string, boolean>>({});

  const etagRef = useRef<string | null>(null);
  const lastPollAtRef = useRef<number>(Date.now());

  const handleInlineFeedbackViewed = useCallback(() => {
    const scheduleId = payload.snapshot.scheduleId;
    setInlinePromptActiveScheduleId(scheduleId);
    const next = markInlineFeedbackPromptShown(scheduleId);
    setFeedbackState(next);
  }, [payload.snapshot.scheduleId]);

  const handleInlineFeedbackDismiss = useCallback(() => {
    const scheduleId = payload.snapshot.scheduleId;
    const next = dismissInlineFeedbackPrompt(scheduleId);
    setFeedbackState(next);
    setInlinePromptClosedSchedules((prev) => ({
      ...prev,
      [scheduleId]: true,
    }));
  }, [payload.snapshot.scheduleId]);

  const handleInlineFeedbackSubmitted = useCallback(
    (rating: 1 | 2 | 3 | 4 | 5) => {
      const scheduleId = payload.snapshot.scheduleId;
      setInlinePromptActiveScheduleId(scheduleId);
      const next = markFeedbackSubmitted(rating, scheduleId);
      setFeedbackState(next);
    },
    [payload.snapshot.scheduleId]
  );

  const handleSettingsFeedbackSubmitted = useCallback(
    (rating: 1 | 2 | 3 | 4 | 5) => {
      const scheduleId = payload.snapshot.scheduleId;
      const next = markFeedbackSubmitted(rating, scheduleId);
      setFeedbackState(next);
      setInlinePromptClosedSchedules((prev) => ({
        ...prev,
        [scheduleId]: true,
      }));
    },
    [payload.snapshot.scheduleId]
  );

  const includeSportsmanship =
    spRuleBySchedule[payload.snapshot.scheduleId] ??
    payload.snapshot.ruleSet.sportsmanship.enabled;

  const handleToggleSportsmanship = useCallback(
    (next: boolean) => {
      const scheduleId = payload.snapshot.scheduleId;
      setSpRuleBySchedule((prev) => ({
        ...prev,
        [scheduleId]: next,
      }));
      try {
        localStorage.setItem(`hts_sp_rule_${scheduleId}`, next ? "1" : "0");
      } catch {
        // ignore storage errors
      }
    },
    [payload.snapshot.scheduleId]
  );

  const handleToggleDebug = useCallback((next: boolean) => {
    setDebugEnabled(next);
    if (!next) {
      setReplayDateKey(null);
      setSpBacktestMode("prorated");
      setAuditTeamId(null);
    }
    try {
      if (next) sessionStorage.setItem("hts_debug_replay", "1");
      else sessionStorage.removeItem("hts_debug_replay");
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleExitPlayerStatsDebug = useCallback(() => {
    setPlayerStatsDebugEnabled(false);
    setDesktopView("standings");
    setActiveTab((prev) => (prev === "players" ? "my-team" : prev));
    try {
      sessionStorage.removeItem("hts_debug_player_stats");
      const url = new URL(window.location.href);
      if (url.searchParams.get("debug") === "99") {
        url.searchParams.delete("debug");
        const cleanSearch = url.searchParams.toString();
        const nextUrl = `${url.pathname}${cleanSearch ? `?${cleanSearch}` : ""}${url.hash}`;
        window.history.replaceState({}, "", nextUrl);
      }
    } catch {
      // ignore storage / history errors
    }
  }, []);

  // Load tournament payload when switching tournaments or polling
  const fetchTournament = useCallback(
    async (
      scheduleId: string,
      useEtag = true,
      preferredTeamId?: string | null
    ) => {
      try {
        const headers: Record<string, string> = {};
        if (useEtag && etagRef.current) {
          headers["If-None-Match"] = etagRef.current;
        }
        const res = await fetch(`/api/tournaments/${scheduleId}`, { headers });
        if (res.status === 304) {
          lastPollAtRef.current = Date.now();
          return null;
        }
        if (!res.ok) return null;
        lastPollAtRef.current = Date.now();
        const newEtag = res.headers.get("etag");
        if (newEtag) etagRef.current = newEtag;
        const data = (await res.json()) as TournamentPayload;
        setPayload(data);

        // Keep pinned team & active group aligned for the selected tournament
        const savedTeam = readSavedTeamForSchedule(scheduleId);
        const fallbackCurrent =
          data.snapshot.scheduleId === scheduleId &&
          useEtag &&
          data.snapshot.teams.some((t) => t.teamId === pinnedTeamIdRef.current)
            ? pinnedTeamIdRef.current
            : null;
        const nextTeamId = resolvePinnedTeamForSnapshot(
          data.snapshot,
          preferredTeamId ?? fallbackCurrent,
          savedTeam
        );
        setPinnedTeamId(nextTeamId);
        if (nextTeamId) {
          writeBrowserCookie(
            PREF_KEYS.lastTeamCookie,
            formatLastTeamCookieValue(scheduleId, nextTeamId)
          );
        }

        setSelectedGroupId((prev) =>
          resolveOwningGroupId(data.snapshot, nextTeamId, prev)
        );
        return data;
      } catch {
        // Offline or network blip; keep cached state
        return null;
      }
    },
    []
  );

  // Hydrate client viewport, online state, and saved preferences once on mount
  useEffect(() => {
    const updateViewport = () => setViewportWidth(window.innerWidth);
    updateViewport();
    window.addEventListener("resize", updateViewport);

    setIsOffline(!navigator.onLine);
    const onOnline = () => {
      setIsOffline(false);
      void flushPendingFeedback();
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    const fbSnapshot = readClientFeedbackState();
    setFeedbackState(fbSnapshot.state);
    setFeedbackStorageAvailable(fbSnapshot.storageAvailable);
    setFeedbackHydrated(true);
    if (navigator.onLine) {
      void flushPendingFeedback();
    }

    try {
      const params = new URLSearchParams(window.location.search);
      const debugParam = params.get("debug");
      if (debugParam === "0") {
        sessionStorage.removeItem("hts_debug_replay");
        sessionStorage.removeItem("hts_debug_player_stats");
      } else if (debugParam === "1") {
        setDebugEnabled(true);
        sessionStorage.setItem("hts_debug_replay", "1");
      } else if (
        debugParam !== "99" &&
        sessionStorage.getItem("hts_debug_replay") === "1"
      ) {
        setDebugEnabled(true);
      }

      if (debugParam === "99") {
        setPlayerStatsDebugEnabled(true);
        sessionStorage.setItem("hts_debug_player_stats", "1");
      } else if (
        debugParam !== "1" &&
        debugParam !== "0" &&
        sessionStorage.getItem("hts_debug_player_stats") === "1"
      ) {
        setPlayerStatsDebugEnabled(true);
      }

      const savedStyle = localStorage.getItem("hts_style") as PlatformPreference | null;
      if (savedStyle && ["auto", "ios", "material3", "web"].includes(savedStyle)) {
        setStylePref(savedStyle);
      }
      const savedAuth = localStorage.getItem("hts_auth") as AuthProvider | null;
      if (savedAuth && ["guest", "apple", "google"].includes(savedAuth)) {
        setAuthProvider(savedAuth);
      }

      const supportedIds = initialTournaments.map((t) => t.scheduleId);
      const clientPrefs = readClientPreferences(localStorage, supportedIds);

      if (!initialHasOnboarded && clientPrefs.hasOnboarded) {
        // Returning visitor whose cookies were cleared or who loaded an offline cached shell
        const targetScheduleId =
          clientPrefs.scheduleId ?? initialPayload.snapshot.scheduleId;
        writeOnboardingCompletion(targetScheduleId, clientPrefs.pinnedTeamId);
        setShowOnboarding(false);
        if (targetScheduleId !== initialPayload.snapshot.scheduleId) {
          setSelectedScheduleId(targetScheduleId);
          etagRef.current = null;
          void fetchTournament(targetScheduleId, false, clientPrefs.pinnedTeamId);
        } else if (
          clientPrefs.pinnedTeamId &&
          initialPayload.snapshot.teams.some(
            (t) => t.teamId === clientPrefs.pinnedTeamId
          )
        ) {
          setPinnedTeamId(clientPrefs.pinnedTeamId);
          setSelectedGroupId(
            resolveOwningGroupId(
              initialPayload.snapshot,
              clientPrefs.pinnedTeamId
            )
          );
        }
      } else if (initialHasOnboarded) {
        const savedTeam = readSavedTeamForSchedule(
          initialPayload.snapshot.scheduleId
        );
        if (
          savedTeam &&
          savedTeam !== initialPinnedTeamId &&
          initialPayload.snapshot.teams.some((t) => t.teamId === savedTeam)
        ) {
          setPinnedTeamId(savedTeam);
          setSelectedGroupId(
            resolveOwningGroupId(initialPayload.snapshot, savedTeam)
          );
          writeBrowserCookie(
            PREF_KEYS.lastTeamCookie,
            formatLastTeamCookieValue(
              initialPayload.snapshot.scheduleId,
              savedTeam
            )
          );
        }
      }
    } catch {
      // ignore storage errors
    }

    return () => {
      window.removeEventListener("resize", updateViewport);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [
    fetchTournament,
    initialHasOnboarded,
    initialPayload.snapshot,
    initialPinnedTeamId,
    initialTournaments,
  ]);

  // Keep page title synchronized with active tournament when not in first-time setup
  useEffect(() => {
    if (showOnboarding) return;
    document.title = `${payload.snapshot.title} | Hockey Tournament Standings`;
  }, [payload.snapshot.title, showOnboarding]);

  // Hydrate per-tournament sportsmanship point rule preference from localStorage
  useEffect(() => {
    const scheduleId = payload.snapshot.scheduleId;
    try {
      const saved = localStorage.getItem(`hts_sp_rule_${scheduleId}`);
      if (saved === "0" || saved === "1") {
        const parsed = saved === "1";
        setSpRuleBySchedule((prev) =>
          prev[scheduleId] === parsed ? prev : { ...prev, [scheduleId]: parsed }
        );
      }
    } catch {
      // ignore storage errors
    }
  }, [payload.snapshot.scheduleId]);

  // Keyboard shortcut: Shift+D toggles opt-in debug date replay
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
      if (e.shiftKey && (e.key === "D" || e.key === "d")) {
        e.preventDefault();
        handleToggleDebug(!debugEnabled);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [debugEnabled, handleToggleDebug]);

  const activePlatform: PlatformStyle = useMemo(() => {
    if (stylePref !== "auto") return stylePref;
    return detectAutoPlatform(authProvider, viewportWidth);
  }, [stylePref, authProvider, viewportWidth]);

  // Persist user choices
  const handleStyleChange = (next: PlatformPreference) => {
    setStylePref(next);
    try {
      localStorage.setItem("hts_style", next);
    } catch {
      // ignore
    }
  };

  const handleAuthSelect = (provider: AuthProvider) => {
    setAuthProvider(provider);
    try {
      localStorage.setItem("hts_auth", provider);
    } catch {
      // ignore
    }
    if (provider === "apple" && viewportWidth < 1024) {
      handleStyleChange("ios");
    } else if (provider === "google" && viewportWidth < 1024) {
      handleStyleChange("material3");
    }
  };

  const handlePinTeam = (teamId: string) => {
    setPinnedTeamId(teamId);
    const owningGroup = payload.snapshot.groups.find((g) =>
      g.teamIds.includes(teamId)
    );
    if (owningGroup) {
      setSelectedGroupId(owningGroup.id);
    }
    writePinnedTeamPreference(selectedScheduleId, teamId);
    setShowTeamPicker(false);
  };

  // Prefetch tournament payload while user chooses their team during first-time setup
  const handlePrefetchTournament = useCallback(
    (scheduleId: string) => {
      if (scheduleId === payload.snapshot.scheduleId) return;
      if (prefetchedPayloadsRef.current.has(scheduleId)) return;
      const promise = fetch(`/api/tournaments/${scheduleId}`)
        .then((res) => (res.ok ? (res.json() as Promise<TournamentPayload>) : null))
        .catch(() => null);
      prefetchedPayloadsRef.current.set(scheduleId, promise);
    },
    [payload.snapshot.scheduleId]
  );

  // Complete first-time onboarding setup
  const handleCompleteOnboarding = async (
    scheduleId: string,
    teamId: string
  ) => {
    writeOnboardingCompletion(scheduleId, teamId || null);
    setSelectedScheduleId(scheduleId);
    setSelectedGameId(null);
    setReplayDateKey(null);
    setAuditTeamId(null);
    etagRef.current = null;

    if (scheduleId === payload.snapshot.scheduleId) {
      const resolvedTeam = resolvePinnedTeamForSnapshot(
        payload.snapshot,
        teamId
      );
      setPinnedTeamId(resolvedTeam);
      setSelectedGroupId(
        resolveOwningGroupId(payload.snapshot, resolvedTeam)
      );
      if (resolvedTeam) {
        writePinnedTeamPreference(scheduleId, resolvedTeam);
      }
      setShowOnboarding(false);
      if (typeof window !== "undefined") window.scrollTo({ top: 0 });
      return;
    }

    const prefetched = prefetchedPayloadsRef.current.get(scheduleId);
    const data = prefetched ? await prefetched : null;
    if (data) {
      setPayload(data);
      const resolvedTeam = resolvePinnedTeamForSnapshot(data.snapshot, teamId);
      setPinnedTeamId(resolvedTeam);
      setSelectedGroupId(resolveOwningGroupId(data.snapshot, resolvedTeam));
      if (resolvedTeam) {
        writePinnedTeamPreference(scheduleId, resolvedTeam);
      }
    } else {
      await fetchTournament(scheduleId, false, teamId);
    }

    setShowOnboarding(false);
    if (typeof window !== "undefined") window.scrollTo({ top: 0 });
  };

  // Skip first-time setup with defaults
  const handleSkipOnboarding = () => {
    const defaultScheduleId = payload.snapshot.scheduleId;
    writeOnboardingCompletion(defaultScheduleId, pinnedTeamId || null);
    setShowOnboarding(false);
    if (typeof window !== "undefined") window.scrollTo({ top: 0 });
  };

  // Switch tournament dropdown
  const handleSelectTournament = async (scheduleId: string) => {
    setSelectedScheduleId(scheduleId);
    setSelectedGameId(null);
    setReplayDateKey(null);
    setAuditTeamId(null);
    setInlinePromptActiveScheduleId(null);
    etagRef.current = null;
    writeSelectedTournamentPreference(scheduleId);
    await fetchTournament(scheduleId, false);
  };

  const activePollingPolicy: TournamentPollingPolicy = useMemo(() => {
    const p = payload.polling;
    return {
      hasLiveTournament: p?.hasLiveTournament ?? false,
      isTournamentLive: p?.isTournamentLive ?? false,
      tournamentStatus: p?.tournamentStatus ?? "unknown",
      liveScheduleIds: p?.liveScheduleIds ?? [],
      scrapingActive: p?.scrapingActive ?? false,
      scrapeIntervalSeconds: p?.scrapeIntervalSeconds ?? null,
      frontendPollIntervalSeconds:
        p?.frontendPollIntervalSeconds ?? IDLE_FRONTEND_POLL_INTERVAL_SECONDS,
      nextTournamentStartAt: p?.nextTournamentStartAt ?? null,
    };
  }, [
    payload.polling?.hasLiveTournament,
    payload.polling?.isTournamentLive,
    payload.polling?.tournamentStatus,
    payload.polling?.scrapingActive,
    payload.polling?.scrapeIntervalSeconds,
    payload.polling?.frontendPollIntervalSeconds,
    payload.polling?.nextTournamentStartAt,
    payload.polling?.liveScheduleIds?.join(","),
  ]);

  // Adaptive frontend polling: every 1 minute while a supported tournament is live,
  // reduced to once a day when no live tournament is in progress (paused during onboarding).
  useEffect(() => {
    if (showOnboarding) return;
    let cancelled = false;
    let timerId: number | null = null;

    const clearTimer = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
    };

    const scheduleNext = () => {
      clearTimer();
      if (cancelled) return;
      const delayMs = computeNextClientPollDelayMs(
        activePollingPolicy,
        Date.now()
      );
      timerId = window.setTimeout(async () => {
        if (cancelled) return;
        if (navigator.onLine && !document.hidden) {
          await fetchTournament(selectedScheduleId, true);
        }
        scheduleNext();
      }, delayMs);
    };

    const maybePollOnResume = async () => {
      if (cancelled || !navigator.onLine || document.hidden) return;
      const now = Date.now();
      const baseIntervalMs =
        Math.max(15, activePollingPolicy.frontendPollIntervalSeconds) * 1000;
      const nextStartMs = activePollingPolicy.nextTournamentStartAt
        ? Date.parse(activePollingPolicy.nextTournamentStartAt)
        : NaN;
      const crossedScheduledStart =
        !activePollingPolicy.hasLiveTournament &&
        !Number.isNaN(nextStartMs) &&
        now >= nextStartMs &&
        lastPollAtRef.current < nextStartMs;

      if (
        now - lastPollAtRef.current >= baseIntervalMs ||
        crossedScheduledStart
      ) {
        await fetchTournament(selectedScheduleId, true);
        scheduleNext();
      }
    };

    const onVisibilityChange = () => {
      if (!document.hidden) {
        void maybePollOnResume();
      }
    };
    const onOnline = () => {
      void maybePollOnResume();
    };

    scheduleNext();
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("online", onOnline);

    return () => {
      cancelled = true;
      clearTimer();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("online", onOnline);
    };
  }, [
    activePollingPolicy,
    fetchTournament,
    selectedScheduleId,
    showOnboarding,
  ]);

  // Manual live public re-scrape from games.pcaha.ca
  const handleLiveSync = async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    setSyncNotice(null);
    try {
      const res = await fetch(
        `/api/tournaments/${selectedScheduleId}/sync?force=true`,
        { method: "POST" }
      );
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        setSyncNotice(errBody.error || "Sync failed — showing cached data");
        return;
      }
      const data = (await res.json()) as TournamentPayload & {
        skippedDueToCooldown?: boolean;
      };
      lastPollAtRef.current = Date.now();
      setPayload((prev) => ({
        snapshot: data.snapshot,
        groupStandings: data.groupStandings,
        playoffBracket: data.playoffBracket,
        polling: data.polling ?? prev.polling,
      }));
      setSyncNotice(
        data.skippedDueToCooldown
          ? "Already synced recently"
          : `Synced ${data.snapshot.games.length} games from PCAHA`
      );
      // Refresh tournament summary list
      fetch("/api/tournaments")
        .then((r) => r.json())
        .then((d) => {
          if (d.tournaments) setTournaments(d.tournaments);
        })
        .catch(() => undefined);
    } catch {
      setSyncNotice("Offline — showing cached standings");
    } finally {
      setIsSyncing(false);
    }
  };

  // Derived data for selected group & pinned team (projected when debug date-replay is active)
  const replayDays = useMemo(
    () => extractTournamentDays(payload.snapshot.games),
    [payload.snapshot.games]
  );

  const replayState = useMemo(() => {
    const baseSnapshot = applySportsmanshipRule(
      payload.snapshot,
      includeSportsmanship
    );
    const spOverridden =
      includeSportsmanship !== payload.snapshot.ruleSet.sportsmanship.enabled;
    const activeCutoff = debugEnabled ? replayDateKey : null;
    const activeSpMode: SpBacktestMode =
      debugEnabled && includeSportsmanship ? spBacktestMode : "prorated";

    if (!spOverridden && activeCutoff === null && activeSpMode === "prorated") {
      return {
        snapshot: payload.snapshot,
        groupStandings: payload.groupStandings,
        playoffBracket: payload.playoffBracket,
        estimatedSpTeamIds: new Set<string>(),
        asOfLabel: "Live / All games",
        dayDeltas: new Map<string, TeamDayDelta>(),
      };
    }

    const projected = projectSnapshotAsOfDate(
      baseSnapshot,
      activeCutoff,
      activeSpMode
    );
    const computedGroups = computeAllGroupStandings(projected.snapshot);
    const computedBracket = buildPlayoffBracket(
      projected.snapshot,
      computedGroups
    );

    let dayDeltas = new Map<string, TeamDayDelta>();
    if (activeCutoff !== null) {
      const cutoffIdx = replayDays.findIndex((d) => d.key === activeCutoff);
      if (cutoffIdx > 0) {
        const prevProj = projectSnapshotAsOfDate(
          baseSnapshot,
          replayDays[cutoffIdx - 1].key,
          activeSpMode
        );
        const prevGroups = computeAllGroupStandings(prevProj.snapshot);
        dayDeltas = computeReplayDayDiff(computedGroups, prevGroups);
      } else if (cutoffIdx === 0) {
        dayDeltas = computeReplayDayDiff(computedGroups, null);
      }
    }

    return {
      snapshot: projected.snapshot,
      groupStandings: computedGroups,
      playoffBracket: computedBracket,
      estimatedSpTeamIds: projected.estimatedSpTeamIds,
      asOfLabel: projected.asOfLabel,
      dayDeltas,
    };
  }, [
    debugEnabled,
    includeSportsmanship,
    payload,
    replayDateKey,
    replayDays,
    spBacktestMode,
  ]);

  const {
    snapshot,
    groupStandings,
    playoffBracket,
    estimatedSpTeamIds,
    asOfLabel,
    dayDeltas,
  } = replayState;

  const auditPayload = useMemo(() => {
    if (!debugEnabled || !auditTeamId) return null;
    for (const grp of groupStandings) {
      const row = grp.rows.find((r) => r.teamId === auditTeamId);
      if (row) {
        return buildTeamCalculationAudit(
          auditTeamId,
          snapshot,
          grp.groupName,
          row,
          {
            asOfLabel,
            spBacktestMode,
            estimatedSpTeamIds,
          }
        );
      }
    }
    return null;
  }, [
    asOfLabel,
    auditTeamId,
    debugEnabled,
    estimatedSpTeamIds,
    groupStandings,
    snapshot,
    spBacktestMode,
  ]);

  const pinnedGroup = useMemo(() => {
    return (
      snapshot.groups.find((g) => g.teamIds.includes(pinnedTeamId)) ??
      snapshot.groups[0]
    );
  }, [snapshot.groups, pinnedTeamId]);

  const pinnedGroupStandings = useMemo(() => {
    return (
      groupStandings.find((g) => g.groupId === pinnedGroup?.id) ??
      groupStandings[0]
    );
  }, [groupStandings, pinnedGroup]);

  const pinnedTeamRow = useMemo(() => {
    return (
      pinnedGroupStandings?.rows.find((r) => r.teamId === pinnedTeamId) ??
      pinnedGroupStandings?.rows[0]
    );
  }, [pinnedGroupStandings, pinnedTeamId]);

  const activeGroupStandings = useMemo(() => {
    return (
      groupStandings.find((g) => g.groupId === selectedGroupId) ??
      groupStandings[0]
    );
  }, [groupStandings, selectedGroupId]);

  const activeGroup = useMemo(() => {
    return (
      snapshot.groups.find((g) => g.id === activeGroupStandings?.groupId) ??
      snapshot.groups[0]
    );
  }, [snapshot.groups, activeGroupStandings]);

  // Pinned team games (live, upcoming, recent)
  const pinnedTeamGames = useMemo(() => {
    if (!pinnedTeamRow) return [];
    return snapshot.games.filter(
      (g) =>
        g.homeTeamId === pinnedTeamRow.teamId ||
        g.awayTeamId === pinnedTeamRow.teamId
    );
  }, [snapshot.games, pinnedTeamRow]);

  const pinnedLiveGame = useMemo(
    () => pinnedTeamGames.find((g) => g.status === "live") ?? null,
    [pinnedTeamGames]
  );

  const pinnedFeaturedGame = useMemo(() => {
    if (pinnedLiveGame) return pinnedLiveGame;
    const nextScheduled = pinnedTeamGames.find((g) => g.status === "scheduled");
    if (nextScheduled) return nextScheduled;
    return pinnedTeamGames[pinnedTeamGames.length - 1] ?? null;
  }, [pinnedLiveGame, pinnedTeamGames]);

  const liveProjection = useMemo(() => {
    if (!pinnedTeamRow || !pinnedGroup) return null;
    return computeLiveRankProjection(
      pinnedTeamRow.teamId,
      pinnedGroup,
      snapshot.teams,
      snapshot.games,
      snapshot.ruleSet
    );
  }, [pinnedTeamRow, pinnedGroup, snapshot]);

  const spEnabled = snapshot.ruleSet.sportsmanship.enabled;

  const tournamentStarted = useMemo(
    () => hasTournamentStarted(snapshot.games),
    [snapshot.games]
  );

  const myTeamBannerState = useMemo(() => {
    if (!pinnedTeamRow) return null;
    return resolveMyTeamBannerState({
      teamRow: pinnedTeamRow,
      group: pinnedGroup,
      games: snapshot.games,
      spEnabled,
      liveProjection,
    });
  }, [pinnedTeamRow, pinnedGroup, snapshot.games, spEnabled, liveProjection]);

  const bannerPlayoffGameId =
    myTeamBannerState?.kind === "playoff-score"
      ? myTeamBannerState.game.id
      : null;

  const pinnedLastCompletedGame = useMemo(() => {
    const finals = pinnedTeamGames.filter(
      (g) =>
        isGameCompleted(g) &&
        g.id !== pinnedFeaturedGame?.id &&
        g.id !== bannerPlayoffGameId
    );
    return finals[finals.length - 1] ?? null;
  }, [pinnedTeamGames, pinnedFeaturedGame, bannerPlayoffGameId]);

  const scenarioBlock = useMemo(() => {
    if (!pinnedTeamRow || !pinnedGroup) {
      return { title: "What the last game means", scenarios: [] };
    }
    return computeLastGameScenarios(
      pinnedTeamRow.teamId,
      pinnedGroup,
      snapshot.teams,
      snapshot.games,
      snapshot.ruleSet
    );
  }, [pinnedTeamRow, pinnedGroup, snapshot]);

  // Games in the currently selected group (plus playoff games)
  const activeGroupGames = useMemo(() => {
    if (!activeGroup) return snapshot.games;
    const set = new Set(activeGroup.teamIds);
    return snapshot.games.filter(
      (g) =>
        !g.isPlayoff && set.has(g.homeTeamId) && set.has(g.awayTeamId)
    );
  }, [snapshot.games, activeGroup]);

  const playoffGames = useMemo(
    () => snapshot.games.filter((g) => g.isPlayoff),
    [snapshot.games]
  );

  const selectedGame = useMemo(
    () => snapshot.games.find((g) => g.id === selectedGameId) ?? null,
    [snapshot.games, selectedGameId]
  );

  const updatedTimeLabel = formatShortTime(snapshot.scrapedAt);
  const rulesFootnote = spEnabled
    ? `Win ${snapshot.ruleSet.points.win}, tie ${snapshot.ruleSet.points.tie}, loss ${snapshot.ruleSet.points.loss}, plus ${snapshot.ruleSet.sportsmanship.points} sportsmanship point (SP). PTS includes SP. Goal avg is goals for ÷ (for + against), with a +${snapshot.ruleSet.goalAverage.maxGoalDiffPerGame} cap per game.`
    : `Win ${snapshot.ruleSet.points.win}, tie ${snapshot.ruleSet.points.tie}, loss ${snapshot.ruleSet.points.loss}. Sportsmanship points excluded. Goal avg is goals for ÷ (for + against), with a +${snapshot.ruleSet.goalAverage.maxGoalDiffPerGame} cap per game.`;

  // Shared Game Detail Component (used on iOS, M3, and Desktop Modal)
  const renderGameDetailContent = (
    game: ScrapedGame,
    isMaterial: boolean
  ) => {
    const cardClass = isMaterial
      ? "bg-[#f4f4ef] rounded-[20px]"
      : "bg-white rounded-[16px] shadow-[0_1px_2px_rgba(0,0,0,0.04)]";
    const dividerClass = isMaterial ? "border-[#e7e7e0]" : "border-[#efefe9]";

    const homeTeamStanding = snapshot.teams.find(
      (t) => t.teamId === game.homeTeamId
    );
    const awayTeamStanding = snapshot.teams.find(
      (t) => t.teamId === game.awayTeamId
    );

    const scoreDiff =
      game.homeScore !== null && game.awayScore !== null
        ? Math.abs(game.homeScore - game.awayScore)
        : 0;
    const mercyTriggered =
      scoreDiff >= snapshot.ruleSet.mercyRule.runningTimeLead;

    const evalSpText = (
      penalties: ScrapedGame["homePenalties"],
      status: ScrapedGame["status"]
    ): { text: string; positive: boolean } => {
      if (!penalties) return { text: "See team SP total", positive: true };
      const ok =
        penalties.pim <= snapshot.ruleSet.sportsmanship.maxPim &&
        !penalties.hasDisqualifyingPenalty;
      if (status === "live") {
        return ok
          ? { text: "SP on track", positive: true }
          : { text: "SP lost", positive: false };
      }
      return ok
        ? { text: "+1 SP earned", positive: true }
        : { text: "0 SP", positive: false };
    };

    return (
      <div className="flex flex-col gap-3.5">
        {/* Scoreboard Card */}
        <div className={`${cardClass} p-4`}>
          <div className="flex items-center justify-between mb-3.5">
            {game.status === "live" ? (
              <span className="inline-flex items-center gap-1.5 bg-black text-white text-xs font-bold px-2.5 py-1 rounded-[7px]">
                <span className="w-2 h-2 rounded-full bg-[#f5e236]" />
                Live
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 bg-[#ededeb] text-[#222] text-xs font-bold px-2.5 py-1 rounded-[7px]">
                {game.playoffLabel || formatGameStatusLabel(game)}
              </span>
            )}
            <span className="text-xs text-[#6b6b64]">
              {game.dateLabel}
              {game.timeLabel ? ` · ${game.timeLabel}` : ""} · {game.rink}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 my-2">
            <span className="text-lg sm:text-xl font-extrabold tracking-tight leading-tight flex-1">
              {shortenTeamName(game.homeTeamName)}
            </span>
            <span className="text-4xl font-extrabold tabular-nums tracking-tight shrink-0 px-2">
              {game.homeScore !== null && game.awayScore !== null
                ? `${game.homeScore} – ${game.awayScore}`
                : "vs"}
            </span>
            <span className="text-lg sm:text-xl font-extrabold tracking-tight leading-tight flex-1 text-right">
              {shortenTeamName(game.awayTeamName)}
            </span>
          </div>

          <div className="flex items-center justify-between text-xs text-[#6b6b64] mt-2">
            <span>
              {game.periodLabel && game.clockRemaining
                ? `${game.periodLabel} · ${game.clockRemaining}`
                : `${game.venue} (${game.gameNumber})`}
            </span>
            {mercyTriggered && (
              <span className="text-[#0e6396] font-semibold">
                +{snapshot.ruleSet.goalAverage.maxGoalDiffPerGame} Goal Avg Cap
              </span>
            )}
          </div>
        </div>

        {/* Score by Period (Tier 2 if available) */}
        {game.periodScores && game.periodScores.length > 0 && (
          <div className={`${cardClass} overflow-hidden`}>
            <table className="w-full border-collapse tabular-nums">
              <thead>
                <tr className={`border-b ${dividerClass} text-xs text-[#777770]`}>
                  <th className="text-left font-semibold py-2.5 px-4">
                    Score by period
                  </th>
                  {game.periodScores.map((p) => (
                    <th key={p.period} className="font-semibold py-2.5 px-2 text-center">
                      {p.period}
                    </th>
                  ))}
                  <th className="font-semibold py-2.5 px-4 text-center">T</th>
                </tr>
              </thead>
              <tbody className="text-[15px]">
                <tr className={`border-b ${dividerClass}`}>
                  <td className="font-bold py-3 px-4">
                    {shortenTeamName(game.homeTeamName)}
                  </td>
                  {game.periodScores.map((p) => (
                    <td key={p.period} className="text-center py-3 px-2">
                      {p.home ?? "–"}
                    </td>
                  ))}
                  <td className="text-center font-extrabold py-3 px-4">
                    {game.homeScore ?? "–"}
                  </td>
                </tr>
                <tr>
                  <td className="font-bold py-3 px-4">
                    {shortenTeamName(game.awayTeamName)}
                  </td>
                  {game.periodScores.map((p) => (
                    <td key={p.period} className="text-center py-3 px-2">
                      {p.away ?? "–"}
                    </td>
                  ))}
                  <td className="text-center font-extrabold py-3 px-4">
                    {game.awayScore ?? "–"}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}

        {/* Penalties & Sportsmanship */}
        <div className="text-[13px] font-semibold text-[#6b6b64] -mb-1.5 pl-0.5">
          {spEnabled ? "Penalties and sportsmanship" : "Penalties"}
        </div>
        <div className={`${cardClass} overflow-hidden`}>
          {game.homePenalties && game.awayPenalties ? (
            <>
              {[
                {
                  name: shortenTeamName(game.homeTeamName),
                  pen: game.homePenalties,
                },
                {
                  name: shortenTeamName(game.awayTeamName),
                  pen: game.awayPenalties,
                },
              ].map((item, idx) => {
                const sp = evalSpText(item.pen, game.status);
                return (
                  <div
                    key={item.name}
                    className={`flex items-center justify-between gap-3 px-4 py-3.5 text-[15px] ${
                      idx === 0 ? `border-b ${dividerClass}` : ""
                    }`}
                  >
                    <span>
                      {item.name} · {item.pen.pim} min,{" "}
                      {item.pen.hasDisqualifyingPenalty
                        ? item.pen.disqualifyingNote || "major/misconduct"
                        : "no majors"}
                    </span>
                    {spEnabled && (
                      <span
                        className={`text-[13.5px] font-bold whitespace-nowrap ${
                          sp.positive ? "text-[#0e6396]" : "text-[#111]"
                        }`}
                      >
                        {sp.text}
                      </span>
                    )}
                  </div>
                );
              })}
            </>
          ) : (
            <>
              {[
                { name: shortenTeamName(game.homeTeamName), st: homeTeamStanding },
                { name: shortenTeamName(game.awayTeamName), st: awayTeamStanding },
              ].map((item, idx) => (
                <div
                  key={item.name}
                  className={`flex items-center justify-between gap-3 px-4 py-3.5 text-[14.5px] ${
                    idx === 0 ? `border-b ${dividerClass}` : ""
                  }`}
                >
                  <span>
                    {item.name} · {item.st?.pim ?? 0} total PIM
                  </span>
                  {spEnabled && (
                    <span className="text-[13.5px] font-bold text-[#0e6396] whitespace-nowrap">
                      {item.st?.sp ?? 0} SP earned
                    </span>
                  )}
                </div>
              ))}
            </>
          )}
        </div>

        {/* Per-Game Player Stats (Points & Penalties) — Debug 99 only */}
        {playerStatsDebugEnabled && (
          <GamePlayerStatsSection game={game} isMaterial={isMaterial} />
        )}

        {/* Scoring Log (scorer & assists shown only under ?debug=99) */}
        {game.scoring && game.scoring.length > 0 && (
          <>
            <div className="text-[13px] font-semibold text-[#6b6b64] -mb-1.5 pl-0.5">
              Scoring
            </div>
            <div className={`${cardClass} overflow-hidden`}>
              {game.scoring.map((ev, i) => (
                <div
                  key={`${ev.period}-${ev.time}-${i}`}
                  className={`flex items-center justify-between gap-3 px-4 py-3 text-[15px] ${
                    i < game.scoring!.length - 1
                      ? `border-b ${dividerClass}`
                      : ""
                  }`}
                >
                  <span className="text-xs text-[#707069] w-20 shrink-0 tabular-nums">
                    {ev.period} · {ev.time}
                  </span>
                  <span className="font-semibold flex-1 truncate">
                    {shortenTeamName(ev.teamName)}
                    {playerStatsDebugEnabled && ev.scorerJersey
                      ? ` ${ev.scorerJersey}`
                      : ""}
                  </span>
                  {playerStatsDebugEnabled && (
                    <span className="text-xs text-[#707069] tabular-nums shrink-0">
                      {ev.assists.length > 0
                        ? ev.assists.join(", ")
                        : "Unassisted"}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </>
        )}

        <p className="text-xs text-[#707069] leading-relaxed px-0.5">
          {snapshot.syncMeta.dataTier === "tier2-full"
            ? spEnabled
              ? `Game report from Spordle, synced ${updatedTimeLabel}. The sportsmanship point needs ${snapshot.ruleSet.sportsmanship.maxPim} minutes or less and no majors or misconducts.`
              : `Game report from Spordle, synced ${updatedTimeLabel}. Sportsmanship points are excluded from standings.`
            : spEnabled
              ? `Public schedule and cumulative SP/PIM synced from PCAHA / Spordle Play at ${updatedTimeLabel}. Individual boxscores are hidden on public PCAHA pages; sportsmanship point requires ${snapshot.ruleSet.sportsmanship.maxPim} min or less and no majors/misconducts.`
              : `Public schedule and cumulative PIM synced from PCAHA / Spordle Play at ${updatedTimeLabel}. Individual boxscores are hidden on public PCAHA pages; sportsmanship points are excluded from standings.`}
        </p>
      </div>
    );
  };

  /* ---------- Team Picker Modal ---------- */
  const renderTeamPickerModal = () => {
    if (!showTeamPicker) return null;
    const filteredTeams = snapshot.teams.filter(
      (t) =>
        t.teamName.toLowerCase().includes(teamSearch.trim().toLowerCase()) &&
        snapshot.groups.some((g) => g.teamIds.includes(t.teamId))
    );

    return (
      <div
        className="fixed inset-0 z-50 bg-black/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
        onClick={() => setShowTeamPicker(false)}
      >
        <div
          className="w-full sm:max-w-md bg-[#f8f8f4] sm:rounded-[20px] rounded-t-[24px] p-5 max-h-[85vh] flex flex-col gap-4 shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-bold">Pin your team</h2>
            <button
              type="button"
              onClick={() => setShowTeamPicker(false)}
              className="text-sm font-semibold text-[#0e6396] px-2 py-1 cursor-pointer"
            >
              Done
            </button>
          </div>

          <input
            type="text"
            value={teamSearch}
            onChange={(e) => setTeamSearch(e.target.value)}
            placeholder="Search team..."
            className="w-full bg-white border border-[#deded6] rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-[#0e6396]"
          />

          <div className="bg-white rounded-2xl overflow-y-auto max-h-72 divide-y divide-[#efefe9] border border-[#efefe9]">
            {filteredTeams.map((t) => {
              const grp = snapshot.groups.find((g) =>
                g.teamIds.includes(t.teamId)
              );
              const isPinned = t.teamId === pinnedTeamId;
              return (
                <button
                  type="button"
                  key={t.teamId}
                  onClick={() => handlePinTeam(t.teamId)}
                  className={`w-full text-left px-4 py-3 flex items-center justify-between text-sm transition cursor-pointer ${
                    isPinned ? "bg-[#fbf89b] font-bold" : "hover:bg-[#f8f8f4]"
                  }`}
                >
                  <div>
                    <div className="font-semibold text-black">{t.teamName}</div>
                    {grp && (
                      <div className="text-xs text-[#6b6b64]">{grp.name}</div>
                    )}
                  </div>
                  {isPinned && (
                    <span className="text-xs font-bold text-[#0e6396]">
                      Pinned
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  const heroTeamFinished = hasHeroTeamFinishedTournament({
    snapshot,
    pinnedTeamId,
    tournamentStatus:
      debugEnabled && replayDateKey
        ? undefined
        : activePollingPolicy.tournamentStatus,
  });

  const currentTournamentFeedback = getTournamentFeedbackRecord(
    feedbackState,
    snapshot.scheduleId
  );

  const canShowInlineFeedback =
    feedbackHydrated &&
    !showOnboarding &&
    !selectedGame &&
    !inlinePromptClosedSchedules[snapshot.scheduleId] &&
    heroTeamFinished &&
    (shouldShowInlineFeedbackPrompt({
      state: feedbackState,
      scheduleId: snapshot.scheduleId,
      storageAvailable: feedbackStorageAvailable,
      heroTeamFinished,
    }) ||
      inlinePromptActiveScheduleId === snapshot.scheduleId);

  const inlineFeedbackNode = canShowInlineFeedback ? (
    <FeedbackPromptCard
      key={snapshot.scheduleId}
      variant="inline"
      platform={activePlatform}
      scheduleId={snapshot.scheduleId}
      tournamentTitle={snapshot.title}
      onPromptViewed={handleInlineFeedbackViewed}
      onDismiss={handleInlineFeedbackDismiss}
      onSubmitted={handleInlineFeedbackSubmitted}
    />
  ) : null;

  const settingsDialogNode = (
    <SettingsDialog
      open={showSettings}
      onClose={() => setShowSettings(false)}
      authProvider={authProvider}
      stylePref={stylePref}
      activePlatform={activePlatform}
      includeSportsmanship={includeSportsmanship}
      sportsmanshipPoints={snapshot.ruleSet.sportsmanship.points}
      scheduleId={snapshot.scheduleId}
      tournamentTitle={snapshot.title}
      lastFeedbackRating={currentTournamentFeedback.lastRating}
      onSelectAuth={handleAuthSelect}
      onSelectStyle={handleStyleChange}
      onToggleSportsmanship={handleToggleSportsmanship}
      onFeedbackSubmitted={handleSettingsFeedbackSubmitted}
    />
  );

  /* ==================== FIRST-TIME SETUP VIEW ==================== */
  if (showOnboarding) {
    return (
      <FirstTimeSetup
        tournaments={tournaments}
        initialTeamsBySchedule={initialOnboardingTeams ?? {}}
        onPrefetchTournament={handlePrefetchTournament}
        onComplete={handleCompleteOnboarding}
        onSkip={handleSkipOnboarding}
      />
    );
  }

  /* ==================== DESKTOP WEB VIEW ==================== */
  if (activePlatform === "web") {
    return (
      <div className="min-h-screen bg-white text-black flex flex-col">
        {/* Pure Black Desktop Top Bar */}
        <header className="bg-black text-white min-h-[62px] px-6 lg:px-8 py-2 flex items-center justify-between gap-3 sticky top-0 z-30">
          <div className="flex items-center gap-2.5 min-w-0">
            <TournamentLogo
              logoUrl={snapshot.logoUrl}
              logoAlt={snapshot.logoAlt}
              title={snapshot.title}
              surfaceHint={snapshot.logoSurfaceHint}
              variant="web"
            />
            <span className="font-display text-lg font-bold tracking-tight whitespace-nowrap mr-1">
              Tournament standings
            </span>

            {/* Tournament Dropdown */}
            <div className="relative min-w-0">
              <select
                aria-label="Select tournament"
                value={selectedScheduleId}
                onChange={(e) => handleSelectTournament(e.target.value)}
                className="appearance-none bg-black text-white border border-[#3d3d3d] rounded-[10px] pl-3 pr-7 py-1.5 text-sm font-medium max-w-[210px] truncate cursor-pointer hover:border-[#666] focus:outline-none"
              >
                {tournaments.map((t) => (
                  <option key={t.scheduleId} value={t.scheduleId}>
                    {t.title}
                  </option>
                ))}
              </select>
              <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[#bbb]">
                <ChevronDownIcon />
              </span>
            </div>

            {/* Group Dropdown (hidden on Player Stats page which has its own group filter) */}
            {!(playerStatsDebugEnabled && desktopView === "players") && (
              <div className="relative shrink-0">
                <select
                  aria-label="Select group"
                  value={activeGroup?.id ?? ""}
                  onChange={(e) => setSelectedGroupId(e.target.value)}
                  className="appearance-none bg-black text-white border border-[#3d3d3d] rounded-[10px] pl-3 pr-7 py-1.5 text-sm font-medium cursor-pointer hover:border-[#666] focus:outline-none"
                >
                  {snapshot.groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
                <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[#bbb]">
                  <ChevronDownIcon />
                </span>
              </div>
            )}

            {/* Debug 99 Desktop View Switcher */}
            {playerStatsDebugEnabled && (
              <div
                data-testid="desktop-player-stats-nav"
                role="tablist"
                aria-label="Tournament views"
                className="inline-flex items-center bg-[#181818] border border-[#3d3d3d] rounded-[10px] p-0.5 shrink-0"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={desktopView === "standings"}
                  onClick={() => setDesktopView("standings")}
                  className={`px-2.5 py-1 rounded-[8px] text-xs font-bold whitespace-nowrap cursor-pointer transition ${
                    desktopView === "standings"
                      ? "bg-white text-black"
                      : "text-[#cfcfc8] hover:text-white"
                  }`}
                >
                  Standings
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={desktopView === "players"}
                  data-testid="desktop-player-stats-tab"
                  onClick={() => setDesktopView("players")}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] text-xs font-bold whitespace-nowrap cursor-pointer transition ${
                    desktopView === "players"
                      ? "bg-[#ffce29] text-black"
                      : "text-[#cfcfc8] hover:text-white"
                  }`}
                >
                  <span>Player stats</span>
                  <span
                    className={`text-[10px] font-extrabold px-1.5 py-0.2 rounded shrink-0 ${
                      desktopView === "players"
                        ? "bg-black text-[#ffce29]"
                        : "bg-[#ffce29] text-black"
                    }`}
                  >
                    99
                  </span>
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-3 text-[13px] text-[#cfcfc8] shrink-0">
            <button
              onClick={handleLiveSync}
              disabled={isSyncing}
              data-polling-mode={
                activePollingPolicy.hasLiveTournament ? "live" : "daily"
              }
              title={
                activePollingPolicy.hasLiveTournament
                  ? "Live tournament in progress — scraping Spordle every 5m, refreshing every 1m. Click to sync now."
                  : "No live tournament in progress — Spordle auto-scraping paused, refreshing once a day. Click to sync manually."
              }
              className="inline-flex items-center gap-2 hover:text-white transition whitespace-nowrap cursor-pointer"
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  activePollingPolicy.hasLiveTournament
                    ? "bg-[#f5e236]"
                    : "bg-[#6f6f68]"
                }`}
              />
              <span suppressHydrationWarning>
                {isSyncing
                  ? "Syncing PCAHA…"
                  : activePollingPolicy.hasLiveTournament
                    ? `Updated ${updatedTimeLabel} · Live 1m`
                    : `Updated ${updatedTimeLabel} · Daily`}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowSettings(true)}
              aria-label="Settings"
              title="Settings"
              data-testid="settings-button"
              className="inline-flex items-center justify-center min-w-[34px] min-h-[34px] border border-[#484848] rounded-[10px] p-1.5 text-white hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f5e236] transition cursor-pointer shrink-0"
            >
              <SettingsGearIcon />
            </button>
          </div>
        </header>

        {debugEnabled && (
          <DebugDateReplayBar
            days={replayDays}
            selectedDateKey={replayDateKey}
            onSelectDateKey={setReplayDateKey}
            spBacktestMode={spBacktestMode}
            onChangeSpBacktestMode={setSpBacktestMode}
            sportsmanshipEnabled={spEnabled}
            isTier1={snapshot.syncMeta.dataTier === "tier1-public"}
            onCloseDebug={() => handleToggleDebug(false)}
          />
        )}

        {/* Offline / Sync Status Banner */}
        {(isOffline || syncNotice) && (
          <div className="bg-[#fbf89b] text-black text-xs font-semibold px-8 py-2 flex items-center justify-between">
            <span>
              {isOffline
                ? `Offline arena mode — showing cached standings from ${updatedTimeLabel}`
                : syncNotice}
            </span>
            {syncNotice && (
              <button
                onClick={() => setSyncNotice(null)}
                className="underline font-bold"
              >
                Dismiss
              </button>
            )}
          </div>
        )}

        {/* Desktop Content: Player Stats Page (Debug 99) or 2-Column Standings */}
        {playerStatsDebugEnabled && desktopView === "players" ? (
          <main className="w-full max-w-[1360px] mx-auto px-8 py-8">
            <PlayerStatsView
              snapshot={snapshot}
              pinnedTeamId={pinnedTeamId}
              isMaterial={false}
              isDesktop
              asOfLabel={debugEnabled && replayDateKey ? asOfLabel : undefined}
              onExitDebug99={handleExitPlayerStatsDebug}
              onBackToStandings={() => setDesktopView("standings")}
            />
          </main>
        ) : (
        <main className="w-full max-w-[1360px] mx-auto px-8 py-8 grid grid-cols-1 lg:grid-cols-[400px_1fr] gap-7 items-start">
          {/* Left Column: Hero Rank + Scenarios + Playoff Bracket */}
          <div className="flex flex-col gap-5">
            {/* Black Hero Banner (Playoff Score / Not Started / In Progress / Current Rank) */}
            {pinnedTeamRow && myTeamBannerState && (
              <MyTeamHeroBanner
                bannerState={myTeamBannerState}
                teamRow={pinnedTeamRow}
                variant="web"
                debugEnabled={debugEnabled}
                onAuditTeam={setAuditTeamId}
                onSelectGame={setSelectedGameId}
                onChangeTeam={() => setShowTeamPicker(true)}
              />
            )}

            {/* What the last game means / Round robin summary */}
            {scenarioBlock.scenarios.length > 0 && (
              <div className="bg-[#f5f5f0] rounded-[20px] overflow-hidden">
                <div className="text-[13.5px] font-semibold text-[#6b6b64] px-5 pt-4 pb-2">
                  {scenarioBlock.title}
                </div>
                <div className="divide-y divide-[#e7e7e0]">
                  {scenarioBlock.scenarios.map((sc) => (
                    <div
                      key={sc.label}
                      className="flex items-center justify-between gap-3 px-5 py-3.5 text-[15px]"
                    >
                      <span>{sc.label}</span>
                      <span
                        className={`text-sm font-bold text-right ${
                          sc.tone === "positive"
                            ? "text-[#0e6396]"
                            : "text-[#111]"
                        }`}
                      >
                        {sc.outcome}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Playoff Bracket Card */}
            {playoffBracket.length > 0 && (
              <div className="bg-[#f5f5f0] rounded-[20px] overflow-hidden">
                <div className="px-5 pt-4 pb-2 flex items-center justify-between">
                  <span className="text-[13.5px] font-semibold text-[#6b6b64]">
                    Playoffs &amp; medal games
                  </span>
                  <span className="text-xs text-[#707069]">
                    Higher RR seed = Home
                  </span>
                </div>
                <div className="divide-y divide-[#e7e7e0]">
                  {playoffBracket.map((m) => (
                    <button
                      key={m.id}
                      onClick={() => m.gameId && setSelectedGameId(m.gameId)}
                      className="w-full text-left px-5 py-3.5 hover:bg-black/[0.02] transition cursor-pointer"
                    >
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span
                          className={`font-bold ${
                            m.round === "gold"
                              ? "text-[#0e6396]"
                              : "text-[#6b6b64]"
                          }`}
                        >
                          {m.label}
                        </span>
                        <span className="text-[#707069] uppercase font-semibold">
                          {m.status === "final_ot"
                            ? "Final/OT"
                            : m.status === "final_so"
                              ? "Final/SO"
                              : m.status}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-sm font-bold tabular-nums">
                        <span className="truncate pr-2">
                          {shortenTeamName(m.awayTeamName)}
                        </span>
                        <span className="shrink-0">
                          {m.awayScore !== null && m.homeScore !== null
                            ? `${m.awayScore} – ${m.homeScore}`
                            : "vs"}
                        </span>
                        <span className="truncate pl-2 text-right">
                          {shortenTeamName(m.homeTeamName)}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Combined Group Standings + Group Games */}
          <div className="flex flex-col gap-6 min-w-0">
            {/* Group Standings Card */}
            {activeGroupStandings && (
              <section className="bg-[#f5f5f0] rounded-[20px] overflow-hidden">
                <div className="px-6 pt-5 pb-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 min-w-0">
                    <h1 className="font-display text-[23px] font-bold tracking-tight">
                      {activeGroupStandings.groupName} standings
                    </h1>
                    {!tournamentStarted && (
                      <span
                        data-testid="standings-not-started-badge"
                        className="inline-flex items-center bg-[#e5e5de] text-[#333] text-xs font-bold px-2.5 py-0.5 rounded-full"
                      >
                        Not started
                      </span>
                    )}
                    {activeGroupStandings.clinchedMessage && (
                      <span className="text-sm font-bold text-[#0e6396]">
                        {activeGroupStandings.clinchedMessage.replace(
                          / and advance to the semi-finals\.$/,
                          ""
                        )}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={includeSportsmanship}
                    aria-label="Include sportsmanship point rule in standings"
                    data-testid="sp-rule-toggle"
                    onClick={() =>
                      handleToggleSportsmanship(!includeSportsmanship)
                    }
                    className="inline-flex items-center gap-2 text-xs font-semibold text-[#333] bg-white border border-[#deded6] rounded-full pl-3 pr-1.5 py-1 hover:border-[#b5b5ac] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0e6396] transition cursor-pointer shrink-0"
                  >
                    <span>
                      Sportsmanship (+{snapshot.ruleSet.sportsmanship.points})
                    </span>
                    <span
                      aria-hidden="true"
                      className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                        includeSportsmanship ? "bg-[#0e6396]" : "bg-[#c8c8bf]"
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform ${
                          includeSportsmanship
                            ? "translate-x-[18px]"
                            : "translate-x-[3px]"
                        }`}
                      />
                    </span>
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full border-collapse tabular-nums">
                    <thead>
                      <tr className="border-b border-[#e7e7e0] text-xs font-semibold text-[#777770]">
                        <th className="w-11 pl-4 py-2.5 text-center">#</th>
                        <th className="py-2.5 px-2 text-left">Team</th>
                        <th className="py-2.5 px-2 text-center">GP</th>
                        <th className="py-2.5 px-2 text-center">W</th>
                        <th className="py-2.5 px-2 text-center">L</th>
                        <th className="py-2.5 px-2 text-center">T</th>
                        {spEnabled && (
                          <th className="py-2.5 px-2 text-center">SP</th>
                        )}
                        <th className="py-2.5 px-2 text-center">PTS</th>
                        <th className="py-2.5 px-2 text-center">Goal avg</th>
                        <th className="py-2.5 pr-5 pl-2 text-center">PIM</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeGroupStandings.rows.map((r) => {
                        const isPinned = r.teamId === pinnedTeamId;
                        const delta = debugEnabled ? dayDeltas.get(r.teamId) : undefined;
                        const isSpEst =
                          debugEnabled &&
                          spEnabled &&
                          estimatedSpTeamIds.has(r.teamId);
                        return (
                          <tr
                            key={r.teamId}
                            onClick={() => handlePinTeam(r.teamId)}
                            title={
                              r.tieBreakReason
                                ? `Click to pin · ${r.tieBreakReason}`
                                : "Click to pin this team"
                            }
                            className={`border-b border-[#e7e7e0] cursor-pointer transition ${
                              isPinned
                                ? "bg-[#fbf89b]"
                                : "hover:bg-black/[0.025]"
                            }`}
                          >
                            <td className="pl-4 py-3.5 text-center text-[15px]">
                              <div className="inline-flex items-center gap-1">
                                <span>
                                  {activeGroupStandings.roundRobinGamesCompleted === 0
                                    ? "—"
                                    : r.rank}
                                </span>
                                {delta && delta.rankDelta !== 0 && (
                                  <span
                                    className={`text-[11px] font-bold ${
                                      delta.rankDelta > 0
                                        ? "text-[#15803d]"
                                        : "text-[#b91c1c]"
                                    }`}
                                  >
                                    {delta.rankDelta > 0
                                      ? `▲${delta.rankDelta}`
                                      : `▼${Math.abs(delta.rankDelta)}`}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-3.5 px-2 text-[15.5px]">
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-black">
                                  {shortenTeamName(r.teamName)}
                                </span>
                                {debugEnabled && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setAuditTeamId(r.teamId);
                                    }}
                                    className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-[#1d3447] text-[#ffce29] hover:opacity-90 cursor-pointer shrink-0"
                                  >
                                    Audit
                                  </button>
                                )}
                              </div>
                              {r.tieBreakReason && (
                                <div className="text-[11.5px] text-[#0e6396] font-medium">
                                  {r.tieBreakReason}
                                </div>
                              )}
                            </td>
                            <td className="py-3.5 px-2 text-center">{r.gp}</td>
                            <td className="py-3.5 px-2 text-center">{r.w}</td>
                            <td className="py-3.5 px-2 text-center">{r.l}</td>
                            <td className="py-3.5 px-2 text-center">{r.t}</td>
                            {spEnabled && (
                              <td className="py-3.5 px-2 text-center">
                                <span>{r.sp}</span>
                                {isSpEst && (
                                  <span
                                    title="Prorated from Tier 1 cumulative SP"
                                    className="ml-1 text-[10px] font-bold text-[#9a6700] bg-[#fef3c7] px-1 py-0.5 rounded"
                                  >
                                    Est. SP
                                  </span>
                                )}
                              </td>
                            )}
                            <td className="py-3.5 px-2 text-center font-extrabold text-black">
                              <span>{r.pts}</span>
                              {delta && delta.ptsDelta > 0 && (
                                <span className="ml-1 text-[11px] font-bold text-[#15803d]">
                                  +{delta.ptsDelta}
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-2 text-center">
                              {r.goalAvgFormatted}
                            </td>
                            <td className="py-3.5 pr-5 pl-2 text-center">
                              {r.pim}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="px-6 py-4 text-[13px] text-[#707069]">
                  {rulesFootnote}
                </div>
              </section>
            )}

            {/* Group Games Card */}
            <section className="bg-[#f5f5f0] rounded-[20px] overflow-hidden">
              <div className="px-6 pt-5 pb-3 flex items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-2.5">
                  <h2 className="font-display text-[23px] font-bold tracking-tight">
                    {activeGroup?.name ?? "Tournament"} games
                  </h2>
                  {!tournamentStarted && activeGroupGames.length > 0 && (
                    <span className="inline-flex items-center bg-[#e5e5de] text-[#333] text-xs font-bold px-2.5 py-0.5 rounded-full">
                      Not started
                    </span>
                  )}
                </div>
                <span className="text-xs text-[#707069]">
                  Click any game for details
                </span>
              </div>

              {activeGroupGames.length === 0 ? (
                <div className="px-6 py-8 text-sm text-[#6b6b64]">
                  No games scheduled yet for this tournament. Use the top sync
                  button to check {snapshot.sourceUrl} for new games.
                </div>
              ) : (
                <div className="divide-y divide-[#e7e7e0]">
                  {[...activeGroupGames].reverse().map((g) => {
                    const involvesPinned =
                      g.homeTeamId === pinnedTeamId ||
                      g.awayTeamId === pinnedTeamId;
                    return (
                      <button
                        key={g.id}
                        onClick={() => setSelectedGameId(g.id)}
                        className={`w-full grid grid-cols-[120px_1fr_84px_1fr_84px] items-center px-6 py-3.5 text-[15px] transition cursor-pointer ${
                          involvesPinned
                            ? "bg-[#fbf89b] hover:bg-[#f6f187]"
                            : "hover:bg-black/[0.025]"
                        }`}
                      >
                        <span className="text-[13px] text-[#707069] text-left">
                          {g.timeLabel || g.dateLabel}
                        </span>
                        <span className="text-right font-bold pr-3 truncate">
                          {shortenTeamName(g.homeTeamName)}
                        </span>
                        <span className="text-center font-extrabold text-[17px] tabular-nums">
                          {g.homeScore !== null && g.awayScore !== null
                            ? `${g.homeScore} – ${g.awayScore}`
                            : "vs"}
                        </span>
                        <span className="text-left font-bold pl-3 truncate">
                          {shortenTeamName(g.awayTeamName)}
                        </span>
                        <span className="text-right text-[13px] font-bold text-[#111]">
                          {formatGameStatusLabel(g)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="px-6 py-4 text-[13px] text-[#707069] flex items-center justify-between">
                <span suppressHydrationWarning>
                  Schedule and standings from Spordle / PCAHA ({snapshot.scheduleId}), synced {updatedTimeLabel}.
                </span>
                <a
                  href={snapshot.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#0e6396] font-semibold hover:underline"
                >
                  Source ↗
                </a>
              </div>
            </section>

            {inlineFeedbackNode}
          </div>
        </main>
        )}

        {/* Desktop Game Detail Modal */}
        {selectedGame && (
          <div
            className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
            onClick={() => setSelectedGameId(null)}
          >
            <div
              className="w-full max-w-lg bg-[#f8f8f4] rounded-[22px] p-6 max-h-[88vh] overflow-y-auto shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-display text-xl font-bold">
                  {selectedGame.gameNumber}
                </h3>
                <button
                  onClick={() => setSelectedGameId(null)}
                  className="text-sm font-bold text-[#0e6396] px-2 py-1 cursor-pointer"
                >
                  Close
                </button>
              </div>
              {renderGameDetailContent(selectedGame, false)}
            </div>
          </div>
        )}

        {renderTeamPickerModal()}
        {settingsDialogNode}
        <TeamCalculationAuditModal
          audit={auditPayload}
          onClose={() => setAuditTeamId(null)}
        />
      </div>
    );
  }

  /* ==================== MOBILE PWA VIEW (iOS HIG & MATERIAL 3) ==================== */
  const isMaterial = activePlatform === "material3";
  const canvasBg = isMaterial ? "bg-white" : "bg-[#f8f8f4]";
  const cardBg = isMaterial
    ? "bg-[#f4f4ef] rounded-[20px]"
    : "bg-white rounded-[16px] shadow-[0_1px_2px_rgba(0,0,0,0.04)]";
  const dividerCol = isMaterial ? "border-[#e7e7e0]" : "border-[#efefe9]";

  return (
    <div className="min-h-screen bg-[#ecece6] flex justify-center">
      <div
        className={`w-full max-w-[430px] min-h-screen ${canvasBg} flex flex-col relative shadow-lg`}
      >
        {/* Offline Banner */}
        {(isOffline || syncNotice) && (
          <div className="bg-[#fbf89b] text-black text-xs font-semibold px-4 py-2 flex items-center justify-between">
            <span>
              {isOffline
                ? `Offline — cached ${updatedTimeLabel}`
                : syncNotice}
            </span>
            {syncNotice && (
              <button
                onClick={() => setSyncNotice(null)}
                className="underline font-bold"
              >
                OK
              </button>
            )}
          </div>
        )}

        {/* Main Scrollable Content */}
        <main className="flex-1 px-[18px] pt-4 pb-24 flex flex-col gap-3.5">
          {/* ---- GAME DETAIL VIEW ---- */}
          {selectedGame ? (
            <>
              <div className="flex items-center justify-between min-h-[28px]">
                {isMaterial ? (
                  <button
                    onClick={() => setSelectedGameId(null)}
                    className="inline-flex items-center gap-2.5 text-[19px] font-bold text-black cursor-pointer"
                  >
                    <svg
                      width="20"
                      height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M19 12H5" />
                      <path d="M12 19l-7-7 7-7" />
                    </svg>
                    <span>{selectedGame.gameNumber}</span>
                  </button>
                ) : (
                  <>
                    <button
                      onClick={() => setSelectedGameId(null)}
                      className="inline-flex items-center gap-1 text-[14.5px] font-semibold text-[#0e6396] cursor-pointer"
                    >
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.4"
                      >
                        <path d="M15 18l-6-6 6-6" />
                      </svg>
                      Games
                    </button>
                    <span className="text-[15px] font-bold text-black">
                      {selectedGame.gameNumber}
                    </span>
                  </>
                )}
                <span className="inline-flex items-center gap-1.5 text-[13px] text-[#6f6f68]">
                  <span className="w-2 h-2 rounded-full bg-[#0e6396]" />
                  {updatedTimeLabel}
                </span>
              </div>

              {renderGameDetailContent(selectedGame, isMaterial)}
            </>
          ) : (
            <>
              {/* ---- MOBILE TOP BAR ---- */}
              <div className="flex items-center justify-between gap-2 min-h-[26px]">
                <div className="flex items-center gap-2 min-w-0">
                  <TournamentLogo
                    logoUrl={snapshot.logoUrl}
                    logoAlt={snapshot.logoAlt}
                    title={snapshot.title}
                    surfaceHint={snapshot.logoSurfaceHint}
                    variant={isMaterial ? "material3" : "ios"}
                  />
                  <div className="relative min-w-0">
                    <select
                      aria-label="Select tournament"
                      value={selectedScheduleId}
                      onChange={(e) => handleSelectTournament(e.target.value)}
                      className={`appearance-none bg-transparent pr-5 text-[14px] cursor-pointer focus:outline-none truncate max-w-[186px] ${
                        isMaterial
                          ? "text-[#6b6b64] font-medium"
                          : "text-[#0e6396] font-semibold"
                      }`}
                    >
                      {tournaments.map((t) => (
                        <option key={t.scheduleId} value={t.scheduleId}>
                          {t.title}
                        </option>
                      ))}
                    </select>
                    {!isMaterial && (
                      <span className="pointer-events-none absolute right-0 top-1/2 -translate-y-1/2 text-[#0e6396]">
                        <ChevronDownIcon />
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 text-[13px] text-[#6f6f68]">
                  <span
                    className="inline-flex items-center gap-1.5"
                    data-polling-mode={
                      activePollingPolicy.hasLiveTournament ? "live" : "daily"
                    }
                    title={
                      activePollingPolicy.hasLiveTournament
                        ? "Live tournament in progress — refreshing every 1m"
                        : "No live tournament in progress — refreshing once a day"
                    }
                    suppressHydrationWarning
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${
                        activePollingPolicy.hasLiveTournament
                          ? "bg-[#0e6396]"
                          : "bg-[#9b9b94]"
                      }`}
                    />
                    {isMaterial ? updatedTimeLabel : `Updated ${updatedTimeLabel}`}
                  </span>
                  {isMaterial && (
                    <button
                      type="button"
                      onClick={handleLiveSync}
                      disabled={isSyncing}
                      aria-label="Sync latest schedule"
                      className="inline-flex items-center justify-center min-w-[30px] min-h-[30px] text-black p-1 rounded-full hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0e6396] cursor-pointer"
                    >
                      <RefreshIcon spinning={isSyncing} />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowSettings(true)}
                    aria-label="Settings"
                    title="Settings"
                    data-testid="settings-button"
                    className="inline-flex items-center justify-center min-w-[30px] min-h-[30px] rounded-full text-[#222] hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0e6396] transition cursor-pointer"
                  >
                    <SettingsGearIcon />
                  </button>
                </div>
              </div>

              {debugEnabled && (
                <DebugDateReplayBar
                  days={replayDays}
                  selectedDateKey={replayDateKey}
                  onSelectDateKey={setReplayDateKey}
                  spBacktestMode={spBacktestMode}
                  onChangeSpBacktestMode={setSpBacktestMode}
                  sportsmanshipEnabled={spEnabled}
                  isTier1={snapshot.syncMeta.dataTier === "tier1-public"}
                  onCloseDebug={() => handleToggleDebug(false)}
                  compact
                />
              )}

              {/* ---- TAB 1: MY TEAM ---- */}
              {activeTab === "my-team" && (
                <>
                  <div className="flex items-end justify-between gap-2">
                    <div className="min-w-0">
                      <h1 className="font-display text-[30px] font-bold leading-tight tracking-tight truncate">
                        {pinnedTeamRow
                          ? shortenTeamName(pinnedTeamRow.teamName)
                          : "Select team"}
                      </h1>
                      {!isMaterial && pinnedGroup && (
                        <p className="text-[14px] text-[#6b6b64]">
                          {pinnedGroup.name} · {snapshot.dateRangeLabel}
                        </p>
                      )}
                    </div>
                    <button
                      onClick={() => setShowTeamPicker(true)}
                      className="text-xs font-bold text-[#0e6396] shrink-0 pb-1 cursor-pointer"
                    >
                      Switch team
                    </button>
                  </div>

                  {/* Pure Black Hero Banner (Playoff Score / Not Started / In Progress / Current Rank) */}
                  {pinnedTeamRow && myTeamBannerState && (
                    <MyTeamHeroBanner
                      bannerState={myTeamBannerState}
                      teamRow={pinnedTeamRow}
                      variant={isMaterial ? "material3" : "ios"}
                      debugEnabled={debugEnabled}
                      onAuditTeam={setAuditTeamId}
                      onSelectGame={setSelectedGameId}
                    />
                  )}

                  {/* Live or Featured Game Card (deduplicated when black banner already displays this playoff game) */}
                  {pinnedFeaturedGame &&
                    pinnedFeaturedGame.id !== bannerPlayoffGameId && (
                    <button
                      onClick={() => setSelectedGameId(pinnedFeaturedGame.id)}
                      className={`${cardBg} p-4 text-left w-full cursor-pointer`}
                    >
                      <div className="flex items-center justify-between mb-3">
                        {pinnedFeaturedGame.status === "live" ? (
                          <span className="inline-flex items-center gap-1.5 bg-black text-white text-xs font-bold px-2.5 py-1 rounded-[7px]">
                            <span className="w-2 h-2 rounded-full bg-[#f5e236]" />
                            Live
                          </span>
                        ) : (
                          <span className="inline-flex items-center bg-[#e8e8e2] text-[#222] text-xs font-bold px-2.5 py-1 rounded-[7px]">
                            {pinnedFeaturedGame.playoffLabel ||
                              formatGameStatusLabel(pinnedFeaturedGame)}
                          </span>
                        )}
                        <span className="text-xs text-[#6b6b64]">
                          {pinnedFeaturedGame.periodLabel &&
                          pinnedFeaturedGame.clockRemaining
                            ? `${pinnedFeaturedGame.periodLabel} · ${pinnedFeaturedGame.clockRemaining} · ${pinnedFeaturedGame.rink}`
                            : `${pinnedFeaturedGame.dateLabel} · ${pinnedFeaturedGame.rink}`}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[19px] font-extrabold tracking-tight leading-tight flex-1">
                          {shortenTeamName(pinnedFeaturedGame.homeTeamName)}
                        </span>
                        <span className="text-[30px] font-extrabold tabular-nums shrink-0 px-1">
                          {pinnedFeaturedGame.homeScore !== null &&
                          pinnedFeaturedGame.awayScore !== null
                            ? `${pinnedFeaturedGame.homeScore} – ${pinnedFeaturedGame.awayScore}`
                            : "vs"}
                        </span>
                        <span className="text-[19px] font-extrabold tracking-tight leading-tight flex-1 text-right">
                          {shortenTeamName(pinnedFeaturedGame.awayTeamName)}
                        </span>
                      </div>
                    </button>
                  )}

                  {/* What the last game means / Round robin summary */}
                  {scenarioBlock.scenarios.length > 0 && (
                    <>
                      <div className="text-[13px] font-semibold text-[#6b6b64] -mb-1.5 pl-0.5">
                        {scenarioBlock.title}
                      </div>
                      <div className={`${cardBg} overflow-hidden`}>
                        {scenarioBlock.scenarios.map((sc, idx) => (
                          <div
                            key={sc.label}
                            className={`flex items-center justify-between gap-3 px-4 py-3.5 text-[15px] ${
                              idx < scenarioBlock.scenarios.length - 1
                                ? `border-b ${dividerCol}`
                                : ""
                            }`}
                          >
                            <span>{sc.label}</span>
                            <span
                              className={`text-[13.5px] font-bold text-right ${
                                sc.tone === "positive"
                                  ? "text-[#0e6396]"
                                  : "text-[#111]"
                              }`}
                            >
                              {sc.outcome}
                            </span>
                          </div>
                        ))}
                      </div>
                    </>
                  )}

                  {/* Last result */}
                  {pinnedLastCompletedGame && (
                    <>
                      <div className="text-[13px] font-semibold text-[#6b6b64] -mb-1.5 pl-0.5">
                        Last result
                      </div>
                      <button
                        onClick={() =>
                          setSelectedGameId(pinnedLastCompletedGame.id)
                        }
                        className={`${cardBg} px-3.5 py-3 flex items-center justify-between gap-2 text-left cursor-pointer`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="bg-[#e5e5de] text-[#222] text-xs font-bold px-2.5 py-1 rounded-md shrink-0">
                            {formatGameStatusLabel(pinnedLastCompletedGame)}
                          </span>
                          <span className="text-[14.5px] font-medium truncate">
                            {shortenTeamName(
                              pinnedLastCompletedGame.homeTeamName
                            )}{" "}
                            {pinnedLastCompletedGame.homeScore},{" "}
                            {shortenTeamName(
                              pinnedLastCompletedGame.awayTeamName
                            )}{" "}
                            {pinnedLastCompletedGame.awayScore}
                          </span>
                        </div>
                        <span className="text-xs text-[#6b6b64] shrink-0">
                          {pinnedLastCompletedGame.timeLabel ||
                            pinnedLastCompletedGame.dateLabel}
                        </span>
                      </button>
                    </>
                  )}

                  {inlineFeedbackNode}
                </>
              )}

              {/* ---- TAB 2: STANDINGS ---- */}
              {activeTab === "standings" && activeGroupStandings && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <h1 className="font-display text-[30px] font-bold leading-tight tracking-tight">
                        Standings
                      </h1>
                      {!tournamentStarted && (
                        <span
                          data-testid="standings-not-started-badge"
                          className="inline-flex items-center bg-[#e5e5de] text-[#333] text-[11px] font-bold px-2 py-0.5 rounded-full shrink-0"
                        >
                          Not started
                        </span>
                      )}
                    </div>
                    {isMaterial ? (
                      <button
                        type="button"
                        role="switch"
                        aria-checked={includeSportsmanship}
                        aria-label="Include sportsmanship point rule in standings"
                        data-testid="sp-rule-toggle"
                        onClick={() =>
                          handleToggleSportsmanship(!includeSportsmanship)
                        }
                        className={`inline-flex items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-[12px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0e6396] transition cursor-pointer shrink-0 ${
                          includeSportsmanship
                            ? "bg-[#e8e8df] text-black font-bold border border-transparent"
                            : "bg-white text-[#555] border border-[#c9c9c0]"
                        }`}
                      >
                        {includeSportsmanship && (
                          <svg
                            width="12"
                            height="12"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.8"
                            aria-hidden="true"
                          >
                            <path d="M20 6L9 17l-5-5" />
                          </svg>
                        )}
                        <span>SP +{snapshot.ruleSet.sportsmanship.points}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        role="switch"
                        aria-checked={includeSportsmanship}
                        aria-label="Include sportsmanship point rule in standings"
                        data-testid="sp-rule-toggle"
                        onClick={() =>
                          handleToggleSportsmanship(!includeSportsmanship)
                        }
                        className="inline-flex items-center gap-2 text-[12.5px] font-semibold text-[#333] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0e6396] rounded-full cursor-pointer shrink-0"
                      >
                        <span>SP +{snapshot.ruleSet.sportsmanship.points}</span>
                        <span
                          aria-hidden="true"
                          className={`relative inline-flex h-[22px] w-[38px] items-center rounded-full transition-colors ${
                            includeSportsmanship ? "bg-[#0e6396]" : "bg-[#d1d1c9]"
                          }`}
                        >
                          <span
                            className={`inline-block h-[18px] w-[18px] rounded-full bg-white shadow-sm transition-transform ${
                              includeSportsmanship
                                ? "translate-x-[18px]"
                                : "translate-x-[2px]"
                            }`}
                          />
                        </span>
                      </button>
                    )}
                  </div>

                  {/* Adaptive Group Switcher: iOS Segmented Control vs Material 3 Filter Chips */}
                  {isMaterial ? (
                    <div className="grid grid-cols-4 gap-2">
                      {snapshot.groups.map((grp) => {
                        const active = grp.id === activeGroup?.id;
                        return (
                          <button
                            key={grp.id}
                            onClick={() => setSelectedGroupId(grp.id)}
                            className={`rounded-[10px] py-2 px-1.5 text-[12.5px] font-semibold flex items-center justify-center gap-1 leading-tight cursor-pointer transition ${
                              active
                                ? "bg-[#e8e8df] text-black font-bold border border-transparent"
                                : "bg-white text-[#111] border border-[#c9c9c0]"
                            }`}
                          >
                            {active && (
                              <svg
                                width="12"
                                height="12"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2.8"
                              >
                                <path d="M20 6L9 17l-5-5" />
                              </svg>
                            )}
                            <span className="truncate">
                              {grp.name.replace(/\s+Group$/i, "")}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="bg-[#ecece6] rounded-[10px] p-[3px] grid grid-cols-4 gap-0.5">
                      {snapshot.groups.map((grp) => {
                        const active = grp.id === activeGroup?.id;
                        return (
                          <button
                            key={grp.id}
                            onClick={() => setSelectedGroupId(grp.id)}
                            className={`py-1.5 px-1 text-[13px] rounded-[8px] truncate cursor-pointer transition ${
                              active
                                ? "bg-white text-black font-bold shadow-[0_1px_3px_rgba(0,0,0,0.08)]"
                                : "text-[#333] font-semibold"
                            }`}
                          >
                            {grp.name.replace(/\s+Group$/i, "")}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Main Standings Table (Zero Horizontal Scroll) */}
                  <div className={`${cardBg} overflow-hidden`}>
                    <table className="w-full border-collapse tabular-nums">
                      <thead>
                        <tr
                          className={`border-b ${dividerCol} text-[12px] font-semibold text-[#777770]`}
                        >
                          <th className="w-7 pl-2 py-2.5 text-center">#</th>
                          <th className="py-2.5 pl-1.5 text-left">Team</th>
                          <th className="py-2.5 px-1 text-center">GP</th>
                          <th className="py-2.5 px-1 text-center">W</th>
                          <th className="py-2.5 px-1 text-center">L</th>
                          <th className="py-2.5 px-1 text-center">T</th>
                          {spEnabled && (
                            <th className="py-2.5 px-1 text-center">SP</th>
                          )}
                          <th className="py-2.5 pr-3 pl-1 text-center">PTS</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeGroupStandings.rows.map((r, idx) => {
                          const isPinned = r.teamId === pinnedTeamId;
                          const delta = debugEnabled ? dayDeltas.get(r.teamId) : undefined;
                          const isSpEst =
                            debugEnabled &&
                            spEnabled &&
                            estimatedSpTeamIds.has(r.teamId);
                          return (
                            <tr
                              key={r.teamId}
                              onClick={() => handlePinTeam(r.teamId)}
                              className={`cursor-pointer ${
                                idx < activeGroupStandings.rows.length - 1
                                  ? `border-b ${dividerCol}`
                                  : ""
                              } ${isPinned ? "bg-[#fbf89b]" : ""}`}
                            >
                              <td className="pl-2 py-3 text-center text-[14.5px]">
                                <div>
                                  {activeGroupStandings.roundRobinGamesCompleted === 0
                                    ? "—"
                                    : r.rank}
                                </div>
                                {delta && delta.rankDelta !== 0 && (
                                  <div
                                    className={`text-[10px] font-bold leading-none ${
                                      delta.rankDelta > 0
                                        ? "text-[#15803d]"
                                        : "text-[#b91c1c]"
                                    }`}
                                  >
                                    {delta.rankDelta > 0
                                      ? `▲${delta.rankDelta}`
                                      : `▼${Math.abs(delta.rankDelta)}`}
                                  </div>
                                )}
                              </td>
                              <td className="py-3 pl-1.5 pr-1 text-[14px] font-bold text-black leading-tight">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span>{shortenTeamName(r.teamName)}</span>
                                  {debugEnabled && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setAuditTeamId(r.teamId);
                                      }}
                                      className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#1d3447] text-[#ffce29] cursor-pointer"
                                    >
                                      Audit
                                    </button>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-1 text-center text-[14.5px]">
                                {r.gp}
                              </td>
                              <td className="py-3 px-1 text-center text-[14.5px]">
                                {r.w}
                              </td>
                              <td className="py-3 px-1 text-center text-[14.5px]">
                                {r.l}
                              </td>
                              <td className="py-3 px-1 text-center text-[14.5px]">
                                {r.t}
                              </td>
                              {spEnabled && (
                                <td className="py-3 px-1 text-center text-[14.5px]">
                                  <span>{r.sp}</span>
                                  {isSpEst && (
                                    <span className="block text-[9px] font-bold text-[#9a6700]">
                                      Est.
                                    </span>
                                  )}
                                </td>
                              )}
                              <td className="py-3 pr-3 pl-1 text-center text-[15px] font-extrabold text-black">
                                <span>{r.pts}</span>
                                {delta && delta.ptsDelta > 0 && (
                                  <span className="block text-[10px] font-bold text-[#15803d] leading-none">
                                    +{delta.ptsDelta}
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Clinching Callout */}
                  {activeGroupStandings.clinchedMessage && (
                    <p className="text-[13.5px] font-semibold text-[#0e6396] leading-snug px-0.5">
                      {activeGroupStandings.clinchedMessage}
                    </p>
                  )}

                  {/* Dedicated Tie-Break Data Card */}
                  <div className="text-[13px] font-semibold text-[#6b6b64] -mb-1.5 pl-0.5">
                    Tie-break data
                  </div>
                  <div className={`${cardBg} overflow-hidden`}>
                    <table className="w-full border-collapse tabular-nums">
                      <thead>
                        <tr
                          className={`border-b ${dividerCol} text-[12px] font-semibold text-[#777770]`}
                        >
                          <th className="w-7 pl-2 py-2.5 text-center">#</th>
                          <th className="py-2.5 pl-1.5 text-left">Team</th>
                          <th className="w-20 py-2.5 text-center">Goal avg</th>
                          <th className="w-16 pr-3 py-2.5 text-center">PIM</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeGroupStandings.rows.map((r, idx) => {
                          const isPinned = r.teamId === pinnedTeamId;
                          return (
                            <tr
                              key={r.teamId}
                              className={`${
                                idx < activeGroupStandings.rows.length - 1
                                  ? `border-b ${dividerCol}`
                                  : ""
                              } ${isPinned ? "bg-[#fbf89b]" : ""}`}
                            >
                              <td className="pl-2 py-3 text-center text-[14.5px]">
                                {activeGroupStandings.roundRobinGamesCompleted === 0
                                  ? "—"
                                  : r.rank}
                              </td>
                              <td className="py-3 pl-1.5 pr-1 text-[14px] leading-tight">
                                <div>{shortenTeamName(r.teamName)}</div>
                                {r.tieBreakReason && (
                                  <div className="text-[11px] text-[#0e6396] font-semibold">
                                    {r.tieBreakReason}
                                  </div>
                                )}
                              </td>
                              <td className="py-3 text-center text-[14.5px]">
                                {r.goalAvgFormatted}
                              </td>
                              <td className="py-3 pr-3 text-center text-[14.5px]">
                                {r.pim}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <p className="text-[12.5px] text-[#707069] leading-relaxed px-0.5">
                    {rulesFootnote}
                  </p>

                  {inlineFeedbackNode}
                </>
              )}

              {/* ---- TAB 3: GAMES ---- */}
              {activeTab === "games" && (
                <>
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h1 className="font-display text-[30px] font-bold leading-tight tracking-tight">
                        Games
                      </h1>
                      {!tournamentStarted && snapshot.games.length > 0 && (
                        <span className="inline-flex items-center bg-[#e5e5de] text-[#333] text-[11px] font-bold px-2 py-0.5 rounded-full">
                          Not started
                        </span>
                      )}
                    </div>
                    <button
                      onClick={handleLiveSync}
                      disabled={isSyncing}
                      className="text-xs font-bold text-[#0e6396] cursor-pointer"
                    >
                      {isSyncing ? "Syncing…" : "Sync PCAHA ↻"}
                    </button>
                  </div>

                  {/* Playoff Games Section */}
                  {playoffGames.length > 0 && (
                    <>
                      <div className="text-[13px] font-semibold text-[#6b6b64] -mb-1.5 pl-0.5">
                        Playoffs &amp; medal games
                      </div>
                      <div className={`${cardBg} overflow-hidden`}>
                        {playoffGames.map((g, idx) => {
                          const involvesPinned =
                            g.homeTeamId === pinnedTeamId ||
                            g.awayTeamId === pinnedTeamId;
                          return (
                            <button
                              key={g.id}
                              onClick={() => setSelectedGameId(g.id)}
                              className={`w-full text-left px-4 py-3.5 cursor-pointer ${
                                idx < playoffGames.length - 1
                                  ? `border-b ${dividerCol}`
                                  : ""
                              } ${involvesPinned ? "bg-[#fbf89b]" : ""}`}
                            >
                              <div className="flex items-center justify-between text-xs mb-1">
                                <span className="font-bold text-[#0e6396]">
                                  {g.playoffLabel}
                                </span>
                                <span className="text-[#707069] font-semibold">
                                  {formatGameStatusLabel(g)}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-2 text-[14.5px] font-bold tabular-nums">
                                <span className="flex-1 truncate">
                                  {shortenTeamName(g.awayTeamName)}
                                </span>
                                <span className="px-2 shrink-0 text-[16px] font-extrabold">
                                  {g.awayScore !== null && g.homeScore !== null
                                    ? `${g.awayScore} – ${g.homeScore}`
                                    : "vs"}
                                </span>
                                <span className="flex-1 text-right truncate">
                                  {shortenTeamName(g.homeTeamName)}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}

                  {/* Group Games Section */}
                  <div className="text-[13px] font-semibold text-[#6b6b64] -mb-1.5 pl-0.5">
                    {activeGroup?.name ?? "Round robin"} games
                  </div>
                  <div className={`${cardBg} overflow-hidden`}>
                    {activeGroupGames.length === 0 ? (
                      <div className="p-4 text-sm text-[#6b6b64]">
                        No games scheduled yet.
                      </div>
                    ) : (
                      [...activeGroupGames].reverse().map((g, idx) => {
                        const involvesPinned =
                          g.homeTeamId === pinnedTeamId ||
                          g.awayTeamId === pinnedTeamId;
                        return (
                          <button
                            key={g.id}
                            onClick={() => setSelectedGameId(g.id)}
                            className={`w-full text-left px-4 py-3.5 cursor-pointer ${
                              idx < activeGroupGames.length - 1
                                ? `border-b ${dividerCol}`
                                : ""
                            } ${involvesPinned ? "bg-[#fbf89b]" : ""}`}
                          >
                            <div className="flex items-center justify-between text-xs text-[#707069] mb-1">
                              <span>
                                {g.dateLabel} · {g.rink}
                              </span>
                              <span
                                className={`font-bold ${
                                  g.status === "live"
                                    ? "text-black"
                                    : "text-[#555]"
                                }`}
                              >
                                {formatGameStatusLabel(g)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2 text-[14.5px] font-bold tabular-nums">
                              <span className="flex-1 truncate">
                                {shortenTeamName(g.homeTeamName)}
                              </span>
                              <span className="px-2 shrink-0 text-[16px] font-extrabold">
                                {g.homeScore !== null && g.awayScore !== null
                                  ? `${g.homeScore} – ${g.awayScore}`
                                  : "vs"}
                              </span>
                              <span className="flex-1 text-right truncate">
                                {shortenTeamName(g.awayTeamName)}
                              </span>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </>
              )}

              {/* ---- TAB 4: PLAYERS (DEBUG 99 ONLY) ---- */}
              {playerStatsDebugEnabled && activeTab === "players" && (
                <PlayerStatsView
                  snapshot={snapshot}
                  pinnedTeamId={pinnedTeamId}
                  isMaterial={isMaterial}
                  isDesktop={false}
                  asOfLabel={debugEnabled && replayDateKey ? asOfLabel : undefined}
                  onExitDebug99={handleExitPlayerStatsDebug}
                />
              )}
            </>
          )}
        </main>

        {/* ---- ADAPTIVE BOTTOM NAVIGATION BAR (3 tabs normal, 4 tabs under Debug 99) ---- */}
        <nav
          aria-label="Primary navigation"
          className={`fixed bottom-0 w-full max-w-[430px] grid ${
            playerStatsDebugEnabled ? "grid-cols-4" : "grid-cols-3"
          } items-center z-20 ${
            isMaterial
              ? "bg-[#f4f4ef] h-[74px] px-2 pb-1.5 pt-1"
              : "bg-white border-t border-[#e2e2dc] h-[68px] px-2 pb-1.5 pt-1"
          }`}
        >
          {(
            [
              { id: "my-team", label: "My team", Icon: ShieldIcon },
              { id: "standings", label: "Standings", Icon: StandingsIcon },
              { id: "games", label: "Games", Icon: GamesIcon },
              ...(playerStatsDebugEnabled
                ? ([{ id: "players", label: "Players", Icon: PlayersIcon }] as const)
                : []),
            ] as const
          ).map(({ id, label, Icon }) => {
            const active =
              (selectedGame && id === "games") ||
              (!selectedGame && activeTab === id);
            return (
              <button
                key={id}
                data-testid={id === "players" ? "mobile-players-tab" : undefined}
                onClick={() => {
                  setSelectedGameId(null);
                  setActiveTab(id);
                  if (typeof window !== "undefined") {
                    window.scrollTo({ top: 0 });
                  }
                }}
                className={`flex flex-col items-center justify-center gap-1 cursor-pointer ${
                  active
                    ? "text-black font-bold"
                    : "text-[#6b6b64] font-medium"
                }`}
              >
                {isMaterial ? (
                  <span
                    className={`w-[58px] h-[30px] rounded-full flex items-center justify-center transition ${
                      active ? "bg-[#e1e1d8]" : ""
                    }`}
                  >
                    <Icon active={active} />
                  </span>
                ) : (
                  <Icon active={active} />
                )}
                <span className="text-[11.5px] leading-none">{label}</span>
              </button>
            );
          })}
        </nav>

        {renderTeamPickerModal()}
        {settingsDialogNode}
        <TeamCalculationAuditModal
          audit={auditPayload}
          onClose={() => setAuditTeamId(null)}
        />
      </div>
    </div>
  );
}
