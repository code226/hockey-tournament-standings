# Proposal

## Why

The official PCAHA schedule for the upcoming **Candy Cane Tournament** (`https://games.pcaha.ca/schedules/203665`, Dec 19–22, 2026) has no published games or teams yet, and the existing live-preview fixture only covers a small 2-group subset without Candy Cane venues, U7 festival mode, or full tie-breaker/penalty edge cases. Adding realistic, multi-day **Candy Cane Tournament test datasets** grounded in the event details from `https://coquitlamminorhockey.org/tournaments/candycanetourney_page/` enables complete pre-launch QA—including 4-day date-replay testing, Tier 2 game reports, Sportsmanship Point edge cases, U7 festival mode, and Candy Cane venue/hub verification—before games drop the puck on December 19.

## What Changes

- Add a comprehensive, deterministic **Candy Cane U9 Competitive Test Dataset** spanning all 4 tournament days (`Sat 19` – `Tue 22`) across 4 groups (`Group A` – `Group D`, 16 teams) with realistic local rink assignments (Poirier Rinks 1–3 & Planet Ice Rinks 1–4), Tier 2 period scores, jersey-number scoring events, and per-game penalty summaries covering every rules edge case (live game projection, `"What the last game means"` H2H scenario, `+6` Mercy Rule blowout cap, 3-way tie-breaker, Misconduct SP disqualification under the PIM cap, Coin Toss pending tie, and Semi-Final/Medal games).
- Add a **Candy Cane U7 Jamboree / Festival Test Dataset** (`standingsMode: "festival"`) to validate schedule-first, non-competitive presentation for initiation teams (hiding competitive rankings/scores while showing games, rinks, and announcements).
- Extend `TournamentSnapshot` with optional structured **Tournament Hub Info** (`venues`, `announcements`, and quick links such as Schedule, Online 50/50, Rules, Raffle/Silent Auction, and Contact Committee) populated for Candy Cane datasets and displayed cleanly in the UI.
- Gate test datasets cleanly behind a configurable flag (`ENABLE_TEST_TOURNAMENTS`, defaulting to enabled in dev/preview and easily disabled for Dec 19 production cutover) while never overwriting real scraped `data/schedule-203665.json`.

## Capabilities

### New Capabilities
- `candy-cane-test-fixtures`: Provides realistic 4-day Candy Cane Tournament test datasets (U9 competitive with full Tier 2 rules edge cases and U7 festival mode), structured Candy Cane venue/hub metadata, and clean environment gating for Dec 19 launch cutover.

### Modified Capabilities
<!-- No archived specs in openspec/specs/ yet -->

## Impact

- **Fixtures & Store**: New fixture module `src/lib/fixtures/candy-cane-test-data.ts` wired into `src/lib/store/tournament-store.ts` and `/api/tournaments` routes with `ENABLE_TEST_TOURNAMENTS` toggle.
- **Types & UI**: Optional `hubInfo` and `standingsMode: "festival"` handling in `src/lib/types.ts` and `src/components/TournamentApp.tsx`.
- **Tests**: Fixture integrity and edge-case test suite in `src/lib/fixtures/candy-cane-test-data.test.ts` validating every rules scenario and 4-day date-replay progression.
