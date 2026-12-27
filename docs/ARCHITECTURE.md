# Architecture

How GRIDRISE is put together, what each part owns, and the rules that keep the parts apart. For *why* it is
this way, see [DECISIONS.md](../DECISIONS.md).

## The shape of it

```
            input (mouse, keys, touch, gamepad)
                      │ aim, cut, turn, orbit
                      ▼
   ┌────────────── game/game.ts ──────────────┐
   │ state machine, level flow, score, saving  │
   └──┬───────────┬──────────┬──────────┬─────┘
      │ step()    │ frame()  │ play()   │ screens, HUD
      ▼           ▼          ▼          ▼
   sim/sim.ts  render/     audio/     ui/
   the rules   view.ts     engine.ts  ui.ts
      │           ▲          ▲          ▲
      └─ events ──┴──────────┴──────────┘
```

One rule matters more than the rest: **the simulation knows about nothing else.** It takes a level description
and time steps, and gives back state and a list of events. Drawing, sound and menus read that state and react to
those events. They never change it.

| Folder | Owns | May import |
| --- | --- | --- |
| `src/core` | The seeded random number generator | nothing |
| `src/sim` | Rules, levels, and a bot that plays | `core` |
| `src/render` | Everything drawn with WebGL | `core`, `sim` (types and state, read only) |
| `src/audio` | Synthesizer, songs, effects | `sim` (types only) |
| `src/input` | Turning devices into intentions | nothing from the game |
| `src/ui` | Menus and HUD, in plain DOM | `sim` (types and level data), `render/themes.ts` (colours), `game/save.ts` (types and medal rules) |
| `src/game` | Glue: phases, saving, who hears about what | all of them |

## A frame

`main.ts` owns the animation loop. Each frame, `Game.frame(dt)`:

1. moves the phase clock (`attract → intro → play → ending → result`, with `paused` to the side);
2. scales time for slow motion, then runs `Sim.step()` in fixed steps of 1/120 s until it has caught up;
3. drains the events and hands each one to the view, then to `cue()`, which picks the sounds and texts for it;
4. asks the view to draw, and the HUD to update.

Several steps can run in one frame, so **an event must carry everything its listeners need.** By the time an event is
handled, the state may have moved on: a one-cell wall with overclock starts, finishes and wins within a single frame,
and `sim.cut` is already empty when `cutStart` arrives. Reading live state in a handler once froze the game this way.

The leftover part of a step is passed to the view, which places balls between two positions. Motion is therefore
smooth on a 60, 75 or 144 Hz screen while the rules always run at the same rate.

## Game flow (`src/game`)

| File | Owns |
| --- | --- |
| `game.ts` | Phases, starting and ending levels, slow motion, the click buffer |
| `coach.ts` | The first level's teaching: slow time, a marker on a spot that is safe now, one line at a time |
| `cues.ts` | Which sound and which words go with each event |
| `save.ts` | Progress, settings, best runs and runs in progress |

- **Trying again** (R) skips the card and the camera move, and gives control back in a third of a second.
- **Runs.** Endless and daily runs are stored when the game pauses or loses focus, whenever a wall breaks, and between levels. A lost
  run is removed and its score listed at the moment it is lost, before the result shows. What is stored is
  the list of cuts, not the state: `Sim.replay()` plays them again and arrives at the same moment. If an update of the
  game makes them lead elsewhere, that level starts over. Giving a run up is asked twice, and its points still count.
- **Click buffer.** A click up to 140 ms before the current wall finishes is kept and used when it does.
- **Resuming** holds time almost still for just under half a second, then eases it back in over about as long again. A level whose
  window loses focus before it begins starts paused.

## The simulation (`src/sim`)

**One grid, two arenas.** The arena is a `w × h × d` array of cells: `Open`, `Build` (a wall still growing),
`Wall`, `Fill` (captured) or `Block` (scenery). The flat arena is a volume one cell deep. There is no second rule
set for 3D.

| | Flat | Core (volume) |
| --- | --- | --- |
| Usual size | 32 × 20, varies by level | 18 × 12 × 18, varies by level |
| A cut is | a line in two independent halves | one sheet, spreading from the aim point |
| If a ball touches it | that half breaks, the other goes on | the whole sheet breaks |
| Directions | 2 | 3 |

