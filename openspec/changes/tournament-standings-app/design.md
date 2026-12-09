## Context

The host minor hockey association hosts multiple seasonal minor hockey tournaments across local tournament arenas. Today, tournament standings are published via four embedded Google Sheets iframes on the legacy tournament standings page with a banner advising participants to manually refresh every 5 minutes. Game scheduling and official electronic scoresheets already live in **Spordle Play / HiSports** (used by PCAHA at `games.pcaha.ca`, backed by `https://api.play.spordle.com/api` for `officeId: 15`, season `2026-27`).

tournament rules—exemplified by the *2026 U18C Gold Classic Tournament Rules* PDF—include hockey-specific scoring mechanics that generic league tables miss:
- **Sportsmanship Point (+1)** per game based on division-specific penalty minute (PIM) caps (e.g., `<= 12` PIM for U18 non-body-checking) AND absence of any Major, Misconduct, Game Misconduct, Gross Misconduct, or Match penalty.
- **Asymmetric Tie-Breakers**: 2-team ties use Head-to-Head → Most Wins → Best Goal Average (`GF / (GF + GA)` with `+6` max goal differential per game) → Fewest PIM → Coin Toss; 3+-team ties skip Head-to-Head and Most Wins, starting directly with Best Goal Average → Fewest PIM → Coin Toss.
- **Playoff Seeding & Reseeding**: Group winners advance to Semi-Finals (1v4, 2v3), followed by reseeding into Gold and Bronze medal games where the higher Round-Robin seed is always Home Team.
- **Tournament-Specific Division Rules**: The upcoming **Candy Cane Tournament (Dec 19–22, 2026, Sanction `2026-2027-3900`)** serves U7 and U9 Major/Minor teams, where certain initiation divisions may operate in Festival/Jamboree mode (schedule, arena, announcements, no public competitive standings) while competitive divisions use full standings.

Meanwhile, rink spectators are overwhelmingly on mobile phones (iOS Safari and Android Chrome) inside concrete arenas with poor cellular connectivity.

## Goals / Non-Goals

**Goals:**
- Preserve the association's official visual identity—Cobalt Blue (`#1667ac` / `#1c82d9`), Comets Gold (`#ffce29` / `#ebb500`), Deep Slate Navy (`#1d3447`), Ink Black (`#000000`), and Google Fonts (`Titillium Web`, `Lato`, `Open Sans`)—within a modern, accessible, mobile-first Web + PWA interface.
- Deliver platform-adaptive UX: **iOS (Apple HIG / Cupertino)** styling for iOS devices and Apple Sign-In users, **Material 3 (M3)** styling for Android devices and Google Sign-In users, and a rich **Desktop Web** multi-column dashboard for wide screens.
- Automatically poll Spordle Play / HiSports scheduled games and game reports on a configurable interval, compute standings deterministically from ingested tournament rules, and expose auditable tie-breaker explanations.
- Provide instant, offline-capable "My Team" tracking tailored for parents, players, and coaches at the tournament arenas.
- Support tournament configuration reuse so the app launches for the **Candy Cane Tournament (Dec 19, 2026)** and cleanly onboards every future tournament via PDF rules ingestion + schedule ID mapping.

**Non-Goals:**
- Replacing Spordle Play as the official on-ice electronic gamesheet entry tool (this app is a read-and-calculate standings/participant platform with limited Tournament Director overrides).
- Managing player registration, Hockey Canada Registry (HCR) roster approvals, or payment processing.
- Building separate native Swift/Kotlin App Store binaries for Phase 1 (a single Web + PWA codebase with adaptive iOS/Material 3 UI layers satisfies immediate Dec 19 readiness and zero-friction QR-code rink adoption).

## Decisions

