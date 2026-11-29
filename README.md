# Wizard Pinball

A physics-based pinball machine for the browser, with an original neon arcade look.
The table is shown from above and always fits the window without distorting.
The front end is **TypeScript + React** with the **planck.js** 2D physics engine (a Box2D port).
A small **Go** server serves the game and keeps a shared high-score list.

![Table selection menu](docs/menu.png)

![Playing Crystal Cavern](docs/gameplay.png)

## Features

- **Physics:** gravity (table slope), momentum, bouncing, friction and rolling resistance.
  The flippers are driven by angular velocity, so a moving flipper really hits the ball.
  Balls use continuous collision detection (bullet mode, 240 Hz fixed time step), so fast balls cannot pass through walls or flippers.
- **Two independent flippers**, plus an upper flipper on *Starfall Arcade*.
- **Spring-loaded plunger:** hold to pull it back, release to launch through a dedicated shooter lane.
  A one-way gate stops the ball rolling back into the lane.
- **Playfield:** three or more pop bumpers, two slingshots, top rollover lanes, a bank of three drop targets, return lanes (inlanes) feeding the flippers, side outlanes and a central drain.
  Some tables add ramps, kick-out saucers and orbit lanes.
- **Four table layouts**, each with a different number and placement of bumpers, targets, lanes, ramps and drains.
- **Rules:** a configurable number of balls (3 by default), end-of-ball bonus with a multiplier, a target bank bonus, multiball with jackpots, ball save, extra ball, tilt, and a game-over screen.
- **Feedback:** synthesized sound effects (no audio files), flashing lamps and inserts, a dot-matrix-style score display, floating score pop-ups, particles, and bumper and slingshot animations.
- **High scores:** saved on this device (localStorage) and on the server.
- **Settings:** six difficulty levels, rules and scoring, balls per game, multiball, bonuses, game-over (tilt) conditions, key remapping, and sound.
- **Pause** freezes everything. Resuming never causes a physics jump.
- Works with a keyboard, mouse or touch screen. Tested in Chrome; built to run in current Chrome and Safari.

## Quick start

Requirements: **Go 1.22+**, **Node.js 20+** with npm, and `make`.

```bash
make run
```

Then open <http://127.0.0.1:8080/>.

`make run` installs the front-end dependencies, builds the front end, embeds it into a single Go binary (`bin/wizard_pinball`) and starts it.

### Choosing the address and port

From `make`:

```bash
make run PORT=9000
```

```bash
make run ADDR=0.0.0.0 PORT=8080
```

`ADDR=0.0.0.0` makes the game reachable from other devices on your network, such as a phone or tablet.

Or run the binary directly:

```bash
./bin/wizard_pinball -addr 0.0.0.0 -port 9000
```

| Flag      | Environment variable | Default                | Meaning                                                    |
| --------- | -------------------- | ---------------------- | ---------------------------------------------------------- |
| `-addr`   | `PINBALL_ADDR`       | `127.0.0.1`            | Interface to listen on (`0.0.0.0` / `::` = all interfaces)  |
| `-port`   | `PINBALL_PORT`       | `8080`                 | TCP port (`0` picks a free port)                           |
| `-data`   | `PINBALL_DATA`       | `data/highscores.json` | Server high-score file; empty keeps scores in memory only   |
| `-static` | –                    | *(embedded build)*     | Serve the front end from a directory instead               |

Command-line flags override environment variables. `./bin/wizard_pinball -h` prints the help.
The binary is self-contained, so you can copy it to another machine and run it there.

## How to play

1. Pick a table and a difficulty on the start screen, then press **Start** (Enter).
2. Hold **Space** to pull back the plunger. The meter next to the shooter lane shows the strength. Release to launch.
3. Use the flippers to keep the ball in play and aim at the targets.
4. When the last ball drains the game is over. Beat a high score to enter your name.

### Default controls

