# Tasks

## 1. Candy Cane Fixture Schema & Test Datasets

- [ ] 1.1 Add optional `TournamentHubInfo` (`venues`, `announcements`, `links`) to `TournamentSnapshot` in `src/lib/types.ts` and verify `npx tsc --noEmit` passes.
- [ ] 1.2 Create `src/lib/fixtures/candy-cane-test-data.ts` exporting `getCandyCaneU9TestSnapshot()` (4 groups × 4 teams = 16 teams, 4 days `Sat 19` – `Tue 22`, Poirier & Planet Ice rinks, full Tier 2 period/scoring/penalty logs exercising Group A live H2H scenario, Group B `+6` cap + 3-way tie, Group C Misconduct SP disqualification + pending Coin Toss, and Group D + playoff bracket) and `getCandyCaneU7FestivalTestSnapshot()` (`standingsMode: "festival"`, 2 pods × 4 teams) with Candy Cane `hubInfo`.
- [ ] 1.3 Write unit tests in `src/lib/fixtures/candy-cane-test-data.test.ts` verifying every group's expected standings, `+6` cap, 3-way Goal Avg tie-breaker, Misconduct SP disqualification, Coin Toss pending flag, live projection, and U7 festival metadata; verify `npm test` passes.

## 2. Store Wiring & Cutover Gating

- [ ] 2.1 Update `src/lib/store/tournament-store.ts` to register `candy-cane-u9-test` (aliasing `candy-cane-preview`) and `candy-cane-u7-test` when `process.env.ENABLE_TEST_TOURNAMENTS !== "false"`, ensuring real scraped `data/schedule-203665.json` is never overwritten; add unit test coverage for `ENABLE_TEST_TOURNAMENTS=false` and verify `npm test` passes.

## 3. Festival Mode UI, Event Hub & End-to-End Verification

- [ ] 3.1 Update `src/components/TournamentApp.tsx` to handle `standingsMode === "festival"` cleanly (schedule/next-game hero card and roster-only pods list without competitive points/rankings) and render a compact Candy Cane Event Hub card (`venues` with Maps links, `announcements`, and quick links) when `snapshot.hubInfo` is present.
- [ ] 3.2 Run `npm test && npm run build` and verify in headless Playwright against `http://localhost:3000` that switching between `Candy Cane U9 (Test Data)` (all 4 groups + Game 6 Tier 2 report + Event Hub) and `Candy Cane U7 Festival (Test Data)` (festival schedule-only mode) renders cleanly across Desktop Web, iOS HIG, and Material 3 with zero console or hydration errors.
