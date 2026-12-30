"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  createClientSubmissionId,
  enqueuePendingFeedback,
} from "@/lib/feedback/feedback-client";
import {
  FEEDBACK_TOPICS,
  MAX_FEEDBACK_COMMENT_LENGTH,
  type FeedbackSurface,
  type FeedbackTopic,
} from "@/lib/feedback/feedback-types";
import type { PlatformStyle } from "@/lib/types";

interface FeedbackPromptCardProps {
  variant: FeedbackSurface;
  platform: PlatformStyle;
  scheduleId: string;
  tournamentTitle: string;
  alreadySubmittedRating?: 1 | 2 | 3 | 4 | 5 | null;
  onPromptViewed?: () => void;
  onDismiss?: () => void;
  onSubmitted?: (rating: 1 | 2 | 3 | 4 | 5) => void;
}

type CardStage = "already-rated" | "idle" | "followup" | "done";

interface ServerRecordHandle {
  id: string;
  editToken: string | null;
}

const RATING_LABELS: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: "1 of 5 · Needs work",
  2: "2 of 5 · Fair",
  3: "3 of 5 · Good",
  4: "4 of 5 · Great",
  5: "5 of 5 · Awesome",
};

function clampRating(value: number): 1 | 2 | 3 | 4 | 5 | null {
  const rounded = Math.round(value);
  if (rounded >= 1 && rounded <= 5) {
    return rounded as 1 | 2 | 3 | 4 | 5;
  }
  return null;
}