| Action          | Keys                     | Touch / mouse                                         |
| --------------- | ------------------------ | ----------------------------------------------------- |
| Left flipper    | Left Shift, ←            | Tap or hold the left half of the table                |
| Right flipper   | Right Shift, →           | Tap or hold the right half of the table               |
| Plunger         | Space, ↓ (hold, release) | Hold the shooter lane (bottom right) or **LAUNCH**    |
| Nudge left / up / right | Z / X / `/`      | –                                                     |
| Start game      | Enter, 1                 | **Start game** button                                 |
| Pause / resume  | P, Esc                   | Pause button in the top bar                           |
| Mute            | M                        | Speaker button in the top bar                         |

Every action can have two keys, and you can change them in **Settings → Controls**: click a slot, then press the new key.
On touch devices, a **◀ FLIP / LAUNCH / FLIP ▶** bar appears under the table.
The game pauses automatically when the window loses focus.

### Rules and scoring

| Feature              | Points (before the difficulty multiplier) | Notes |
| -------------------- | ----------------------------------------- | ----- |
| Pop bumper           | 1,000                                     | Kicks the ball away |
| Slingshot            | 100                                       | Kicks the ball across the table |
| Drop target          | 5,000                                     | Drops when hit |
| Target bank complete | 25,000 × completions (max ×4)             | Configurable. The bank resets and multiball advances |
| Top rollover lane    | 2,500                                     | Light all lanes for +10,000 and +1 bonus multiplier. The flipper buttons rotate the lit lanes |
| Return lane (inlane) | 1,000                                     | Feeds the ball back to a flipper |
| Outlane              | 5,000                                     | …but the ball usually drains |
| Ramp                 | 15,000 (×2 combo within 5 s)              | Advances multiball |
| Saucer (kick-out)    | 7,500                                     | Holds the ball briefly, then ejects it. Advances multiball |
| Jackpot              | 100,000                                   | Ramps and saucers during multiball |

- **End-of-ball bonus:** switches you hit add to the bonus. When the ball drains, the bonus is multiplied by the bonus multiplier (2× to 5×) and added to your score.
- **Multiball:** completing the target bank, ramp shots and saucer captures all advance multiball. After the set number of shots (3 by default), extra balls launch automatically. Everything scores double until only one ball is left.
- **Ball save:** a ball that drains shortly after launch is returned. The length depends on difficulty and can be changed in the settings.
- **Tilt:** nudging moves the ball, but too much nudging gives two warnings, then TILT. On tilt the flippers go dead and the bonus is lost. Depending on the settings, the tilt either costs the ball or ends the game.
- **Extra ball:** optional, awarded at a score threshold you choose.
- Each drained ball is counted exactly once. The game ends after the last ball (3 by default) drains.

### Difficulty levels

| Level      | Table slope | Flipper length | Ball save | Helpers                          | Score multiplier |
| ---------- | ----------- | -------------- | --------- | -------------------------------- | ---------------- |
| Super Easy | 69 %        | 110 %          | 30 s      | Centre post + outlane kickbacks  | ×0.5             |
| Easy       | 83 %        | 105 %          | 15 s      | Centre post                      | ×0.75            |
| Normal     | 100 %       | 100 %          | 8 s       | –                                | ×1               |
| Hard       | 117 %       | 96 %           | 4 s       | –                                | ×1.25            |
| Super Hard | 134 %       | 92 %           | off       | –                                | ×1.6             |
| Insane     | 159 %       | 86 %           | off       | Stronger bumpers, touchier tilt  | ×2               |

A steeper slope means more gravity and faster play. Shorter flippers leave a wider gap between them.

### Tables

| Table               | Highlights |
| ------------------- | ---------- |
| **Wizard's Tower**  | Classic layout: 3 bumpers, a centre drop-target bank, a left habitrail ramp, a saucer and a right orbit |
| **Crystal Cavern**  | 4 top lanes, 4 bumpers, a side target bank, a right ramp and a left saucer |
| **Starfall Arcade** | 5-bumper cluster, an angled target bank, a left ramp, an upper flipper and the widest drain |
| **Thunder Forge**   | No ramps, twin saucers, a left orbit, a target bank on the right wall and wide outlanes |

