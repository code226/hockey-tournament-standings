# Design

## Context

See [proposal.md](./proposal.md) for motivation and [specs/tournament-branding-logos/spec.md](./specs/tournament-branding-logos/spec.md) for behavioral requirements. Today, `TournamentSnapshot` and `TournamentSummary` carry only text titles (`title`, `dateRangeLabel`), and `TournamentApp.tsx` renders plain text `<select>` headers across Desktop Web (`#000000` top bar), iOS HIG (`#f8f8f4` canvas), and Material 3 (`#ffffff` canvas). All tournament snapshots are loaded via `src/lib/store/tournament-store.ts` from bundled `data/schedule-*.json` files or `/tmp` on Vercel serverless.

## Goals / Non-Goals

**Goals:**
- Provide deterministic, zero-latency, offline-capable tournament logo resolution for Gold Classic (`202755`), Candy Cane (`203665`, `candy-cane-preview`), and future tournaments.
- Keep dark/light logo artwork crisp and legible across both the pure-black Desktop Web top bar and light mobile iOS/M3 headers without layout shift.
- Ensure existing cached JSON snapshots and live PCAHA scrapes automatically retain logo metadata.

**Non-Goals:**
- Building an admin image-upload / media-management CMS (logos are managed via bundled `public/logos/` assets and optional config overrides).
- Replacing per-team logos from Spordle Play (this change scopes strictly to tournament-level logos).

## Decisions

### 1. Local Bundled Assets + Branding Registry (`src/lib/branding/logos.ts`)
- **Choice**: Bundle tournament logo assets under `public/logos/` (`gold-classic.*`, `candy-cane.*`) and resolve them via a central `resolveTournamentLogo(scheduleId, title)` registry keyed first by `scheduleId` (`202755`, `203665`, `candy-cane-preview`) and second by title keyword fallback (`/gold classic/i`, `/candy cane/i`).
- **Alternatives Considered**: Hotlinking WordPress image URLs directly from `coquitlamminorhockey.org`. Rejected because remote URLs fail offline in arena dead zones, can break when WordPress media paths rotate, and introduce third-party latency.

### 2. Read-Time & Write-Time Metadata Enrichment
- **Choice**: Add optional `logoUrl?: string`, `logoAlt?: string`, and `logoSurfaceHint?: "light-pill" | "transparent"` to `TournamentSnapshot` and `TournamentSummary`. Apply `resolveTournamentLogo()` both when saving scraped snapshots (`scrapePcahaPublicSchedule`) and when hydrating snapshots/lists in `tournament-store.ts` (preserving any explicitly set `logoUrl` on the snapshot).
- **Rationale**: Existing snapshots on disk (`data/schedule-202755.json`) gain logos immediately without manual migration or forced re-scrapes, and future live polls never wipe configured branding.

### 3. Adaptive `TournamentLogo` Component with Contrast Framing & Monogram Fallback
- **Choice**: Create a dedicated `src/components/TournamentLogo.tsx` component used in all three platform headers:
  - **Desktop Web** (`#000000` top bar): `32×32px` container next to the tournament selector; applies a subtle rounded light pill (`bg-white/95 p-0.5 rounded-[8px]`) when `logoSurfaceHint === "light-pill"` so dark-ink crests remain legible on black.
  - **iOS HIG & Material 3** (light top bars): `26×26px` rounded container (`rounded-[6px]` iOS / `rounded-[8px]` M3) beside the tournament `<select>` using `object-contain` to preserve natural aspect ratios.
  - **Fallback**: Tracks image load errors in local component state (`failedUrl`) and falls back to a crisp high-contrast monogram badge derived from the tournament title initials (e.g., `GC`, `CC`) with identical fixed dimensions (`shrink-0`) to guarantee zero layout shift.

### 4. PWA Service Worker Pre-Caching
- **Choice**: Add bundled `/logos/*` paths to `SHELL_ASSETS` in `public/sw.js` and bump `CACHE_NAME` to `hockey-standings-v2` so installed PWAs cache tournament logos at install time and clean up stale caches on activation.

## Risks / Trade-offs

- **External tournament logo artwork updates or licensing** → Keep the branding registry decoupled from UI components so swapping an asset file in `public/logos/` or pointing to an updated URL is a one-line change; ship clean fallback monogram badges if an asset is removed.
- **Varying logo aspect ratios (wide banners vs. square crests)** → Standardize fixed square/slightly wide logo boxes with `object-contain` and subtle padding so neither wide nor circular tournament logos clip or distort header height.