export function FeedbackPromptCard({
  variant,
  platform,
  scheduleId,
  tournamentTitle,
  alreadySubmittedRating = null,
  onPromptViewed,
  onDismiss,
  onSubmitted,
}: FeedbackPromptCardProps) {
  const isInline = variant === "inline";
  const isMaterial = platform === "material3";

  const [stage, setStage] = useState<CardStage>(
    !isInline && alreadySubmittedRating ? "already-rated" : "idle"
  );
  const [isComposingNewNote, setIsComposingNewNote] = useState(false);
  const [rating, setRating] = useState<1 | 2 | 3 | 4 | 5 | null>(null);
  const [hoverPreview, setHoverPreview] = useState<1 | 2 | 3 | 4 | 5 | null>(
    null
  );
  const [selectedTopics, setSelectedTopics] = useState<FeedbackTopic[]>([]);
  const [comment, setComment] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [savedOffline, setSavedOffline] = useState(false);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);

  const cardRef = useRef<HTMLElement | null>(null);
  const rangeRef = useRef<HTMLInputElement | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);
  const viewedFiredRef = useRef(false);
  const submissionIdRef = useRef<string>(createClientSubmissionId());
  const serverRecordRef = useRef<ServerRecordHandle | null>(null);
  const initialPostPromiseRef = useRef<Promise<ServerRecordHandle | null> | null>(
    null
  );

  const ratingInputId = useId();
  const commentInputId = useId();
  const headingId = useId();

  // Keep Settings card in sync if user already submitted elsewhere before opening Settings,
  // without overriding an explicit "Send another note" click.
  useEffect(() => {
    if (
      !isInline &&
      !isComposingNewNote &&
      alreadySubmittedRating &&
      stage === "idle" &&
      rating === null
    ) {
      setStage("already-rated");
    }
  }, [alreadySubmittedRating, isComposingNewNote, isInline, rating, stage]);

  // Seen-once IntersectionObserver for the inline prompt (fires after ~1s visible in viewport)
  useEffect(() => {
    if (!isInline || !onPromptViewed || viewedFiredRef.current) return;
    const node = cardRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;

    let timerId: number | null = null;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
          if (timerId === null && !viewedFiredRef.current) {
            timerId = window.setTimeout(() => {
              viewedFiredRef.current = true;
              onPromptViewed();
              observer.disconnect();
            }, 1000);
          }
        } else if (timerId !== null) {
          window.clearTimeout(timerId);
          timerId = null;
        }
      },
      { threshold: [0.5] }
    );

    observer.observe(node);
    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
      observer.disconnect();
    };
  }, [isInline, onPromptViewed]);

  // Auto-collapse inline confirmation after 2.5s
  useEffect(() => {
    if (!isInline || stage !== "done") return;
    const timer = window.setTimeout(() => {
      setCollapsed(true);
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [isInline, stage]);

  const queueOfflinePayload = useCallback(
    (
      nextRating: 1 | 2 | 3 | 4 | 5,
      nextTopics: FeedbackTopic[],
      nextComment: string
    ) => {
      const trimmed = nextComment.trim();
      enqueuePendingFeedback({
        clientSubmissionId: submissionIdRef.current,
        rating: nextRating,
        topics: nextTopics,
        comment: trimmed.length > 0 ? trimmed : null,
        scheduleId,
        tournamentTitle,
        platform,
        surface: variant,
        createdAt: new Date().toISOString(),
      });
      setSavedOffline(true);
    },
    [platform, scheduleId, tournamentTitle, variant]
  );

  const sendInitialRating = useCallback(
    async (chosenRating: 1 | 2 | 3 | 4 | 5): Promise<ServerRecordHandle | null> => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        queueOfflinePayload(chosenRating, [], "");
        return null;
      }

      try {
        const res = await fetch("/api/feedback", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            rating: chosenRating,
            topics: [],
            comment: null,
            scheduleId,
            tournamentTitle,
            platform,
            surface: variant,
            clientSubmissionId: submissionIdRef.current,
            website: honeypot,
          }),
        });

        if (!res.ok) {
          if (res.status >= 500 || res.status === 429) {
            queueOfflinePayload(chosenRating, [], "");
          }
          return null;
        }

        const data = (await res.json()) as {
          id?: string;
          editToken?: string | null;
        };
        if (data.id) {
          const handle: ServerRecordHandle = {
            id: data.id,
            editToken: data.editToken ?? null,
          };
          serverRecordRef.current = handle;
          setSavedOffline(false);
          return handle;
        }
        return null;
      } catch {
        queueOfflinePayload(chosenRating, [], "");
        return null;
      }
    },
    [honeypot, platform, queueOfflinePayload, scheduleId, tournamentTitle, variant]
  );

  const patchExistingOrQueue = useCallback(
    async (
      nextRating: 1 | 2 | 3 | 4 | 5,
      nextTopics: FeedbackTopic[],
      nextComment: string
    ): Promise<boolean> => {
      // Wait for initial POST to settle so we never race or duplicate
      let handle = serverRecordRef.current;
      if (!handle && initialPostPromiseRef.current) {
        handle = await initialPostPromiseRef.current;
      }

      const trimmed = nextComment.trim();

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        queueOfflinePayload(nextRating, nextTopics, trimmed);
        return true;
      }

      if (handle?.id && handle.editToken) {
        try {
          const res = await fetch("/api/feedback", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              id: handle.id,
              editToken: handle.editToken,
              rating: nextRating,
              topics: nextTopics,
              comment: trimmed.length > 0 ? trimmed : null,
            }),
          });
          if (res.ok) {
            setSavedOffline(false);
            return true;
          }
          if (res.status >= 500 || res.status === 429) {
            queueOfflinePayload(nextRating, nextTopics, trimmed);
            return true;
          }
          return false;
        } catch {
          queueOfflinePayload(nextRating, nextTopics, trimmed);
          return true;
        }
      }

      // Initial POST had failed offline or returned no handle; retry idempotently via POST
      try {
        const res = await fetch("/api/feedback", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            rating: nextRating,
            topics: nextTopics,
            comment: trimmed.length > 0 ? trimmed : null,
            scheduleId,
            tournamentTitle,
            platform,
            surface: variant,
            clientSubmissionId: submissionIdRef.current,
            website: honeypot,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            id?: string;
            editToken?: string | null;
          };
          if (data.id) {
            serverRecordRef.current = {
              id: data.id,
              editToken: data.editToken ?? null,
            };
          }
          setSavedOffline(false);
          return true;
        }
        queueOfflinePayload(nextRating, nextTopics, trimmed);
        return true;
      } catch {
        queueOfflinePayload(nextRating, nextTopics, trimmed);
        return true;
      }
    },
    [honeypot, platform, queueOfflinePayload, scheduleId, tournamentTitle, variant]
  );

  const commitRatingSelection = useCallback(
    (rawVal: number) => {
      const nextRating = clampRating(rawVal);
      if (!nextRating) return;

      const isFirstSelection = rating === null;
      setRating(nextRating);
      setHoverPreview(null);
      setErrorNotice(null);
      setStage("followup");
      onSubmitted?.(nextRating);

      if (isFirstSelection && !initialPostPromiseRef.current) {
        initialPostPromiseRef.current = sendInitialRating(nextRating);
      } else {
        void patchExistingOrQueue(nextRating, selectedTopics, comment);
      }
    },
    [
      comment,
      onSubmitted,
      patchExistingOrQueue,
      rating,
      selectedTopics,
      sendInitialRating,
    ]
  );

  const clearPointerPreview = useCallback(() => {
    if (rangeRef.current) {
      rangeRef.current.style.removeProperty("--pointer-x");
    }
    setHoverPreview(null);
  }, []);

  const handleRangePointerMove = (e: React.PointerEvent<HTMLInputElement>) => {
    if (e.pointerType === "touch" || isSaving) return;
    const el = e.currentTarget;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const isRtl =
      typeof window !== "undefined" &&
      window.getComputedStyle(el).direction === "rtl";
    const x = isRtl ? rect.right - e.clientX : e.clientX - rect.left;
    const ratio = Math.min(1, Math.max(0, x / rect.width));
    el.style.setProperty("--pointer-x", String(ratio));
    const preview = clampRating(Math.round(0.5 + ratio * 5));
    setHoverPreview(preview);
  };

  const handleRangeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    clearPointerPreview();
    commitRatingSelection(Number(e.currentTarget.value));
  };

  // Handles tapping Star 1 when the native range input's unrated DOM value starts at 1
  const handleRangeClick = (e: React.MouseEvent<HTMLInputElement>) => {
    if (rating !== null) return;
    const val = Number(e.currentTarget.value);
    if (val >= 1 && val <= 5) {
      clearPointerPreview();
      commitRatingSelection(val);
    }
  };

  const handleRangeKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (rating === null && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      commitRatingSelection(Number(e.currentTarget.value) || 1);
    }
  };

  const toggleTopic = (topicId: FeedbackTopic) => {
    setSelectedTopics((prev) =>
      prev.includes(topicId)
        ? prev.filter((id) => id !== topicId)
        : [...prev, topicId]
    );
  };

  const handleFormSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!rating || isSaving) return;

    const hasDetails = selectedTopics.length > 0 || comment.trim().length > 0;
    if (!hasDetails) {
      // Initial 1-tap rating is already persisted or queued
      if (initialPostPromiseRef.current) {
        setIsSaving(true);
        await initialPostPromiseRef.current;
        setIsSaving(false);
      }
      setStage("done");
      return;
    }

    setIsSaving(true);
    setErrorNotice(null);
    const ok = await patchExistingOrQueue(rating, selectedTopics, comment);
    setIsSaving(false);

    if (!ok) {
      setErrorNotice("Couldn't save your note right now — your rating is saved.");
      return;
    }
    setStage("done");
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      formRef.current?.requestSubmit();
    }
  };

  const handleStartFreshNote = () => {
    submissionIdRef.current = createClientSubmissionId();
    serverRecordRef.current = null;
    initialPostPromiseRef.current = null;
    clearPointerPreview();
    setIsComposingNewNote(true);
    setRating(null);
    setSelectedTopics([]);
    setComment("");
    setSavedOffline(false);
    setErrorNotice(null);
    setStage("idle");
  };

  if (isInline && collapsed) {
    return null;
  }

  const cardSurfaceClass = isInline
    ? isMaterial
      ? "bg-[#f4f4ef] rounded-[20px] p-4 border border-[#e7e7e0]"
      : "bg-white rounded-[16px] p-4 border border-[#efefe9] shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
    : "bg-white rounded-2xl p-4 border border-[#efefe9]";

  const displayRating = hoverPreview ?? rating;
  const hasAdditionalInput =
    selectedTopics.length > 0 || comment.trim().length > 0;

  return (
    <section
      ref={cardRef}
      aria-labelledby={headingId}
      data-testid={
        isInline ? "inline-feedback-prompt" : "settings-feedback-card"
      }
      className={`${cardSurfaceClass} flex flex-col gap-3`}
    >
      {/* Already-rated calm summary (Settings variant only) */}
      {stage === "already-rated" && (
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 id={headingId} className="text-sm font-bold text-black">
              Rate &amp; feedback
            </h2>
            <p className="text-xs text-[#6b6b64] mt-0.5">
              Thanks — you rated {alreadySubmittedRating}/5 for{" "}
              {tournamentTitle}.
            </p>
          </div>
          <button
            type="button"
            onClick={handleStartFreshNote}
            data-testid="settings-feedback-send-another"
            className="text-xs font-semibold text-[#0e6396] hover:underline px-2 py-1.5 rounded-lg shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0e6396]"
          >
            Send another note
          </button>
        </div>
      )}

      {/* Idle & Follow-up states */}
      {(stage === "idle" || stage === "followup") && (
        <>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2
                id={headingId}
                className={
                  isInline
                    ? "text-sm font-bold text-black leading-snug"
                    : "text-sm font-bold text-black"
                }
              >
                {isInline
                  ? "How did this app work for your tournament?"
                  : "Rate & feedback"}
              </h2>
              <p className="text-xs text-[#6b6b64] mt-0.5">
                {stage === "idle"
                  ? isInline
                    ? "Tap a star — quick, anonymous, no sign-in."
                    : `Tap a star for ${tournamentTitle} — quick, anonymous, no sign-in.`
                  : rating !== null && rating <= 3
                    ? "Thanks — what could work better? (optional)"
                    : "Glad it helped! Anything we can improve? (optional)"}
              </p>
            </div>
            {isInline && onDismiss && (
              <button
                type="button"
                onClick={onDismiss}
                aria-label="Dismiss feedback prompt"
                data-testid="inline-feedback-dismiss"
                className="inline-flex items-center justify-center min-w-[36px] min-h-[36px] -mt-1 -mr-1 rounded-full text-[#6b6b64] hover:text-black hover:bg-black/5 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0e6396] shrink-0"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d="M18 6L6 18M6 6l12 12" />
                </svg>
              </button>
            )}
            {!isInline &&
              stage === "idle" &&
              isComposingNewNote &&
              alreadySubmittedRating && (
                <button
                  type="button"
                  onClick={() => {
                    setIsComposingNewNote(false);
                    setStage("already-rated");
                  }}
                  className="text-xs font-semibold text-[#6b6b64] hover:text-black px-2 py-1 rounded-lg shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0e6396]"
                >
                  Cancel
                </button>
              )}
          </div>

          {/* Native range star rating input (Modern Web Guidance) */}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex flex-col gap-1">
              <label htmlFor={ratingInputId} className="sr-only">
                Rate your experience from 1 to 5 stars
              </label>
              <input
                ref={rangeRef}
                id={ratingInputId}
                type="range"
                min={1}
                max={5}
                step={1}
                value={rating ?? 1}
                disabled={isSaving}
                aria-valuetext={
                  rating ? `${rating} out of 5 stars` : "Not rated"
                }
                data-testid={
                  isInline ? "inline-feedback-stars" : "settings-feedback-stars"
                }
                style={
                  {
                    "--control-value": rating ?? 0,
                  } as React.CSSProperties
                }
                onPointerMove={handleRangePointerMove}
                onPointerLeave={clearPointerPreview}
                onPointerCancel={clearPointerPreview}
                onBlur={clearPointerPreview}
                onChange={handleRangeChange}
                onClick={handleRangeClick}
                onKeyDown={handleRangeKeyDown}
                className="hts-star-rating"
              />
            </div>
            <output
              htmlFor={ratingInputId}
              aria-hidden="true"
              className="text-xs font-semibold text-[#555] tabular-nums min-h-[1rem]"
            >
              {displayRating ? RATING_LABELS[displayRating] : ""}
            </output>
          </div>

          {/* Progressive inline follow-up disclosed after picking a star */}
          {stage === "followup" && (
            <form
              ref={formRef}
              onSubmit={handleFormSubmit}
              className="flex flex-col gap-3 pt-2 border-t border-[#efefe9]"
            >
              {/* Hidden honeypot field */}
              <input
                type="text"
                name="website"
                value={honeypot}
                onChange={(e) => setHoneypot(e.target.value)}
                tabIndex={-1}
                autoComplete="off"
                aria-hidden="true"
                className="sr-only"
              />

              {/* 1-tap optional improvement topic chips */}
              <div
                className="flex flex-wrap gap-1.5"
                role="group"
                aria-label="Optional improvement areas"
              >
                {FEEDBACK_TOPICS.map((topic) => {
                  const pressed = selectedTopics.includes(topic.id);
                  return (
                    <button
                      key={topic.id}
                      type="button"
                      aria-pressed={pressed}
                      data-testid={`feedback-topic-${topic.id}`}
                      onClick={() => toggleTopic(topic.id)}
                      className={`px-3 py-1.5 min-h-[34px] rounded-full text-xs font-semibold border transition cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0e6396] ${
                        pressed
                          ? "bg-[#fbf89b] text-black border-[#c77d00]"
                          : "bg-[#f8f8f4] text-[#333] border-[#e2e2da] hover:bg-[#efefea]"
                      }`}
                    >
                      {topic.label}
                    </button>
                  );
                })}
              </div>

              {/* Optional auto-growing comment textarea */}
              <div className="flex flex-col gap-1">
                <label htmlFor={commentInputId} className="sr-only">
                  Optional comments or improvement ideas
                </label>
                <textarea
                  id={commentInputId}
                  rows={2}
                  maxLength={MAX_FEEDBACK_COMMENT_LENGTH}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  onKeyDown={handleTextareaKeyDown}
                  placeholder="Share a quick thought or feature idea… (optional)"
                  data-testid={
                    isInline
                      ? "inline-feedback-comment"
                      : "settings-feedback-comment"
                  }
                  className="hts-feedback-textarea bg-[#f8f8f4] border border-[#dcdcd3] rounded-xl px-3 py-2 text-base sm:text-sm text-black placeholder:text-[#777770] outline-none focus:border-[#0e6396] focus:bg-white transition"
                />
                {comment.length >= 350 && (
                  <span className="text-[11px] text-[#6b6b64] text-right tabular-nums">
                    {comment.length}/{MAX_FEEDBACK_COMMENT_LENGTH}
                  </span>
                )}
              </div>

              {errorNotice && (
                <p role="alert" className="text-xs font-semibold text-[#b91c1c]">
                  {errorNotice}
                </p>
              )}

              <div className="flex items-center justify-end gap-2">
                {!hasAdditionalInput && (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => setStage("done")}
                    className="px-3 py-2 min-h-[40px] rounded-xl text-xs font-semibold text-[#6b6b64] hover:text-black hover:bg-black/5 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0e6396]"
                  >
                    Skip
                  </button>
                )}
                <button
                  type="submit"
                  disabled={isSaving}
                  data-testid={
                    isInline
                      ? "inline-feedback-submit"
                      : "settings-feedback-submit"
                  }
                  className="px-4 py-2 min-h-[40px] rounded-xl text-xs font-bold bg-black text-white hover:bg-[#222] disabled:opacity-60 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0e6396]"
                >
                  {isSaving
                    ? "Saving…"
                    : hasAdditionalInput
                      ? "Send feedback"
                      : "Done"}
                </button>
              </div>
            </form>
          )}
        </>
      )}

      {/* Calm Confirmation State */}
      {stage === "done" && (
        <div
          role="status"
          data-testid={
            isInline ? "inline-feedback-confirmation" : "settings-feedback-confirmation"
          }
          className="flex items-center justify-between gap-2 py-0.5"
        >
          <p className="text-xs font-semibold text-[#0e6396]">
            {savedOffline
              ? "Saved — will send automatically when back online."
              : "Thanks for your feedback!"}
          </p>
          {!isInline && (
            <button
              type="button"
              onClick={handleStartFreshNote}
              className="text-xs font-semibold text-[#6b6b64] hover:text-black cursor-pointer"
            >
              Add note
            </button>
          )}
        </div>
      )}
    </section>
  );
}