### 1. Application Architecture & Tech Stack
- **Frontend**: Next.js (App Router) + React 19 + TypeScript + Tailwind CSS v4 with CSS custom properties for tokens and platform-variant component primitives (`data-platform="ios" | "material3" | "web"`).
- **Backend / API & Polling Worker**: Node.js / TypeScript backend API routes + scheduled background poller (cron/worker process) backed by **PostgreSQL** (via Prisma/Drizzle) and **Redis** (or in-memory + DB fallback for single-node deployment) for hot standings caching and polling locks.
- **Rationale**: A unified TypeScript stack lets the pure-function `standings-and-bracket-calculation` engine share exact types across backend recalculation, unit tests, and frontend tie-breaker explanation views. Server-side polling keeps Spordle API credentials strictly off the client and prevents N-participant thundering herds against Spordle's API.

### 2. Adaptive Design Language Resolution (iOS HIG vs. Material 3 vs. Web)
Platform design language is resolved cleanly via a deterministic precedence chain:
1. **Explicit User Override** (`localStorage` / synced user profile setting: `Auto | iOS | Material 3 | Web`).
2. **Sign-In Provider Affinity** (when signed in on mobile/tablet: Sign in with Apple defaults to `ios`; Google Sign-In on Android/ChromeOS defaults to `material3`).
3. **Device / User-Agent Detection** (`iPhone`/`iPad`/`Macintosh` touch -> `ios`; `Android` -> `material3`; desktop viewports `>= 1024px` -> `web` shell with platform-neutral tokens or chosen accent mode).

Both `ios` and `material3` modes consume the **exact same semantic CSS tokens** (`--brand-black: #000000`, `--brand-blue: #0e6396` / `#1667ac`, `--brand-gold-dot: #f5e236` / `#ffce29`, `--brand-gold-row: #fbf89b`, `--surface-ice: #f8f8f4`, `--surface-tonal: #f4f4ef`, `--font-display: 'Titillium Web'`, `--font-body: 'Lato'`) while differing in structural geometry, navigation chrome, surface elevation, and interaction patterns:
- **iOS Mode (`docs/mockups/ios-pwa-mockups.png`)**: Warm ice-paper canvas (`#f8f8f4`) with pure white rounded cards (`16px` radius), top blue tournament dropdown (`Candy Cane Tournament v`), native iOS segmented control (`Group A | Group B | Group C | Group D`), `< Games` chevron back navigation, pure black `Current rank` hero card, separate `Tie-break data` card (`Goal avg`, `PIM`) to avoid horizontal scroll, and a clean 3-tab bottom bar (`My team`, `Standings`, `Games`).
- **Material 3 Mode (`docs/mockups/android-m3-mockups.png`)**: Clean white canvas (`#ffffff`) with warm tonal surface containers (`#f4f4ef`, `20px` radius), top bar with manual refresh button (`↻`), M3 filled (`✓ Group A`) and outlined (`Group B/C/D`) filter chips, `← Game N` back navigation, pure black `Current rank` hero card, separate tonal `Tie-break data` card, and M3 Navigation Bar with tonal pill active indicator across the 3 tabs (`My team`, `Standings`, `Games`).
- **Desktop Web Mode (`docs/mockups/web-desktop-mockup.png`)**: Pure black top bar (`Tournament standings`, tournament dropdown pill, group dropdown pill, yellow-dot `Updated HH:MM · refreshes every 60 s`, and `Style: auto` switcher) above a 2-column layout placing the black `Current rank` hero card + `"What the last game means"` card on the left and the combined 10-column `Group standings` card + `Group games` card (highlighting all pinned-team games in Comets yellow) on the right.

