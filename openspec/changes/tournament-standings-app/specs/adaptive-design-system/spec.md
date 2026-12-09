## ADDED Requirements

### Requirement: Brand Design Tokens Preservation
The system SHALL preserve the association's established visual identity extracted from the association website within a calm, high-contrast athletic editorial layout across every platform mode:
- **High-Contrast Black & Warm Ice Neutrals**: Pure Black (`#000000`) for the desktop top navigation bar, mobile/desktop "Current rank" hero card, and `Live` pill badge; warm ice-paper neutral canvas (`#f8f8f4`) with pure white (`#ffffff`) cards on iOS, pure white canvas (`#ffffff`) with warm tonal containers (`#f4f4ef`) on Material 3 and Desktop Web, and hairline dividers (`#efefe9` / `#e7e7e0`).
- **Brand Cobalt Blue (`#0e6396` / `#1667ac`)**: Interactive navigation links (`Candy Cane Tournament v`, `< Games`), live sync status dot on mobile, positive clinching/scenario outcomes (`Finish 2nd`, `2nd on head-to-head`, `Rockets have clinched the group`), and `SP on track` badges.
- **Team Gold / Yellow (`#ffce29` / `#f5e236` & `#fbf89b`)**: Bright gold/yellow live pulse dot inside the black `Live` pill and desktop sync bar, and soft Comets yellow (`#fbf89b`) full-row highlighting for the participant's pinned team across Standings, Tie-break data, and Desktop Games lists.
- **Typography**: `Titillium Web` / geometric bold display headings paired with `Lato` body and tabular numerals (`font-variant-numeric: tabular-nums`) for standings, scores, Goal Avg, and PIMs, meeting WCAG 2.1 AA contrast ratios (`>= 4.5:1` body, `>= 3:1` headings and controls).

#### Scenario: Typography and color token consistency across views
- **WHEN** any standings table, hero rank card, scenario list, or game detail card renders
- **THEN** all numeric standings, scores, and clock values render with `tabular-nums`, the pinned team's rows highlight in Comets yellow (`#fbf89b`), the Current Rank hero card renders in high-contrast pure black (`#000000`), and clinching/sportsmanship callouts render in Brand Cobalt Blue (`#0e6396` / `#1667ac`).

### Requirement: Adaptive iOS (HIG) and Material 3 Design Language Switching
The system SHALL automatically select the UI component design language based on client device and sign-in provider context—rendering **iOS Human Interface Guidelines (Cupertino)** patterns for iOS/iPadOS devices or Apple Sign-In sessions, **Material 3 (M3)** patterns for Android/ChromeOS devices or Google Sign-In sessions, and a responsive **Desktop Web** two-column dashboard for viewports `>= 1024px`—while allowing any user to manually switch styles (`Style: auto | iOS | Material 3 | Web`).

#### Scenario: iOS participant opens the PWA or signs in with Apple
- **WHEN** a participant accesses the app on iOS Safari / installed iOS PWA (or signs in with Apple on mobile)
- **THEN** the UI renders with iOS HIG patterns on the warm `#f8f8f4` canvas: top tournament dropdown (`Candy Cane Tournament v`) + `Updated HH:MM` status, pure white rounded cards (`16px` radius), native iOS segmented control (`Group A | Group B | Group C | Group D`), `< Games` chevron back navigation on game details, and a clean 3-tab bottom bar (`My team`, `Standings`, `Games`).

#### Scenario: Android participant opens the PWA or signs in with Google
- **WHEN** a participant accesses the app on Android Chrome / installed Android PWA (or signs in with Google on mobile)
- **THEN** the UI renders with Material 3 patterns on a crisp `#ffffff` canvas with warm tonal `#f4f4ef` rounded cards (`20px` radius): M3 top bar with manual refresh icon (`↻`), M3 filter chips (`✓ Group A` filled tonal chip + outlined `Group B/C/D` chips), `← Game N` back navigation, and a tonal M3 Navigation Bar with rounded pill active indicator across the 3 tabs (`My team`, `Standings`, `Games`).

#### Scenario: Desktop participant accesses the Web app
- **WHEN** a participant opens the app on a desktop or laptop browser (`viewport >= 1024px`)
- **THEN** the UI renders a pure black top bar (`Tournament standings`, tournament dropdown pill, group dropdown pill, yellow-dot `Updated HH:MM · refreshes every 60 s` indicator, and `Style: auto` switcher) above a 2-column layout placing the black Current Rank hero card + `"What the last game means"` card on the left and the combined 10-column `Group standings` card + `Group games` card (with yellow-highlighted pinned-team rows) on the right.

#### Scenario: Manual design language override via Style control
- **WHEN** a user clicks `Style: auto` (on desktop) or opens Settings (on mobile) and selects `iOS` or `Material 3`
- **THEN** the active `data-platform` theme switches immediately without reloading tournament data and persists the preference across sessions.
