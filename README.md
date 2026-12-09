# Hockey Tournament Standings App

A Web & Progressive Web App (PWA) for minor hockey tournament participants to follow their team's live standings, schedules, and game reports—prepared for the **Candy Cane Tournament (December 19–22, 2026)** and reusable across seasonal minor hockey tournaments.

## Overview

- **Automated Standings & Tie-Breakers**: Polls Spordle Play / HiSports on a configurable interval and computes official tournament standings: `Win = 2`, `Tie = 1`, `Loss = 0`, `+1` Sportsmanship Point (`SP`), `+6` capped Goal Average (`GF / (GF + GA)`), and distinct 2-team vs. 3+-team tie-breaking rules.
- **Participant-First Experience**: Pinned **"My team"** hub with live rank projections, **"What the last game means"** clinching scenarios, group-clinching banners, mobile-friendly separate `Tie-break data` cards, and clickable game reports.
- **Adaptive Platform Design System**: Preserves the association's visual identity (Pure Black, Cobalt Blue, Gold/Yellow highlights, `Titillium Web` / `Lato`) while adapting natively across **iOS (Apple HIG)**, **Android (Material 3)**, and **Desktop Web**.
- **Offline Arena PWA**: Service Worker caching for concrete rink dead zones with automatic background re-sync on reconnect.

## Design Mockups

### iOS PWA (Apple HIG)
![iOS HIG Mockups](docs/mockups/ios-pwa-mockups.png)

### Android PWA (Material 3)
![Android Material 3 Mockups](docs/mockups/android-m3-mockups.png)

### Desktop Web Dashboard
![Desktop Web Mockup](docs/mockups/web-desktop-mockup.png)

## OpenSpec Documentation

This repository uses [OpenSpec](https://github.com/Fission-AI/OpenSpec) (`spec-driven` workflow). All specification artifacts live under [`openspec/changes/tournament-standings-app/`](openspec/changes/tournament-standings-app/):

- [`proposal.md`](openspec/changes/tournament-standings-app/proposal.md) — Motivation, scope, and capabilities
- [`design.md`](openspec/changes/tournament-standings-app/design.md) — Architecture, adaptive design tokens, Spordle Play integration, and trade-offs
- [`tasks.md`](openspec/changes/tournament-standings-app/tasks.md) — Implementation checklist targeting the Dec 19 launch
- [`specs/`](openspec/changes/tournament-standings-app/specs/) — Detailed requirements & scenarios across 6 capabilities:
  - `tournament-rules-engine`
  - `spordle-hisports-sync`
  - `standings-and-bracket-calculation`
  - `participant-team-experience`
  - `adaptive-design-system`
  - `pwa-offline-and-notifications`

Validate specs locally with:
```bash
openspec validate --all --strict
```
