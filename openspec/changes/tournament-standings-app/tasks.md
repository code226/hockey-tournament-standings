## 1. Project Foundation & Design System

- [ ] 1.1 Scaffold Next.js (App Router) + TypeScript + Tailwind CSS v4 monorepo with PostgreSQL (Prisma/Drizzle) and Vitest test harness.
- [ ] 1.2 Define brand design tokens (`#000000` hero & desktop bar, `#f8f8f4` warm ice canvas, `#f4f4ef` M3 tonal surface, `#0e6396` / `#1667ac` blue, `#f5e236` / `#ffce29` gold dot, `#fbf89b` Comets yellow row highlight) and configure Google Fonts (`Titillium Web`, `Lato`) with `tabular-nums` utility rules.
- [ ] 1.3 Implement platform detection and resolution hook (`Style: auto` -> User Override -> Sign-In Provider Affinity -> Device UA/Viewport -> `ios | material3 | web`).
- [ ] 1.4 Build shared adaptive UI primitives (`AppShell`, `TopBar`, `BottomNav` 3-tab `My team / Standings / Games`, `IosSegmentedControl`, `M3FilterChips`, `HeroRankCard`, `SurfaceCard`, `LivePill`) matching `docs/mockups/`.

## 2. Tournament Rules Engine & PDF Ingestion

- [ ] 2.1 Define versioned `TournamentRuleSet` JSON schema and database tables covering points, Sportsmanship Point caps & disqualifying penalty codes, Mercy Rule, 2-team and 3+-team tie-breakers, Goal Average `+6` cap, playoff reseeding, discipline rules, and `standingsMode` (`competitive | festival`).
- [ ] 2.2 Seed validated reference presets for the **2026 U18C Gold Classic** (from official rules PDF) and **2026 Candy Cane Tournament (Dec 19–22, Sanction 2026-2027-3900)** with per-division configuration (U7/U9 Major & Minor).
- [ ] 2.3 Build PDF upload & extraction endpoint (`POST /api/admin/tournaments/:id/rules/import-pdf`) with structured validation and side-by-side Tournament Director verification UI.

## 3. Spordle Play / HiSports Sync Service

- [ ] 3.1 Implement `GameDataProvider` interface and `SpordlePlayAdapter` targeting `https://api.play.spordle.com/api` (server-side env credentials, PCAHA `officeId: 15`, `seasonId: "2026-27"`, `scheduleId: 203665` for Candy Cane U9 and `202755` for U18C Gold Classic reference; Tier 1 Schedule + Standings `SP`/`PIM` ingestion + optional Tier 2 full game reports when authorized) with Group/Pool team mapping and Zod schema validation.
- [ ] 3.2 Implement `FixtureSimulationAdapter` with realistic U18C & Candy Cane tournament datasets (including tie-breaker edge cases, Mercy Rule blowouts, and Misconduct SP disqualifications) for pre-Dec 19 testing.
- [ ] 3.3 Build background polling worker with configurable active (`60s`) and idle (`300s`) intervals, delta detection, exponential backoff on upstream failures, stale-data telemetry, and rate-limited manual sync endpoint.
- [ ] 3.4 Implement non-destructive Tournament Director override layer (Coin Toss winner entry, delayed gamesheet manual score/penalty override, arena/time notes) preserved across polls.

## 4. Standings, Tie-Breaker & Bracket Engine

- [ ] 4.1 Implement pure-function round-robin standings calculator computing `GP`, `W`, `L`, `T`, `SP`, `PTS`, raw `GF`/`GA`, `+6`-capped Goal Average (`GF / (GF + GA)`), and `PIM`.
- [ ] 4.2 Implement deterministic 2-team (`H2H -> Wins -> Goal Avg -> Fewest PIM -> Coin Toss`) and 3+-team (`Goal Avg -> Fewest PIM -> Coin Toss`) tie-breaker resolver emitting auditable `tieBreakReason` payloads.
- [ ] 4.3 Implement Live Rank Projection, Group Clinching detection, and **"What the last game means"** scenario calculator (`Win or tie`, `Loss + SP`, `Loss without SP`, including Head-to-Head tie-break projections).
- [ ] 4.4 Implement Semi-Final (1v4, 2v3) and Medal Game (Gold & Bronze) seeding/reseeding calculator with Round-Robin higher-seed Home Team designation.
- [ ] 4.5 Implement automatic Suspension Watchlist detector (Match, Gross Misconduct, 2nd player Game Misconduct, 2nd team official Game Misconduct) when Tier 2 game report data is available.
- [ ] 4.6 Write comprehensive unit tests covering every rule edge case from the 2026 U18C Gold Classic PDF (exact `6/(6+4)=0.600` example, `+6` cap, Misconduct SP disqualification under 12 PIM, 2-way vs 3-way ties, clinching scenarios, upset reseeding Home Team).

## 5. Participant Web + PWA Experience

- [ ] 5.1 Build **"My team"** screen featuring the pure black `Current rank` hero card (`Points`, `Record`, `Goal avg`, live rank projection), Live Game card (`Live` pill with yellow dot, period/clock/rink), `"What the last game means"` outcome card, and `"Last result"` card.
- [ ] 5.2 Build **"Standings"** screen with Group A/B/C/D switcher (iOS segmented control / M3 filter chips), Comets yellow (`#fbf89b`) pinned-team row highlight, inline group-clinching callout, dedicated mobile **`Tie-break data`** card (`Goal avg`, `PIM`), unified 10-column desktop table, and concise rules footnote.
- [ ] 5.3 Build **"Games"** list (highlighting pinned-team rows on desktop) and **`Game N`** detail view (`Score by period`, `Penalties and sportsmanship` with `SP on track` badges, youth-privacy jersey-number `Scoring` log, and Spordle sync footnote).
- [ ] 5.4 Build Playoff Bracket view (Semi-Finals, Gold & Bronze Medal games with Home/Away seed badges) and Candy Cane Tournament Hub view (Announcements, Arena Info, 50/50 Tickets, Raffle, Rules Cheat Sheet).
- [ ] 5.5 Implement SSE / ETag auto-refresh client subscription so standings update live without manual reloads.

## 6. PWA Offline Caching, Sign-In & Launch Readiness (Dec 19 Target)

- [ ] 6.1 Configure `manifest.webmanifest`, association maskable icons, and Service Worker caching (`CacheFirst` shell + `NetworkFirst`/`StaleWhileRevalidate` standings & schedule JSON) with offline status banner.
- [ ] 6.2 Integrate optional **Sign in with Apple** (iOS affinity) and **Sign in with Google** (Android/Web affinity) for cross-device pinned-team sync while preserving zero-login guest mode.
- [ ] 6.3 Add opt-in Web Push notification subscription for pinned team final scores and playoff seedings.
- [ ] 6.4 Perform cross-device QA (iOS Safari PWA, Android Chrome PWA, Desktop Web), WCAG 2.1 AA contrast audit, offline arena simulation, and Candy Cane Tournament Dec 19 production cutover checklist.
