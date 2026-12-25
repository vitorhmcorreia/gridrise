# GRIDRISE

**Cut the grid. Raise the city.** A 3D take on JezzBall (1992) with a synthwave look and a soundtrack made
entirely in code. It runs in the browser, on desktop and phones.

**[Play it here](https://vitorhmcorreia.github.io/gridrise/)**, sound on.

![A sunset-coloured grid with a neon city rising on the captured side](docs/img/play.jpg)

## How to play

Balls bounce around a grid. Build walls to fence them in. Ground with no ball on it turns into city. Raise
enough of it, usually 75%, before the clock or your lives run out.

- A wall grows both ways from where you click. If a ball touches a half before it locks, that half breaks and you
  lose a life. The other half can still make it.
- A capture of 6% or more raises your multiplier, up to ×5, and bigger ones raise it faster. A broken wall resets it.
- The level ends the moment you reach the goal, and ground well above it pays a bonus. Save your biggest cut for last.

| | Mouse and keyboard | Touch | Gamepad |
| --- | --- | --- | --- |
| Aim | Mouse, or arrow keys | Hold and drag | Left stick |
| Build a wall | Click, or Enter | Tap, or let go after aiming | A |
| Turn the wall | Right-click or Space | TURN, or tap with a second finger | B, X or Y |
| Look around a core | Scroll, or A and D | Arrows | Shoulder buttons |
| Pause | Esc | Pause button | Start |
| Try again, mute | R, M | In the pause menu (mute is under Settings) | In the pause menu (mute is under Settings) |

## What's in it

- **Campaign:** 24 levels in 4 sectors, each with its own world and song. Three medals per level.
- **A board that fights back:** wet lanes where balls race, firewalls that switch on and off, and gravity wells that
  bend every path until you capture them.
- **Six kinds of ball:** one speeds up, one vanishes, one hunts your walls, one splits in two.
- **Core breaches:** the same rules inside a 3D volume, where a cut is a whole plane. Point at a room to cut it.
- **Daily run:** everything mixed, the same levels for everyone, new each day.
- **Endless:** the 1992 rules, one more ball each level, then more speed. Also in three dimensions. Leave whenever you like: a run
  continues from the exact moment you left it.
- **Pickups:** freeze, overclock, shield, life and data. Capture the ground under them to take them.
- **Quality that adapts** to your machine, aiming for 60 frames per second. Game speed, shake, flashes and
  scanlines can be turned down in the settings.

| | |
| --- | --- |
| ![A 3D core in the harbor sector](docs/img/core.jpg) | ![A gravity well in the black hole sector](docs/img/horizon.jpg) |
| ![Firewalls in the mainframe sector](docs/img/mainframe.jpg) | ![Results after a level, with the finished city](docs/img/result.jpg) |

On an upright phone the board turns to fill the screen:

<img src="docs/img/phone.jpg" width="260" alt="The game on an upright phone">

## Run it yourself

Needs Node 22.13 or a later 22, 24, or 26 and newer.

```sh
npm install
npm run dev        # development server
npm run build      # type check and build into dist/
npm test           # rules, game flow, saves, levels, songs
npm run balance    # bots play every level and print a table
npm run e2e        # plays the built game in a real browser (npx playwright install chromium, once)
```

The result in `dist/` is static files. Put them on any web server.

## Documentation

- [Architecture](docs/ARCHITECTURE.md): how it is built, part by part
- [Decisions](DECISIONS.md): what was chosen, why, and what else was considered
- [Backlog](docs/BACKLOG.md): known weaknesses and ideas, in order

## What it learned from

Three examples were studied before building.

- **JezzBall** (Dima Pavlovsky, published by Microsoft in 1992): the rules. Two halves that live or die
  alone, as many lives as balls, 75% to clear, and a bonus that rewards one greedy last cut. Sources:
  [Wikipedia](https://en.wikipedia.org/wiki/JezzBall) and a
  [browser remake](https://winterdust.itch.io/jezzball-classic).
- **Geometry Wars** (Bizarre Creations): how a screen full of neon stays readable. Each enemy has its own shape
  and colour, and the grid reacts as a second layer. Its makers also tried full 3D and dropped it. Source:
  [The Color and the Shape](https://www.gamedeveloper.com/game-platforms/the-color-and-the-shape-bizarre-creations-on-i-geowars-i-sensible-aesthetic).
- **Neon WebGL work today:** [Cosmic Bounce](https://cosmicbounce.netlify.app/), for what a warped grid adds and
  where it gets lost without a focal point, and Codrops'
  [Sixty Frames for the Record](https://tympanus.net/codrops/?p=119712), for spending pixels wisely.

## Credits and licence

Code, art, levels and music: [MIT](LICENSE). Built with [three.js](https://threejs.org) (MIT). Fonts:
[Chakra Petch](https://fonts.google.com/specimen/Chakra+Petch) and
[Share Tech Mono](https://fonts.google.com/specimen/Share+Tech+Mono) (SIL Open Font License).

GRIDRISE is an independent project. It is not connected to Microsoft or the makers of JezzBall.
