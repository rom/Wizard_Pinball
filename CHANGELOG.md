# Changelog

All notable changes to Wizard Pinball. Each version's section is used as the GitHub release notes by `.github/workflows/release.yml`.

## Unreleased

- **Language flags**: two flags in the top right corner switch between English and Swedish on every screen outside active play.

## v1.0.0 – 2026-11-30

The first release of **Wizard Pinball**: a browser pinball game with a Go server that has the whole web front-end built in. Download the archive for your system, unpack it and run `wizard_pinball`, then open <http://127.0.0.1:8080>.

### Downloads

| System | File |
| ------ | ---- |
| Linux (x86-64) | `wizard_pinball-v1.0.0-linux-amd64.tar.gz` |
| Linux (ARM64, e.g. Raspberry Pi 4/5) | `wizard_pinball-v1.0.0-linux-arm64.tar.gz` |
| macOS (Apple Silicon) | `wizard_pinball-v1.0.0-darwin-arm64.tar.gz` |
| macOS (Intel) | `wizard_pinball-v1.0.0-darwin-amd64.tar.gz` |
| Windows (x86-64) | `wizard_pinball-v1.0.0-windows-amd64.zip` |
| Windows (ARM64) | `wizard_pinball-v1.0.0-windows-arm64.zip` |

Each archive holds a single self-contained binary (no runtime or Node.js needed), the README, the licence and the deployment guide. Check downloads against `SHA256SUMS`.

```bash
tar xzf wizard_pinball-v1.0.0-linux-amd64.tar.gz
cd wizard_pinball-v1.0.0-linux-amd64
./wizard_pinball                      # http://127.0.0.1:8080
./wizard_pinball -addr 0.0.0.0 -port 9000 -data scores.json   # LAN / online play
```

The binaries are not code-signed. On macOS, run `xattr -d com.apple.quarantine wizard_pinball` once (or right-click → Open); on Windows choose *More info → Run anyway* in SmartScreen. For Docker, build the image from the source (`docker build -t wizard-pinball .`) – see `docs/DEPLOY.md`.

### Features

- **10 tables** – 7 standard and 3 premium – with up to four flippers, ramps, spinners, stand-up targets, saucers, ball locks, a captive ball, a vortex and moving toys (dragon, Kraken, Golem); each table has its own synthesized tune.
- **Real physics** – planck.js at 240 Hz with continuous collision detection, velocity-driven flippers, spring plunger, nudging and tilt.
- **2D and 3D** – a three.js 3D view with a fixed camera in realistic or arcade style, Low/Medium/High/Auto quality, switchable at any time.
- **Missions and Wizard Mode** – a ladder of six missions per table; finish them all for a 3-ball, ×3 Wizard Mode.
- **Daily challenge** – the same table, difficulty and twist for everyone each day, with its own leaderboard.
- **Stats and 22 achievements**, a **how-to-play tutorial**, and an **attract mode**.
- **1–4 players** on one device taking turns, and **online multiplayer** for up to 4 players: head-to-head, or take turns while everyone watches the active player's table live.
- **Table editor** – build your own tables, test them with a bot, play them and share them as a code.
- **Controls** – keyboard (remappable), mouse, touch, and **gamepads** with rumble / phone vibration.
- **Phones and tablets** – portrait and landscape layouts, full screen, installable as a web app.
- **English and Swedish**.
- **Accessibility** – reduce motion, high contrast, larger text, screen-reader announcements, full keyboard use.
- **High scores** on the device and on the server, protected by one-time game sessions, plausibility checks and rate limits.
- **Server** – one static binary with flags for address, port, data file and reverse proxies; health check; Dockerfile and compose example.
