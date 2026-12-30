"use client";

import React, { useEffect, useId, useRef } from "react";
import { FeedbackPromptCard } from "@/components/FeedbackPromptCard";
import type { PlatformPreference, PlatformStyle } from "@/lib/types";

export type SettingsAuthProvider = "guest" | "apple" | "google";

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
  authProvider: SettingsAuthProvider;
  stylePref: PlatformPreference;
  activePlatform: PlatformStyle;
  includeSportsmanship: boolean;
  sportsmanshipPoints: number;
  scheduleId: string;
  tournamentTitle: string;
  lastFeedbackRating: 1 | 2 | 3 | 4 | 5 | null;
  onSelectAuth: (provider: SettingsAuthProvider) => void;
  onSelectStyle: (style: PlatformPreference) => void;
  onToggleSportsmanship: (next: boolean) => void;
  onFeedbackSubmitted: (rating: 1 | 2 | 3 | 4 | 5) => void;
}

export function SettingsDialog({
  open,
  onClose,
  authProvider,
  stylePref,
  activePlatform,
  includeSportsmanship,
  sportsmanshipPoints,
  scheduleId,
  tournamentTitle,
  lastFeedbackRating,
  onSelectAuth,
  onSelectStyle,
  onToggleSportsmanship,
  onFeedbackSubmitted,
}: SettingsDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const spDescId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Progressive fallback for browsers without native <dialog closedby="any"> light-dismiss (e.g. Safari)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || typeof HTMLDialogElement === "undefined") return;
    if ("closedBy" in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };

    let pressedOutside = false;
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e) && dialog.open) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener("pointerdown", onPointerDown);
    dialog.addEventListener("pointerup", onPointerUp);
    return () => {
      dialog.removeEventListener("pointerdown", onPointerDown);
      dialog.removeEventListener("pointerup", onPointerUp);
    };
  }, []);

  const handleClose = () => {
    const dialog = dialogRef.current;
    if (dialog) {
      dialog.returnValue = "";
    }
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as Record<string, string>)}
      aria-labelledby={titleId}
      data-testid="settings-dialog"
      onClose={handleClose}
      className="fixed inset-x-0 bottom-0 sm:inset-0 sm:m-auto mb-0 w-full sm:max-w-md max-w-none bg-[#f8f8f4] text-black sm:rounded-[20px] rounded-t-[24px] p-5 max-h-[85vh] overflow-y-auto shadow-2xl border-0"
    >
      <div className="flex flex-col gap-5">
        <div className="flex items-center justify-between gap-2">
          <h1 id={titleId} className="font-display text-xl font-bold">
            Settings
          </h1>
          <form method="dialog">
            <button
              type="submit"
              autoFocus
              className="text-sm font-semibold text-[#0e6396] px-2.5 py-1 rounded-lg hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0e6396] cursor-pointer"
            >
              Done
            </button>
          </form>
        </div>

        {/* Device settings */}
        <section className="bg-white rounded-2xl p-4 border border-[#efefe9] flex flex-col gap-3">
          <div>
            <h2 className="text-sm font-bold text-black">Device settings</h2>
            <p className="text-xs text-[#6b6b64] mt-0.5">
              Choose your device sign-in and adaptive design language.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => onSelectAuth("apple")}
              className={`rounded-xl px-3 py-2 text-xs font-bold border transition cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0e6396] ${
                authProvider === "apple"
                  ? "bg-black text-white border-black"
                  : "bg-white text-black border-[#d8d8d0] hover:bg-[#f8f8f4]"
              }`}
            >
              Apple (iOS)
            </button>
            <button
              type="button"
              onClick={() => onSelectAuth("google")}
              className={`rounded-xl px-3 py-2 text-xs font-bold border transition cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0e6396] ${
                authProvider === "google"
                  ? "bg-[#0e6396] text-white border-[#0e6396]"
                  : "bg-white text-black border-[#d8d8d0] hover:bg-[#f8f8f4]"
              }`}
            >
              Google (M3)
            </button>
            <button
              type="button"
              onClick={() => {
                onSelectAuth("guest");
                onSelectStyle("auto");
              }}
              className={`rounded-xl px-3 py-2 text-xs font-bold border transition cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0e6396] ${
                authProvider === "guest"
                  ? "bg-[#e8e8df] text-black border-[#c9c9c0]"
                  : "bg-white text-black border-[#d8d8d0] hover:bg-[#f8f8f4]"
              }`}
            >
              Guest (Auto)
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#efefe9] text-xs text-[#6b6b64]">
            <span className="font-semibold">Preview style</span>
            <div className="flex gap-1.5 flex-wrap justify-end">
              {(["auto", "ios", "material3", "web"] as PlatformPreference[]).map(
                (s) => (
                  <button
                    key={s}
                    type="button"
                    data-testid={`settings-style-${s}`}
                    onClick={() => onSelectStyle(s)}
                    className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0e6396] ${
                      stylePref === s
                        ? "bg-black text-white"
                        : "bg-white border border-[#d8d8d0] text-[#333] hover:bg-[#f8f8f4]"
                    }`}
                  >
                    {s}
                  </button>
                )
              )}
            </div>
          </div>
        </section>

        {/* Sportsmanship point rule */}
        <section className="bg-white rounded-2xl p-4 border border-[#efefe9]">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-black">
                Sportsmanship point (+{sportsmanshipPoints})
              </h2>
              <p id={spDescId} className="text-xs text-[#6b6b64] mt-0.5">
                Include or exclude sportsmanship points in standings for{" "}
                {tournamentTitle}.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={includeSportsmanship}
              aria-label={`Sportsmanship point (+${sportsmanshipPoints})`}
              aria-describedby={spDescId}
              data-testid="settings-sp-rule-toggle"
              onClick={() => onToggleSportsmanship(!includeSportsmanship)}
              className="inline-flex items-center gap-2 shrink-0 cursor-pointer rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0e6396]"
            >
              <span className="text-xs font-bold text-[#333] w-7 text-right">
                {includeSportsmanship ? "On" : "Off"}
              </span>
              <span
                aria-hidden="true"
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                  includeSportsmanship ? "bg-[#0e6396]" : "bg-[#c8c8bf]"
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
                    includeSportsmanship
                      ? "translate-x-[24px]"
                      : "translate-x-[4px]"
                  }`}
                />
              </span>
            </button>
          </div>
        </section>

        {/* On-demand Rate & feedback card (scoped per tournament) */}
        <FeedbackPromptCard
          key={scheduleId}
          variant="settings"
          platform={activePlatform}
          scheduleId={scheduleId}
          tournamentTitle={tournamentTitle}
          alreadySubmittedRating={lastFeedbackRating}
          onSubmitted={onFeedbackSubmitted}
        />
      </div>
    </dialog>
  );
}
