# Tasks

## 1. Tournament Logo Assets & Branding Registry

- [ ] 1.1 Fetch and bundle the Gold Classic (`public/logos/gold-classic.png`) and Candy Cane (`public/logos/candy-cane.png`) tournament logo assets from `https://coquitlamminorhockey.org/tournaments/` (or verified official artwork) and confirm both files exist and load cleanly.
- [ ] 1.2 Add optional `logoUrl`, `logoAlt`, and `logoSurfaceHint` fields to `TournamentSnapshot` in `src/lib/types.ts` and `TournamentSummary` in `src/lib/store/tournament-store.ts`, then verify `npx tsc --noEmit` passes.
- [ ] 1.3 Implement `src/lib/branding/logos.ts` (`resolveTournamentLogo` and monogram initial helper) with unit tests in `src/lib/branding/logos.test.ts` covering `202755`, `203665`, `candy-cane-preview`, title-keyword matching, and unknown schedule fallback; verify `npm test` passes.

## 2. Store Hydration, Scraper Preservation & PWA Caching

- [ ] 2.1 Enrich `loadTournamentSnapshot`, `listAvailableTournaments`, and `getCandyCaneLivePreviewFixture` in `src/lib/store/tournament-store.ts` and `scrapePcahaPublicSchedule` in `src/lib/scraper/pcaha-public-scraper.ts` so configured logos are attached on read and preserved across live syncs; verify with unit tests in `src/lib/branding/logos.test.ts` and `npm test`.
- [ ] 2.2 Add `/logos/gold-classic.png` and `/logos/candy-cane.png` to `SHELL_ASSETS` in `public/sw.js` and bump `CACHE_NAME` to `hockey-standings-v2` so tournament logos pre-cache for offline arena viewing; verify `/sw.js` contains the updated asset list.

## 3. Adaptive Tournament Logo UI & End-to-End Verification

- [ ] 3.1 Create `src/components/TournamentLogo.tsx` supporting Desktop Web (`#000000` top bar with contrast-safe light pill framing), iOS HIG, and Material 3 light headers, plus automatic monogram fallback on missing/errored images; verify `npx tsc --noEmit` passes.
- [ ] 3.2 Integrate `TournamentLogo` into `src/components/TournamentApp.tsx` across the Desktop Web top bar, iOS HIG header, and Material 3 top app bar so switching between Gold Classic and Candy Cane updates the logo immediately without layout shift.
- [ ] 3.3 Run `npm test && npm run build` and verify in headless Playwright against `http://localhost:3000` across Desktop Web, iOS HIG, and Material 3 modes that both Gold Classic (`202755`) and Candy Cane (`candy-cane-preview`) render their logos cleanly with zero console/404 errors.