### Settings

Open **Settings** (gear icon) from the menu or while paused.

- **Gameplay:** table, difficulty, balls per game (1–9), ball save, plunger power, touch hints.
- **Rules & scoring:** multiball on/off, number of balls (2–4), shots needed to start it, end-of-ball bonus, target bank bonus value, maximum bonus multiplier, extra-ball score, tilt penalty (off / lose ball / end game).
- **Controls:** remap every action, two keys each.
- **Sound:** mute and volume.

Settings, local high scores and your player name are stored in the browser (localStorage).

### High scores

- **This device:** the top 10 per table and difficulty, kept in the browser between sessions.
- **Server hall of fame:** the top 10 per table and difficulty, stored by the Go server in `data/highscores.json` (configurable with `-data`).

Both lists are shown on the game-over screen and in **High scores** (trophy icon).

## Development

```bash
make dev
```

This runs the API on `127.0.0.1:8080` and Vite with hot reload on <http://localhost:5173>.

Other targets:

| Target           | What it does |
| ---------------- | ------------ |
| `make build`     | Front end + Go binary (`bin/wizard_pinball`) |
| `make web`       | Front end only, into `web/dist` |
| `make test`      | Go vet and unit tests, plus headless TypeScript physics and rules tests |
| `make typecheck` | TypeScript type check |
| `make lint`      | gofmt check plus type check |
| `make clean`     | Remove build output |
| `make help`      | List all targets |

### Project layout

```text
main.go                    Go server: flags, static files, graceful shutdown
internal/scores/           High-score store (JSON file, atomic writes) + HTTP API
web/static.go              Embeds web/dist into the binary
web/src/game/engine.ts     Physics world (planck.js) and game rules
web/src/game/tables.ts     Table layouts + generator for flippers/slings/lanes
web/src/game/renderer.ts   Canvas renderer (cached static layers, lights, particles)
web/src/game/audio.ts      Web Audio synthesized sound effects
web/src/game/controller.ts Game loop, keyboard / touch input, pause handling
web/src/ui/                React UI: backbox, menus, settings, high scores
web/src/game/__tests__/    Headless simulation tests
```

### HTTP API

| Method | Path | Body / query | Response |
| ------ | ---- | ------------ | -------- |
| `GET`  | `/api/highscores?table=wizards-tower&difficulty=normal` | – | `{ table, difficulty, entries: [{ name, score, table, difficulty, date }] }` |
| `POST` | `/api/highscores` | `{ name, score, table, difficulty }` | `{ rank, entries }` (`rank` is -1 if the score did not make the list) |
| `GET`  | `/api/health` | – | `{ "status": "ok" }` |

Names are cleaned (letters, digits, ` _.-!`, at most 12 characters). Table ids and difficulties are validated.

### How the physics works

- **Units:** 1 unit ≈ 1 inch. The table is 20.5 × 42 units and the ball radius is 0.53, the same as a real pinball.
- **Gravity:** gravity points down the table, and its strength depends on the difficulty (it models the table's slope).
- **Time step:** the simulation advances in fixed 1/240 s steps from an accumulator. A long frame is limited to 50 ms, so a slow frame never makes the ball jump. Pausing and resuming throw away the time that passed.
- **Flippers:** kinematic bodies. Each step sets their angular velocity so they reach their target angle, which makes the solver pass the flipper's speed on to the ball.
- **Bumpers and slingshots:** they add an impulse on contact, with a little random variation (as on a real machine). The variation also stops the ball from bouncing between the two slingshots forever.
- **Ramps:** each ramp is a separate collision layer. A ball entering a ramp only collides with the ramp rails until it leaves at the exit, or rolls back out of the entrance.
- **Safety net:** a ball found outside the cabinet is put back in the shooter lane, and counted. The stress tests require that this never happens.
