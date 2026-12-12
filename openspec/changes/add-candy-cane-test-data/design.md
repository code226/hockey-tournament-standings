# Design

## Context

See [proposal.md](./proposal.md) for motivation and [specs/candy-cane-test-fixtures/spec.md](./specs/candy-cane-test-fixtures/spec.md) for behavioral requirements. Today, `src/lib/store/tournament-store.ts` exposes a single small hardcoded `getCandyCaneLivePreviewFixture()` (8 teams, 2 groups, no festival mode, no event hub links). Meanwhile, `https://games.pcaha.ca/schedules/203665` (`CANDY CANE TOURNAMENT - U9`, Dec 19–22) is currently empty prior to tournament week.

## Goals / Non-Goals

**Goals:**
- Provide rich, deterministic Candy Cane U9 (competitive) and U7 (festival) test fixtures in a dedicated module (`src/lib/fixtures/candy-cane-test-data.ts`) that work seamlessly with both live views and the `add-date-replay-debug` 4-day replay timeline (`Sat 19` → `Tue 22`).
- Encode every tricky tournament rule edge case into verifiable, repeatable fixture groups (H2H scenario, `+6` cap + 3-way tie, Misconduct SP disqualification, Coin Toss pending, U7 festival mode).
- Ensure zero risk of synthetic test data contaminating or overwriting real scraped `data/schedule-203665.json`, with a single env var (`ENABLE_TEST_TOURNAMENTS=false`) to hide test fixtures on Dec 19.

**Non-Goals:**
- Scraping private JotForm / 50/50 raffle backends (hub links are static structured metadata pointing to the official URLs).
- Hardcoding final official Dec 19 rosters (real teams will load automatically via `npm run scrape:candy-cane` once published on `203665`).

## Decisions

### 1. Dedicated Fixture Module (`src/lib/fixtures/candy-cane-test-data.ts`)
- **Choice**: Move and expand the Candy Cane fixture out of `tournament-store.ts` into `src/lib/fixtures/candy-cane-test-data.ts`, exporting:
  - `getCandyCaneU9TestSnapshot()` (`scheduleId: "candy-cane-u9-test"`, replacing/aliasing `"candy-cane-preview"` for backward compatibility): 16 teams across `Group A`, `Group B`, `Group C`, `Group D`, 24 round-robin games + 4 playoff/medal games across `Sat 19`, `Sun 20`, `Mon 21`, `Tue 22` at Poirier Sport & Leisure Complex (Rinks 1–3) and Planet Ice Coquitlam (Rinks 1–4), all with complete Tier 2 `periodScores`, jersey-number `scoring`, and `homePenalties`/`awayPenalties`.
  - `getCandyCaneU7FestivalTestSnapshot()` (`scheduleId: "candy-cane-u7-test"`): 8 initiation teams across 2 jamboree pods (`Pod A`, `Pod B`), `ruleSet.standingsMode = "festival"`, 12 jamboree games across `Sat 19` – `Tue 22` with scores omitted/hidden in UI.
- **Rationale**: Separating fixtures from `tournament-store.ts` keeps storage logic focused while allowing `standings.test.ts` and `date-replay.test.ts` to import and assert directly against the full Candy Cane scenarios.

### 2. Optional `hubInfo` Metadata on `TournamentSnapshot`
- **Choice**: Add an optional `hubInfo?: TournamentHubInfo` field to `TournamentSnapshot` (`venues[]`, `announcements[]`, `links[]` such as Online 50/50, Raffle/Silent Auction, Rules, Contact Committee `https://form.jotform.com/243087843240052`). Render a compact collapsible **Tournament Info / Hub** card inside `My team` (or desktop left rail) only when `snapshot.hubInfo` is present, keeping the 3-tab mobile chrome (`My team`, `Standings`, `Games`) clean and faithful to the approved mockups.

### 3. Festival Mode Presentation in `TournamentApp.tsx`
- **Choice**: When `snapshot.ruleSet.standingsMode === "festival"`, adapt `My team` and `Standings` cleanly:
  - Hero card displays **Next Game / Arena** (`Sat 19 · 9:00 am · Poirier Rink 2`) instead of `Current rank / Points / Goal avg`.
  - `Standings` tab switches to a clean **Participating Teams & Pods** roster list without `W/L/T/SP/PTS/Goal avg` columns and displays a concise initiation-hockey notice (*"Festival division — focus on fun & fair play; competitive standings are not tracked."*).

### 4. Production Cutover Toggle (`ENABLE_TEST_TOURNAMENTS`)
- **Choice**: In `listAvailableTournaments()` and `loadTournamentSnapshot()`, include synthetic test fixtures whenever `process.env.ENABLE_TEST_TOURNAMENTS !== "false"`. This lets preview/dev deployments showcase Candy Cane test data immediately while a single Vercel env variable hides test entries on Dec 19 morning.

## Risks / Trade-offs

- **Confusion between real `203665` and synthetic test data** → Prefix synthetic tournament titles with clear labels (`Candy Cane U9 (Test Data)` and `Candy Cane U7 Festival (Test Data)`) and show a subtle `"Test fixture"` source note in the sync footer so organizers never mistake test fixtures for live `games.pcaha.ca/schedules/203665` data.