**A cut.** `plan()` runs a breadth-first search from the aim cell, inside the plane of the cut, and stores the
cells with their distance. Growing is then only a matter of converting the cells whose distance has been reached.
This is why walls flow around obstacles, and it is also what the aim preview draws.

**A capture.** When a half finishes, `flood()` labels every region a ball can reach. Any open cell without a
label is captured. A half that is still growing counts as open ground, as in the 1992 game.

**Balls** move one axis at a time as boxes against the grid, so they can't pass through a wall or stick in a
corner. The speed limit, step length and cell size together keep a ball from crossing a cell in one step.

**Board mechanics** are plain data on a level:

| Field | First met in | Rule |
| --- | --- | --- |
| `blocks` | all | Solid ground that was never open |
| `slick` | Neon Harbor | Balls move twice as fast there |
| `gates` | Mainframe | A firewall on a timer. Lit, it bounces balls and walls grow through it at 40% speed. A ball caught inside may leave |
| `wells` | Event Horizon | Turns every ball towards itself without changing its speed, until its ground is captured |

**Score.** A capture pays for its share of the board, more than twice as much for double the share, times the number
of balls and the multiplier. Captures under 6% leave the multiplier alone. At the end, ground from 5 points above the
goal and a quick finish each add a part of the level's own score. Lives left and seconds left add small fixed amounts.

**Kinds of play.** Campaign levels are written by hand (`SECTORS`). `endlessLevel()` follows the 1992 rules
up to 10 balls (5 in a core). After that balls and walls get faster and lives scarcer.
`dailyLevel()` mixes balls, pickups and obstacles from a seed made of the date, so it is the same for everyone.

**Determinism.** The same level, seed and inputs always give the same game: a fixed step, a seeded generator
(mulberry32), no clock and no `Math.random`. `clone()` copies a game in progress. The bot is built on that: it
tries cuts on clones, runs them forward and keeps the best. The bot plays the title screen, the balance tests and
the end-to-end test.

## Rendering (`src/render`)

`View` owns the renderer, camera, effects and scene. It builds a `Board` (flat) or a `Volume` (core) for a level.

**Order of a frame.** The scene is drawn into a half-float target, so neon can be brighter than white. A
six-level dual-filter bloom reads it (five taps going down, eight coming up). One final pass then does everything
else at once: bloom, colour split, shock ripple, tone curve, desaturation, vignette, scanlines and grain. The
tone curve works on the brightest channel, so strong colours stay coloured instead of turning white.

**Light and ripples without lights.** `Field` is a small texture, two texels per cell, computed on the CPU. Its
colour is light from balls and wall tips, and its alpha is a height that follows a wave equation. The floor, the
walls and the buildings each read it once. Sixteen moving lights cost the graphics card the same as none.

**The city.** Captured cells are divided into lots, and each lot is one instance of a box with its own height,
start time and colours. `regrade()` limits each height by what is behind and beside it on screen, so a building
never hides ground that is still in play.

**Batches.** `Sprites`, `Lines` and `Particles` are each a single draw call. Anything may add to them during a
frame. Icons and glows are shapes computed in the shader, so they need no image files. The only pictures
the game loads are the four sector cards in the menu.

**The core.** Regions that hold balls are drawn as lit boxes and captured space as dark crystal. Each ball has a
ring on the three far walls. While aiming, a dashed line joins each ball to the cut, to show which side it is on
and how far away. The edges nearest the viewer are faint.

Balls in a core are drawn over everything else, so nothing hides one. `pickCell()` turns the pointer into a cell. In a
core it first finds the room under the pointer, then slides the cut
along that room's middle line to where the pointer's ray passes closest. With several rooms, the chosen one is
brighter than the rest.

**Backdrops.** Each sector has its own sky, ground and skyline. The focal object (sun, moon, processor, black
hole) climbs as the player captures more. The sky is drawn last, at the far plane, so that hidden parts of it
are never shaded.

