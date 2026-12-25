# GRIDRISE

**Cut the grid. Raise the city.** A 3D take on JezzBall (1992) with a synthwave look and a soundtrack made
entirely in code. It runs in the browser, on desktop and phones.

**[Play it here](https://vitorhmcorreia.github.io/jezzball3d/)**, sound on.

![A sunset-coloured grid with a neon city rising on the captured side](docs/img/play.jpg)

## How to play

Balls bounce around a grid. Build walls to fence them in. Ground with no ball on it turns into city. Raise 75%
before the clock or your lives run out.

- A wall grows both ways from where you click. If a ball touches a half before it locks, that half breaks and you
  lose a life. The other half can still make it.
- Each capture without a break raises your multiplier, up to ×5.
- The level ends the moment you pass 75%, and everything above 80% pays a bonus. Save your biggest cut for last.

| | Mouse and keyboard | Touch |
| --- | --- | --- |
| Build a wall | Click | Drag to aim, let go |
| Turn the wall | Right-click or Space | TURN, or tap with a second finger |
| Look around a core | Scroll, or A and D | Arrows |
| Without a mouse | Arrow keys and Enter | |
| Pause, restart, mute | Esc, R, M | Pause button |

## What's in it

- **Campaign:** 24 levels in 4 sectors, each with its own world and song. Three medals per level.
- **Six kinds of ball:** one speeds up, one vanishes, one hunts your walls, one splits in two.
- **Core breaches:** the same rules inside a 3D volume, where a cut is a whole plane. Point at a room to cut it.
- **Daily run:** everything mixed, the same levels for everyone, new each day.
- **Endless:** the 1992 rules, one more ball each level. Also in three dimensions.
- **Pickups:** freeze, overclock, shield, life and data. Capture the ground under them to take them.
- **Quality that adapts** to your machine, aiming for 60 frames per second.

| | |
| --- | --- |
| ![A 3D core in the harbor sector](docs/img/core.jpg) | ![The black hole sector with many balls](docs/img/horizon.jpg) |
| ![Results after a level](docs/img/result.jpg) | ![The board turned for an upright phone](docs/img/phone.jpg) |

## Run it yourself

Needs Node 22 or newer.

```sh
npm install
npm run dev        # development server
npm run build      # type check and build into dist/
npm test           # rules, saves, levels, songs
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