### 3. Spordle Play / HiSports Integration & Polling Strategy
Live inspection of PCAHA's official schedule portal (`https://games.pcaha.ca/schedules/203665` for **CANDY CANE TOURNAMENT - U9**, `Dec 19 - 22`, and `https://games.pcaha.ca/schedules/202755` for **U18C GOLD CLASSIC**, 20 teams) confirms:
- It communicates with `https://api.play.spordle.com/api` (LoopBack-style REST queries scoped to `officeId: 15`, `seasonId: "2026-27"`), and requires authorized API credentials (`401 Authorization Required` anonymously).
- **Tier 1 (Schedule + Team Standings data)**: `games.pcaha.ca` exposes game-by-game scores, arenas/rinks, playoff labels, and 22-column team standings **including Spordle-computed `SP` (Sportsmanship Points) and cumulative `PIM`**, though all 20 tournament teams are flat in one schedule ID. Combining Tier 1 data with Group/Pool mapping inside our app enables **100% automatic Group Standings, `+6`-capped Goal Average, clinching scenarios, and 2-way/3-way tie-breakers**.
- **Tier 2 (Full Game Reports / Boxscores)**: Because `games.pcaha.ca` sets `hideBoxScore: true` and `hideStats: true` publicly, period-by-period scores, jersey-number scoring summaries (`Comets #14`, assists `#7, #22`), per-game penalty minutes (`SP on track`), and Suspension Watchlist flags activate automatically when authorized Spordle Game Report API access (or Tournament Office report upload/entry) is configured, degrading gracefully when only Tier 1 data is present.
- **Adapter Pattern (`GameDataProvider`)**:
 - `SpordlePlayAdapter`: Server-side authenticated client calling configured `SPORDLE_API_BASE_URL` with credentials injected from environment secrets (`SPORDLE_API_KEY` / `SPORDLE_BEARER_TOKEN`). Fetches tournament schedules (`/schedules/:scheduleId/games`), team details (`/teams/:teamId`), and detailed game reports (`/games/:gameId` including scoring events and penalties).
 - `FixtureSimulationAdapter`: Deterministic local JSON fixture provider for pre-tournament testing, UI development, and Candy Cane dress rehearsals prior to Dec 19.
 - `ManualOverrideLayer`: Wraps provider data so Tournament Directors can enter coin-toss winners, record manual score/penalty corrections if an electronic gamesheet upload is delayed, or add game status notes (e.g., shortened 3rd period / ice delay) without being overwritten by the next poll.
- **Polling Cadence**:
 - Configurable per tournament (`activeIntervalSeconds`: default `60s` during scheduled game windows; `idleIntervalSeconds`: default `300s` overnight/between tournament days; `manualSync` endpoint rate-limited to once per `15s`).
 - Only fetches full game reports for games that are `in_progress`, recently transitioned to `final`, or whose `updatedAt` timestamp changed since the last sync—minimizing upstream API load.
 - Emits real-time SSE (Server-Sent Events) or lightweight client polling (`/api/tournaments/:id/standings` with ETag) so open PWA sessions refresh seamlessly without manual browser reloads.

### 4. Tournament Rules Ingestion & Deterministic Standings Engine
- **Rules Profile Schema (`TournamentRuleSet`)**: JSON schema stored in PostgreSQL per tournament (and optionally overridden per division).
 - **PDF Ingestion Pipeline**: Tournament Directors upload a PDF (e.g., `2026-U18C-Gold-Classic-Tournament-Rules-.pdf` or Candy Cane PDF). The backend extracts text (via `pdf-parse` / structured LLM extraction with strict JSON schema validation) and presents a side-by-side **Rule Verification Form** showing extracted values (points, PIM cap, disqualifying penalties, goal diff cap, tie-breaker order, playoff format, period lengths, mercy rule) for one-click approval before activation.