**Speed.** Cost follows the number of pixels, so quality is a budget in megapixels, not a pixel ratio
(`quality.ts`). In Auto, `Governor` counts late frames. During play it only steps down. It steps up in menus, never
straight
back to a setting that already failed, and the result is saved for the next visit. If the cheapest setting is no faster
than the first, something else holds the frame rate down, such as a battery saver, and it goes back to where it began. `warm()` compiles every shader
while a level loads, and the rooms and crystals of a core share one material each: setting up a new material at the
moment of a capture cost up to 40 ms.

**Room for the HUD.** The HUD measures itself in pixels and `fit()` in `space.ts` moves the camera until the arena fits
between its bars. The same file turns a pointer into a cell. Both are pure functions, tested without a browser.

**Losing the graphics card.** Browsers may take the WebGL context away. The game waits, and rebuilds its targets when it
comes back.

**Tall screens.** On a phone held upright, the flat board is turned a quarter so that it fills the height.
`setTurned()` tells the board which way is up, because the building limits depend on it.

## Audio (`src/audio`)

No sound files. `Engine` builds a small mixer and its instruments on any Web Audio context, live or offline. The
offline one is how levels and spectra are measured (`scripts/audio.mjs`).

- **Songs** (`songs.ts`) are data: tempo, chords, and patterns for each part. There is one for each sector.
- **Scheduling.** A timer looks 160 ms ahead and places notes on the audio clock, so a slow frame can't make the
  music stumble.
- **Intensity.** Parts enter in layers 0–3, following progress, time and lives.
- **Mixing.** The kick ducks pads and bass. The snare goes through a cut-off reverb, for the 80s sound.
- **Effects in key.** Captures, locks and pickups play notes of the chord that is sounding, so they fit the music.

## Input (`src/input`)

`Input` reports aim, cut, turn and orbit, and never touches the game directly. The mouse builds on press. Touch
has two forms: a tap (under 0.3 s, or 0.4 s if the finger stays still) builds right under the finger, and holding aims 58 pixels above it, so that the hand doesn't
hide the spot, and builds on release. The arrow keys move an aim cell for playing without a pointer. A gamepad has no
events in browsers, so `poll()` reads it once per frame; it also drives the menus.

## Interface (`src/ui`)

Menus and HUD are DOM elements over the canvas, built with a ten-line helper instead of a framework. They get
real focus, real buttons and sharp text at any resolution. The HUD writes to the page only when a value changes.

The app icon is drawn once, in `public/icon.svg`. The PNGs beside it are made from it, for iPhones, older browsers and
Android installs, so make them again if it changes: `rsvg-convert -w 32 -h 32 public/icon.svg -o public/icon-32.png`, and the
same at 192 and 512. `apple-touch-icon.png` (180) comes from a copy without the `rx="13"`, because iOS rounds the corners itself.

## Saving (`src/game/save.ts`)

One `localStorage` entry with a version number. Reading is defensive: anything missing or malformed gets its
default, so a damaged save can never stop the game from starting.

## Tests and tools

| Command | What it does |
| --- | --- |
| `npm test` | Rules, game flow, framing, saves, levels and songs. A few seconds |
| `npm run balance` | Bots play every level: perfect, careful, careless and timid. Prints a table, and fails if a sector leaves its difficulty band, timid play pays better or late endless levels are lost to the clock. Not part of CI (two minutes on eight cores), so run it after changing rules or levels |
| `npm run e2e` | Builds, then plays with real mouse, keys and touch, and a simulated gamepad, in Chromium |
| `node scripts/firefox.mjs` | Smoke test in Firefox (needs a screen, or `xvfb-run`) |
| `node scripts/perf.mjs` | Through `shot.mjs`: GPU, CPU and frame times for chosen levels and quality |
| `node scripts/audio.mjs` | Through `shot.mjs`: renders songs and effects to WAV and reports loudness |
| `node scripts/shot.mjs` | Runs a scenario on the real GPU and takes pictures |

Adding `?debug` to the address exposes `window.game` and `window.view`, which the scripts use.

`.github/workflows/deploy.yml` runs lint, tests and build on each push to `main` and each pull request, and publishes `main` to GitHub Pages if
they pass. The browser tests run beside it. They report, but don't block, because the runners have no graphics
card.
