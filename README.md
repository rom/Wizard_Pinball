<p align="center"><img src="docs/logo.png" alt="Wizard Pinball logotype" width="420"></p>

# Wizard Pinball

A physics-based pinball machine for the browser, with an original neon arcade look.
Play it in **3D** from a fixed player's-eye camera (in a *realistic* or *arcade* style) or in classic **2D** from above. Either way the whole table always fits the window without distorting.
The front end is **TypeScript + React** with the **planck.js** 2D physics engine (a Box2D port).
A small **Go** server serves the game and keeps a shared high-score list.

![Table selection menu](docs/menu.png)

See the [table gallery](#table-gallery) for screenshots of all ten tables in 2D and 3D.

## Table gallery

All ten tables, each shown in the 2D top-down view and in 3D. The 3D column alternates between the realistic and arcade styles. ★ marks the premium tables.

<table>
<tr><th>Table</th><th>2D</th><th>3D</th></tr>
<tr>
<td width="34%"><b>Wizard's Tower</b><br><sub>Classic layout: 3 bumpers, a centre drop-target bank, a left habitrail ramp, a saucer and a right orbit.</sub><br><sub>3D shown in the <i>realistic</i> style.</sub><br><sub>♪ <i>Spellbook</i> (A minor, 116 BPM)</sub></td>
<td align="center"><img src="docs/tables/wizards-tower.jpg" alt="Wizard's Tower in the 2D view" width="200"></td>
<td align="center"><img src="docs/tables/wizards-tower-3d.jpg" alt="Wizard's Tower in the 3D realistic view" width="220"></td>
</tr>
<tr>
<td width="34%"><b>Crystal Cavern</b><br><sub>4 top lanes, 4 bumpers, a side target bank, a right ramp and a left saucer.</sub><br><sub>3D shown in the <i>arcade</i> style.</sub><br><sub>♪ <i>Crystal Echoes</i> (E dorian, 100 BPM)</sub></td>
<td align="center"><img src="docs/tables/crystal-cavern.jpg" alt="Crystal Cavern in the 2D view" width="200"></td>
<td align="center"><img src="docs/tables/crystal-cavern-3d.jpg" alt="Crystal Cavern in the 3D arcade view" width="220"></td>
</tr>
<tr>
<td width="34%"><b>Starfall Arcade</b><br><sub>5-bumper cluster, an angled target bank, a left ramp, an upper flipper and the widest drain.</sub><br><sub>3D shown in the <i>realistic</i> style.</sub><br><sub>♪ <i>Starfall</i> (C major, 128 BPM)</sub></td>
<td align="center"><img src="docs/tables/starfall-arcade.jpg" alt="Starfall Arcade in the 2D view" width="200"></td>
<td align="center"><img src="docs/tables/starfall-arcade-3d.jpg" alt="Starfall Arcade in the 3D realistic view" width="220"></td>
</tr>
<tr>
<td width="34%"><b>Thunder Forge</b><br><sub>No ramps: twin saucers, a left orbit, a target bank on the right wall and wide outlanes.</sub><br><sub>3D shown in the <i>arcade</i> style.</sub><br><sub>♪ <i>Thunder Forge</i> (D phrygian, 138 BPM)</sub></td>
<td align="center"><img src="docs/tables/thunder-forge.jpg" alt="Thunder Forge in the 2D view" width="200"></td>
<td align="center"><img src="docs/tables/thunder-forge-3d.jpg" alt="Thunder Forge in the 3D arcade view" width="220"></td>
</tr>
<tr>
<td width="34%"><b>Dragon's Keep</b><br><sub>4 flippers, a patrolling dragon, a spinner orbit, 2 stand-up groups, a right ramp and ball-lock multiball.</sub><br><sub>3D shown in the <i>realistic</i> style.</sub><br><sub>♪ <i>Dragon March</i> (G harmonic minor, 96 BPM)</sub></td>
<td align="center"><img src="docs/tables/dragons-keep.jpg" alt="Dragon's Keep in the 2D view" width="200"></td>
<td align="center"><img src="docs/tables/dragons-keep-3d.jpg" alt="Dragon's Keep in the 3D realistic view" width="220"></td>
</tr>
<tr>
<td width="34%"><b>Clockwork Observatory</b><br><sub>3 flippers, a captive ball, a vortex disc, two spinners and 9 stand-up targets.</sub><br><sub>3D shown in the <i>arcade</i> style.</sub><br><sub>♪ <i>Clockwork</i> (F lydian, 108 BPM)</sub></td>
<td align="center"><img src="docs/tables/clockwork-observatory.jpg" alt="Clockwork Observatory in the 2D view" width="200"></td>
<td align="center"><img src="docs/tables/clockwork-observatory-3d.jpg" alt="Clockwork Observatory in the 3D arcade view" width="220"></td>
</tr>
<tr>
<td width="34%"><b>Arcane Carnival</b><br><sub>4 flippers, two ramps with spinners at their entrances, 6 stand-ups and ball-lock multiball.</sub><br><sub>3D shown in the <i>realistic</i> style.</sub><br><sub>♪ <i>Arcane Carnival Waltz</i> (B♭ major, 3/4 waltz)</sub></td>
<td align="center"><img src="docs/tables/arcane-carnival.jpg" alt="Arcane Carnival in the 2D view" width="200"></td>
<td align="center"><img src="docs/tables/arcane-carnival-3d.jpg" alt="Arcane Carnival in the 3D realistic view" width="220"></td>
</tr>
<tr>
<td width="34%"><b>Celestial Citadel</b> ★<br><sub>3 ramps (one guarded by 4 drop targets), 6 bumpers, 4 flippers, 3 spinners, 5 lanes, vortex, ball lock.</sub><br><sub>3D shown in the <i>arcade</i> style.</sub><br><sub>♪ <i>Celestial</i> (A lydian, 88 BPM)</sub></td>
<td align="center"><img src="docs/tables/celestial-citadel.jpg" alt="Celestial Citadel in the 2D view" width="200"></td>
<td align="center"><img src="docs/tables/celestial-citadel-3d.jpg" alt="Celestial Citadel in the 3D arcade view" width="220"></td>
</tr>
<tr>
<td width="34%"><b>Leviathan Depths</b> ★<br><sub>5-bumper reef, the Kraken (6 hits), a captive pearl, 2 ramps, 4 flippers, 4 drop targets, ball lock.</sub><br><sub>3D shown in the <i>realistic</i> style.</sub><br><sub>♪ <i>Abyss</i> (C minor, 80 BPM)</sub></td>
<td align="center"><img src="docs/tables/leviathan-depths.jpg" alt="Leviathan Depths in the 2D view" width="200"></td>
<td align="center"><img src="docs/tables/leviathan-depths-3d.jpg" alt="Leviathan Depths in the 3D realistic view" width="220"></td>
</tr>
<tr>
<td width="34%"><b>Grand Arcanum</b> ★<br><sub>2 ramps + orbit, 5 bumpers, 4 flippers, 5 drop targets, Golem, captive orb, vortex, 3 spinners, ball lock.</sub><br><sub>3D shown in the <i>arcade</i> style.</sub><br><sub>♪ <i>Grand Arcanum</i> (D minor, 124 BPM)</sub></td>
<td align="center"><img src="docs/tables/grand-arcanum.jpg" alt="Grand Arcanum in the 2D view" width="200"></td>
<td align="center"><img src="docs/tables/grand-arcanum-3d.jpg" alt="Grand Arcanum in the 3D arcade view" width="220"></td>
</tr>
</table>

## Features

- **3D view with a fixed camera:**
  - **Realistic** style: wood cabinet, chrome rails, a reflective chrome ball and soft shadows.
  - **Arcade** style: black cabinet, neon edges and a bloom glow.
  - Ramps rise above the playfield, drop targets sink, bumper skirts snap, spinners turn and the dragon patrols.
  - Choose **3D or 2D** (and the 3D style) right on the main menu, or press **V** (or the 2D/3D button) to switch at any time; the game carries on unaffected.
  - **3D quality:** Low, Medium, High or **Auto**. Auto starts high and steps down if the frame rate stays under 45 FPS during play. If even Low is too slow, it offers to switch to 2D. An optional FPS counter shows how it is doing.
- **Online multiplayer:** create a room and share its 5-letter code or invite link. Up to 4 players on their own devices either play the same table **at the same time** with a live scoreboard, or **take turns** (one ball each) while everybody else **watches the active player's table live**; the highest score wins.
- **Missions and Wizard Mode:** every table has a ladder of six missions (bumper storm, lane sweep, target practice, ramp runner, slay the dragon…) shown in the backbox. Finish them all to start **Wizard Mode**: a 45-second, 3-ball multiball where everything scores ×3.
- **Daily challenge:** one table, difficulty and twist per day (no ball save, instant multiball, two balls only, marathon…), the same for everyone, with its own leaderboard.
- **Stats and achievements:** lifetime stats (games, play time, bumpers, ramps, jackpots, missions…) and 22 achievements, saved on the device; unlocks pop up as you play and on the game-over screen.
- **Table editor:** start from any table or a blank one, drag bumpers, posts, saucers, spinners, stand-ups, toys and upper flippers around, toggle ramps, pick a theme, check the layout with a bot test, then save, play and share it as a code.
- **How-to-play tutorial:** a short seven-step walkthrough on the first visit, available again from Help and Settings.
- **Languages:** English and **Swedish (Svenska)**; picked from the browser language and switchable with the flags in the top right corner or in Settings.
- **Gamepad and vibration:** play with any standard controller; bumpers, drains, tilts and jackpots rumble the gamepad or vibrate the phone.
- **Phones and tablets:** portrait layout with a big touch bar, a landscape layout with flipper buttons beside the table, full-screen mode, full-screen dialogs, and an installable web-app manifest.
- **Attract mode:** like an arcade machine, the table plays a silent demo game behind the menu. After 20 seconds without input it goes full screen with "Press Start".
- **Accessibility:** reduce motion (no shake, strobes or particle bursts; follows the system setting), high contrast (a yellow ring around the ball, stronger outlines), larger text, screen-reader announcements, full keyboard use with focus kept inside dialogs, and remappable keys.
- **Physics:** gravity (table slope), momentum, bouncing, friction and rolling resistance.
  The flippers are driven by angular velocity, so a moving flipper really hits the ball.
  Balls use continuous collision detection (bullet mode, 240 Hz fixed time step), so fast balls cannot pass through walls or flippers.
- **Two independent flippers**, plus upper flippers on some tables (up to four flippers in total). Each upper flipper follows the button for its side.
- **Spring-loaded plunger:** hold to pull it back, release to launch through a dedicated shooter lane.
  A one-way gate stops the ball rolling back into the lane.
- **Playfield:** three or more pop bumpers, two slingshots, top rollover lanes, a bank of three drop targets, return lanes (inlanes) feeding the flippers, side outlanes and a central drain.
  Some tables add ramps, kick-out saucers, orbit lanes, **stand-up targets**, **spinners** and **toys**: a patrolling dragon you have to hit several times, a captive ball and a spinning vortex disc.
- **Ten table layouts**, including three **premium** tables with more of everything, each with a different number and placement of flippers, bumpers, targets, lanes, ramps, toys and drains.
- **Multiball:** by advancing multiball, or on some tables by **locking balls** in a lock saucer.
- **Rules:** a configurable number of balls (3 by default), end-of-ball bonus with a multiplier, a target bank bonus, multiball with jackpots, ball save, extra ball, tilt, and a game-over screen.
- **Background music – a tune per table:** every table has its own synthesized song (no audio files), each with its own tempo, key and scale, chords, bass line, drum groove, instruments and melody. Examples: Arcane Carnival is a 3/4 waltz, Thunder Forge chugs along at 138 BPM, and Leviathan Depths is a slow, deep "Abyss" with sonar pings. The music pauses with the game, gets calmer during the bonus count and tilt, and speeds up with a lead melody during multiball. It has its own on/off button and volume.
- **Feedback:** synthesized sound effects (no audio files), flashing lamps and inserts, a dot-matrix-style score display, floating score pop-ups, particles, and bumper and slingshot animations.
- **1–4 players** taking alternating turns, like a real machine: each player has their own score, balls, extra balls and table progress (lit lanes, dropped targets, locks…), and the game-over screen names the winner.
- **High scores:** saved on this device (localStorage) and on the server. Every player who makes the list enters a name. The server list is protected against casually faked scores (see below).
- **Settings:** six difficulty levels, rules and scoring, balls per game, multiball, bonuses, game-over (tilt) conditions, key remapping, and sound.
- **Pause** freezes everything. Resuming never causes a physics jump.
- Works with a keyboard, mouse or touch screen. Tested in Chrome; built to run in current Chrome and Safari.

## Download

Ready-made binaries for **Linux, macOS and Windows** (x86-64 and ARM64) are on the [Releases page](https://github.com/rom/Wizard_Pinball/releases). Each archive holds one self-contained program with the game built in – no Node.js, Go or anything else to install:

```bash
tar xzf wizard_pinball-v1.0.0-linux-amd64.tar.gz
cd wizard_pinball-v1.0.0-linux-amd64
./wizard_pinball
```

Then open <http://127.0.0.1:8080>. On Windows, unzip and run `wizard_pinball.exe`. The binaries are not code-signed: on macOS run `xattr -d com.apple.quarantine wizard_pinball` once (or right-click → Open); on Windows choose *More info → Run anyway*. `wizard_pinball -version` prints the version. What changed in each version is in [CHANGELOG.md](CHANGELOG.md).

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
| `-trust-proxy` | `PINBALL_TRUST_PROXY` | off           | Rate-limit by `X-Forwarded-For` / `X-Real-IP` (behind a reverse proxy) |

Command-line flags override environment variables. `./bin/wizard_pinball -h` prints the help.
The binary is self-contained, so you can copy it to another machine and run it there.

### Deployment

To host the game publicly, including online matches, run it with Docker:

```bash
docker build -t wizard-pinball .
docker run -d -p 8080:8080 -v pinball-data:/data wizard-pinball
```

[docs/DEPLOY.md](docs/DEPLOY.md) covers Docker Compose, systemd, TLS reverse proxies (Caddy, nginx with Server-Sent Events), backups and upgrades.

## How to play

1. Pick a table, the number of players and a difficulty on the start screen, then press **Start** (Enter).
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
| Back to menu (game over) | Esc             | **Main menu** button                                  |
| Mute all sound  | M                        | Speaker button in the top bar                         |
| Music on / off  | N                        | Music-note button in the top bar                      |
| 2D / 3D view    | V                        | 2D/3D button in the top bar                           |

**Gamepad** (standard mapping, e.g. Xbox / PlayStation controllers): **LB / LT** left flipper, **RB / RT** right flipper, **A** or **D-pad down** plunger, **D-pad left / right** (or the left stick) nudge, **Y** nudge up, **Start** start / pause, **Back / View** 2D/3D. A message appears when a controller connects, and **Settings → Controls** shows the connected controllers and the vibration switch.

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
| Stand-up target      | 1,500                                     | Stays up and lights. Light the whole group for 20,000 |
| Spinner              | 100 per revolution                        | A hard shot through the lane spins it for several seconds |
| Moving toy (dragon)  | 2,500 per hit, 50,000 when defeated       | Patrols back and forth. Defeating it advances multiball |
| Captive ball         | 10,000                                    | Knock it to the top of its channel. Every second hit advances multiball |
| Vortex disc          | 500                                       | Whips the ball sideways when it rolls across |
| Ball lock            | 15,000                                    | Lock-saucer shot while the lock is lit |
| Jackpot              | 100,000                                   | Ramps, saucers, toys and the captive ball during multiball |

- **End-of-ball bonus:** switches you hit add to the bonus. When the ball drains, the bonus is multiplied by the bonus multiplier (2× to 5×) and added to your score.
- **Multiball:** completing the target bank or a stand-up group, ramp shots, saucer captures, defeating a toy and the captive ball all advance multiball. After the set number of shots (3 by default), extra balls launch automatically. Everything scores double until only one ball is left.
- **Ball lock** (*Dragon's Keep*, *Arcane Carnival*): on these tables a qualifying shot **lights the lock** instead. Shoot the lock saucer while it is lit to lock a ball, and a new ball is served. Once enough balls are locked (multiball size − 1), they are all released together and multiball starts.
- **Ball save:** a ball that drains shortly after launch is returned. The length depends on difficulty and can be changed in the settings.
- **Tilt:** nudging moves the ball, but too much nudging gives two warnings, then TILT. On tilt the flippers go dead and the bonus is lost. Depending on the settings, the tilt either costs the ball or ends the game.
- **Extra ball:** optional, awarded at a score threshold you choose.
- Each drained ball is counted exactly once. The game ends after the last ball (3 by default) drains.
- **Missions:** the current mission and its progress bar are shown in the backbox. Missions are built from the table's features: bumpers, lanes, target banks, then two of ramps / toy / captive ball / spinners / stand-ups / saucers, and finally a multiball. Mission *n* pays 25,000 × *n*. After the last one, **Wizard Mode** starts: two extra balls, a 10-second ball save and ×3 scoring for 45 seconds; then the ladder starts over. In multi-player games each player has their own mission progress.
- **Multi-player:** players take turns, one ball each: P1 ball 1, P2 ball 1, P1 ball 2, and so on. An extra ball is played straight away by the same player. A tilt with the "end game" penalty only ends that player's game. Each player's table progress (lit lanes, dropped targets, stand-ups, locks, toy damage) is saved at the end of their turn and restored at the start of their next one.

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
| **Dragon's Keep**   | 4 flippers, a patrolling **dragon** toy, a left orbit with a **spinner**, 2 stand-up groups, a right ramp and **ball-lock multiball** |
| **Clockwork Observatory** | 3 flippers, a **captive ball**, a **vortex disc**, **two spinners** and 3 stand-up groups (9 targets) |
| **Arcane Carnival** | 4 flippers, **two ramps** with spinners at their entrances, 2 stand-up groups and **ball-lock multiball** |
| **Celestial Citadel** ★ | **3 ramps** (left, right and a centre ramp guarded by 4 drop targets), **6 bumpers**, 4 flippers, **3 spinners**, 5 top lanes, 2 stand-up groups, 2 saucers with ball lock, vortex |
| **Leviathan Depths** ★ | 2 ramps, a **5-bumper reef**, 4 flippers, the **Kraken** (takes 6 hits), a **captive pearl**, 4 drop targets, 2 stand-up groups, 2 spinners, ball lock |
| **Grand Arcanum** ★ | The ultimate machine: 2 ramps plus a right orbit, 5 bumpers, 4 flippers, **5 drop targets**, the **Golem**, a **captive orb**, a **vortex**, **3 spinners**, 2 stand-up groups, 2 saucers with ball lock |

★ Premium tables (marked on the menu).

### Settings

Open **Settings** (gear icon) from the menu or while paused.

- **Display:** 3D (fixed camera) or 2D (top-down), the 3D style (realistic or arcade), 3D quality (auto / low / medium / high) and an FPS counter.
- **Gameplay:** table, difficulty, players (1–4), balls per game (1–9), ball save, plunger power, touch hints.
- **Rules & scoring:** multiball on/off, number of balls (2–4), shots needed to start it, end-of-ball bonus, target bank bonus value, maximum bonus multiplier, extra-ball score, tilt penalty (off / lose ball / end game).
- **Controls:** remap every action, two keys each.
- **Sound:** mute, sound-effect volume, background music on/off and music volume.
- **Accessibility:** reduce motion, high contrast, larger text, screen-reader announcements and attract mode on/off.

Settings, local high scores and your player name are stored in the browser (localStorage).

### Online matches

1. Click **Play online** on the main menu and enter your name.
2. **Create a room.** It uses your current table, difficulty and balls-per-game. Share the 5-letter **room code** or click **Copy invite link**. Opening the link (`…/?room=ABCDE`) fills in the code.
3. Friends choose **Join a room** and enter the code. The lobby shows who is in and connected. Up to 4 players can join.
4. The host picks a **mode** when creating the room and clicks **Start match**. After a 3-second countdown:
   - **Head-to-head (all at once):** everybody plays the same table at the same time on their own device.
   - **Take turns (watch each other):** players take turns in join order, one ball each, like a local multi-player game. Whoever is not playing **watches the active player's table live**: the ball, flippers, lamps, score and sounds are streamed about 15 times a second through the server and shown in 2D or 3D. The scoreboard says whose turn it is and who is next; the game-over screen appears when everyone has finished.
5. The backbox shows a **live scoreboard** with everybody's score and ball. When everyone has finished, the game-over screen shows the final standings with the winner starred. A player who leaves keeps the score they had.

Rooms live in the server's memory and disappear after 30 minutes without activity. All players need to reach the same server, so start it with `-addr 0.0.0.0` (or host it publicly) to play across devices.

### Daily challenge

**Daily challenge** on the main menu shows today's table, difficulty and **twist**, your best score today and the day's leaderboard. The challenge is derived from the UTC date, so every player (and the server) gets the same one without any coordination. Twists: *Classic rules*, *No safety net* (no ball save), *Instant mayhem* (one shot starts a 4-ball multiball), *Two balls only* (extra ball at 300,000), *Marathon* (5 balls) and *Bonus bonanza* (100,000 target banks, ×10 bonus multiplier). Challenge games are always single-player, ignore your own rule settings, and submit to the list `daily-YYYY-MM-DD`; the server only accepts sessions for a daily challenge within a day of its date.

### Stats and achievements

**Stats** on the main menu (medal icon in the top bar) shows lifetime totals – games, play time, best and total score, bumper hits, ramps, spins, multiballs, jackpots, missions, Wizard Modes, tilts, daily challenges, online wins and your favourite table – and the 22 achievements, from *First Flight* to *Wizard of Points* (5,000,000 in one game), *Globetrotter* (play every table) and *Archmage* (reach Wizard Mode). Everything is stored in the browser and can be reset.

### Languages

The interface, game messages, missions and achievements are available in **English** and **Swedish**. The language follows the browser on the first visit and can be switched with the flags in the top right corner (hidden during play) or in **Settings → Gameplay**. Numbers are formatted for the language (1,234,567 / 1 234 567). Translations live in `web/src/i18n/` as flat key → text dictionaries; to add a language, copy `sv.ts`, translate it and register it in `i18n/index.ts` (a test checks that every key and `{placeholder}` is present).

### Table editor

**Table editor** on the main menu opens the current table (a built-in table opens as a copy; custom tables are edited in place).

- **Add** pop bumpers, posts, saucers, spinners, stand-up target groups, a vortex, moving toys and upper flippers; choose 3–5 drop targets and 2–5 top lanes, and switch the left, centre and right ramps on or off.
- **Move** parts by dragging them (mouse or touch) or with the arrow keys (Shift for bigger steps); edit exact values in the **Selected** panel. **Undo / Redo** with Ctrl+Z / Ctrl+Y.
- **Theme:** name, colours, playfield pattern and ramp signs.
- **Checks:** the editor flags parts outside the table, in the shooter lane or flipper area, overlapping parts, trap-sized gaps and blocked ramps. **Test layout** lets a bot play the table for a couple of minutes at high speed and marks any spot where a ball got stuck or escaped; errors must be fixed before saving.
- **Save / Play:** custom tables are stored in this browser, appear on the main menu with a *Custom* badge and keep their own device high scores (they cannot be played online or on the server list, which only knows the built-in tables).
- **Export / Import:** share a table as a short `WPT1.` code (copied to the clipboard) or as a `.json` file; imports are validated and cleaned.

### Phones and tablets

The game works on touch screens in both orientations:

- **Portrait:** a compact backbox above the table and a **◀ FLIP / LAUNCH / FLIP ▶** bar below it; tapping the left or right half of the table also flips.
- **Landscape (phones):** a slim backbox on the left and large flipper / launch buttons on both sides of the table.
- The **full-screen** button hides the browser bars; added to the home screen, the game starts full screen (web-app manifest).
- Dialogs fill the screen on phones and the table list scrolls sideways. 3D quality starts at Medium on touch devices and adapts to the frame rate.

### High scores

- **This device:** the top 10 per table and difficulty, kept in the browser between sessions.
- **Daily challenge:** each day has its own list (`daily-YYYY-MM-DD`) on the device and on the server.
- **Server hall of fame:** the top 10 per table and difficulty, stored by the Go server in `data/highscores.json` (configurable with `-data`).

Both lists are shown on the game-over screen and in **High scores** (trophy icon).

**How the server list is protected.**
- **Game sessions:** when a real game starts (not the attract demo), the browser asks the server for a one-time game session. A score is only accepted with a valid session that:
  - is for the same table and difficulty;
  - has not been used yet for that player;
  - is less than 6 hours old.
- **Plausibility:** the score must be believable for the time that has passed since the session was issued. Games shorter than 5 seconds are refused, and there is a generous points-per-second ceiling per difficulty.
- **Rate limits:** new games and score submissions are limited per IP address.

This stops scores typed into the browser console or sent with `curl`, as well as replayed submissions. It **cannot** stop someone who automates the real game in a browser; that would require the server to re-simulate every game. Sessions are kept in memory, so scores from games started before a server restart are saved on the device only.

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
| `make release`   | Release archives for all platforms into `dist/` (`VERSION=v1.2.3`) |
| `make clean`     | Remove build output |
| `make help`      | List all targets |

### Making a release

1. Add a section for the new version at the top of `CHANGELOG.md` (`## v1.2.3 – date`).
2. Publish: push a tag (`git tag v1.2.3 && git push origin v1.2.3`), or in GitHub open **Actions → Release → Run workflow** and enter the version.

The **Release** workflow (`.github/workflows/release.yml`) builds and tests everything, cross-compiles the six archives with `scripts/release.sh`, writes `SHA256SUMS`, and publishes the GitHub release with the changelog section as its notes. `make release VERSION=v1.2.3` builds the same archives locally into `dist/`.

### Project layout

```text
main.go                    Go server: flags, static files, graceful shutdown
internal/scores/           High-score store (JSON file, atomic writes), game sessions, HTTP API
internal/rooms/            Online match rooms (in memory) + server-sent event stream
internal/ratelimit/        Per-IP token-bucket rate limiter
web/static.go              Embeds web/dist into the binary
web/src/game/engine.ts     Physics world (planck.js) and game rules
web/src/game/tables.ts     Table layouts + generator for flippers/slings/lanes
web/src/game/renderer.ts   2D canvas renderer (cached static layers, lights, particles)
web/src/game/renderer3d.ts 3D renderer (three.js, loaded on demand): fixed camera, realistic/arcade styles
web/src/ui/Logo.tsx        Logotype (SVG); web/public/favicon.svg is the emblem / favicon
web/src/game/audio.ts      Web Audio synthesized sound effects
web/src/game/music.ts      Procedural music synthesizer (scheduled notes)
web/src/game/songs.ts      One tune per table (tempo, chords, patterns, melody)
web/src/game/controller.ts Game loop, input, pause, FPS monitor / auto 3D quality, attract-mode auto-player
web/src/game/online.ts     Online match client (REST + EventSource)
web/src/game/spectate.ts   Turns mode: captures table frames and replays them on a watcher's screen
web/src/game/daily.ts      Daily challenge (derived from the UTC date)
web/src/game/stats.ts      Lifetime stats and achievements (localStorage)
web/src/game/gamepad.ts    Gamepad mapping and vibration / rumble
web/src/i18n/              Translations (en.ts, sv.ts) and t() / fmt()
web/src/editor/            Table editor (model, validation + bot test, undo, its own en/sv strings)
web/src/game/customTables.ts Custom tables: storage, share codes, import sanitizing
web/src/ui/                React UI: backbox, menus, settings, high scores, stats, daily challenge, tutorial
web/src/game/__tests__/    Headless simulation tests
```

### HTTP API

| Method | Path | Body / query | Response |
| ------ | ---- | ------------ | -------- |
| `GET`  | `/api/highscores?table=wizards-tower&difficulty=normal` | – | `{ table, difficulty, entries: [{ name, score, table, difficulty, date }] }` |
| `POST` | `/api/sessions` | `{ table, difficulty, players }` | `{ session }` – one-time game session |
| `POST` | `/api/highscores` | `{ name, score, table, difficulty, session, player }` | `{ rank, entries }` (`rank` is -1 if the score did not make the list); `403` if the session is missing, used, expired or the score is implausible; `429` when rate-limited |
| `POST` | `/api/rooms` | `{ name, table, difficulty, balls, mode }` (`mode`: `simultaneous` or `turns`) | `{ playerId, token, room }` |
| `POST` | `/api/rooms/{code}/join` | `{ name }` | `{ playerId, token, room }` |
| `POST` | `/api/rooms/{code}/start` | `{ token }` | room (host only, at least 2 players) |
| `POST` | `/api/rooms/{code}/progress` | `{ token, score, ball, done }` | `204`; scores must never decrease and must be plausible |
| `POST` | `/api/rooms/{code}/turn` | `{ token, score, ballsPlayed, done }` | room; turns mode, current player only: ends the turn and passes it on |
| `POST` | `/api/rooms/{code}/frame` | `{ token, frame }` | `204`; turns mode, current player only (≤ 16 KB, ~30/s): relayed to watchers as `event: frame` |
| `POST` | `/api/rooms/{code}/leave` | `{ token }` | `204` |
| `GET`  | `/api/rooms/{code}` | – | room: `{ code, table, difficulty, balls, status, hostId, players: [{ id, name, score, ball, done, connected, left }], startAt, serverNow }` |
| `GET`  | `/api/rooms/{code}/events?token=…` | – | `text/event-stream`: an `event: room` with the room JSON on every change, and in turns mode `event: frame` with the active player's table |
| `GET`  | `/api/health` | – | `{ "status": "ok" }` |

Names are cleaned (letters, digits, ` _.-!`, at most 12 characters). Table ids and difficulties are validated.

### How the physics works

- **Units:** 1 unit ≈ 1 inch. The table is 20.5 × 42 units and the ball radius is 0.53, the same as a real pinball.
- **Gravity:** gravity points down the table, and its strength depends on the difficulty (it models the table's slope).
- **Time step:** the simulation advances in fixed 1/240 s steps from an accumulator. A long frame is limited to 50 ms, so a slow frame never makes the ball jump. Pausing and resuming throw away the time that passed.
- **Flippers:** kinematic bodies. Each step sets their angular velocity so they reach their target angle, which makes the solver pass the flipper's speed on to the ball.
- **Bumpers and slingshots:** they add an impulse on contact, with a little random variation (as on a real machine). The variation also stops the ball from bouncing between the two slingshots forever.
- **Spinners** are checked geometrically: when a ball crosses the spinner line, the plate's spin rate is set from the ball's speed through it. The spin then slows down until the plate hangs still.
- **Toys:** the dragon is a kinematic body moved along its patrol path, so hits bounce realistically. The captive ball is a dynamic ball on a prismatic (slide) joint that limits it to its channel. The vortex adds tangential velocity to a ball rolling over it.
- **3D view:** the physics is always 2D (planck.js); the 3D renderer draws the same simulation.
  - **Playfield:** the 2D renderer paints the flat parts (art, inserts, light shows, score pop-ups, particles) into an off-screen canvas, which becomes the playfield texture. Lamps and effects therefore look identical in both views.
  - **Solid parts:** these are three.js meshes positioned from the physics bodies every frame. Ramp balls are lifted to the ramp's height profile.
  - **Camera:** it sits at the player's position, looking down the 6.5° tilted table. On resize only its distance changes (found by fitting the cabinet's corners into the view), so nothing is cropped or stretched.
  - **Loading:** three.js is only downloaded the first time the 3D view is used. If WebGL is not available, the game falls back to 2D.
- **Ramps:** each ramp is a separate collision layer. A ball entering a ramp only collides with the ramp rails until it leaves at the exit, or rolls back out of the entrance.
- **Safety net:** a ball found outside the cabinet is put back in the shooter lane, and counted. The stress tests require that this never happens.