- **Standings Calculation Details**:
 - **Goal Differential Cap (`+6` per game)**: For every completed round-robin game, if `|TeamGF - TeamGA| > maxGoalDiff` (default `6`), the winning team's credited `GF` for Goal Average calculation is capped at `TeamGA + maxGoalDiff` (equivalently, losing team's `GA` is capped at `TeamGF + maxGoalDiff`). Both **Raw GF/GA** and **Capped Goal Average** (`CappedGF / (CappedGF + CappedGA)`) are stored and displayable in an expandable audit tooltip so coaches can verify the exact math (e.g., `6 ÷ (6 + 4) = 0.600`).
 - **Sportsmanship Point Evaluation**: For each completed round-robin game, a team earns `+1` SP iff `teamGamePIM <= rule.sportsmanship.maxPim` AND `disqualifyingPenaltyCount == 0` (checking normalized Spordle penalty codes against `Major`, `Misconduct`, `Game Misconduct`, `Gross Misconduct`, `Match`).
 - **Tie-Breaker Sub-Grouping**:
 - Teams tied on `totalPoints` are partitioned into tie groups.
 - If `group.length === 2`: apply 2-team tie-breaker chain (`headToHead` → `mostWins` → `bestGoalAverage` → `fewestPim` → `coinToss`).
 - If `group.length >= 3`: apply multi-team tie-breaker chain (`bestGoalAverage` → `fewestPim` → `coinToss`). Note: per tournament rule clarity, once a criterion separates one or more teams from a 3+-team tie, any remaining 2-team sub-tie is evaluated per the configurable `reenterTwoTeamTiebreaker` flag (default `false` unless tournament PDF specifies cascading back to 2-team rules, clearly documented in the UI audit log).
 - **Division Mode (`competitive` vs. `festival`)**: Supports Candy Cane U7/U9 divisions seamlessly—Festival divisions show schedules, arenas, locker/jersey info, and announcements without competitive standings tables; Competitive divisions show full standings, SP badges, tie-breakers, and brackets.

### 5. PWA & Offline Arena Architecture
- `manifest.webmanifest` with Team crest icons (`192x192`, `512x512`, `maskable`), `theme_color: "#1667ac"`, `background_color: "#1d3447"`, `display: "standalone"`.
- Service Worker caches static app shell assets (`CacheFirst`) and tournament API payloads (`StaleWhileRevalidate` / `NetworkFirst` with `3s` timeout fallback to cache).
- When offline inside concrete tournament arenas, the app displays cached standings and pinned team schedules immediately alongside a prominent amber/gold banner: *"Offline mode — showing standings from 2:14 PM"*.

## Risks / Trade-offs

- **Spordle Play API Access & Schema Drift** → *Mitigation*: Official Spordle Play endpoints (`api.play.spordle.com`) require authorized association credentials and may change response fields across seasons. Isolating Spordle calls behind `GameDataProvider` with Zod response validation, structured logging on schema mismatches, and a Tournament Director manual override/CSV import fallback ensures Dec 19 tournament operations are never blocked.
- **Candy Cane U7/U9 Non-Competitive Policy** → *Mitigation*: Hockey Canada / PCAHA initiation guidelines often disallow publishing competitive scores/standings for U7 (and sometimes U9). Designing `standingsMode: "competitive" | "festival"` per division lets Candy Cane launch on Dec 19 with full value for U7/U9 families (schedule, rink finder, My Team hub, 50/50, announcements) while activating live standings/tie-breakers for any division or tournament that tracks standings (e.g., U9 competitive pools or U11C–U18C tournaments).
- **Incomplete Penalty Codes in Early Game Uploads** → *Mitigation*: If a scorekeeper posts a final score before finalizing penalty details in Spordle Play, Sportsmanship Points could temporarily appear inaccurate. The sync engine tracks game report completeness (`gameStatus: scheduled | live | unofficial_final | official_final`) and displays an `"Unofficial — awaiting gamesheet"` indicator until the game report is locked.
- **Maintaining Two Mobile Design Languages (iOS + Material 3)** → *Mitigation*: Avoid duplicating business logic or screens. Share 100% of state, hooks, data fetching, and domain components, restricting iOS vs. Material 3 divergence strictly to a thin set of UI primitives (`AppShell`, `TopBar`, `BottomNav`, `SegmentedControl`, `Card`, `Sheet`, `Chip`, `ListRow`).
- **Tight Timeline to December 19 Launch** → *Mitigation*: Sequence tasks into MVP Phase 1 (Core Rules Engine, Spordle Poller + Fixture Mode, Standings + Schedule + My Team + Adaptive iOS/M3/Web PWA) prior to Dec 19, with Phase 2 enhancements (Web Push notifications, automated PDF AI extraction UI, multi-tournament admin portal) layered cleanly afterward.
