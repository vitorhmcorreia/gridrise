# Decisions

What was decided, why, and what else was considered. Newest last. A decision that is replaced keeps its entry and
gets a pointer to the new one.

## D1. An original name and look, with the 1992 rules (2026-12-25)
The game is called GRIDRISE and credits JezzBall as its inspiration. Rules can be reused, but names and artwork
belong to someone. The name says what the player does: cut the grid, raise the city. *Considered:* JezzBall 3D
(another company's name), Cut Light (already a game). One web search found no game called Gridrise. That is not a
trademark check.

## D2. Two modes: flat arena in a 3D world, and a true volume (2026-12-25)
The owner asked for both. The flat arena carries the campaign, because the pleasure of JezzBall is judging a line
at a glance. The volume is the last level of each sector and has its own endless mode. The makers of *Geometry
Wars* tried full 3D and went back, because it lost the charm (see README, research), so 3D here is a change of
pace and not the main dish.

## D3. One simulation for both modes (2026-12-25)
The flat arena is a volume one cell deep. One set of rules means one set of tests and one bot. *Considered:* a
separate 2D simulation. It would be slightly faster, but every rule would exist twice.

## D4. A pure, deterministic simulation with fixed steps (2026-12-25)
The rules run at 120 steps per second with a seeded generator and no access to screen, clock or sound. This makes
the game testable without a browser, lets a bot look ahead by copying the game, and leaves the door open for
replays and daily challenges. *Considered:* a physics library. Balls that bounce off a grid at 45° don't need one,
and it would cost determinism and size.

## D5. In a volume the cut is one sheet, not two halves (2026-12-25)
In the flat game each half lives or dies alone. In a volume, half-finished sheets would leave L-shaped rooms that
nobody can read on a flat screen. With whole sheets every room stays a box. It is also harsher, so cores have
slower balls, faster walls and an extra life.

## D6. three.js with our own shaders and effects chain (2026-12-25)
three.js gives cameras, matrices, instancing and context handling. Everything seen on screen is custom: the
library's standard materials and effect passes look like its demos and cost more. *Considered:* raw WebGL 2 (more
code for no visible gain), Babylon.js (heavier), WebGPU (not everywhere yet).

## D7. Light and ripples from a CPU texture (2026-12-25)
See "Light and ripples without lights" in the architecture. *Considered:* real point lights (cost grows with each
ball, on every pixel) and a GPU simulation (extra passes for a 64 × 40 texture that the CPU fills in well under a
millisecond).

## D8. Quality is a pixel budget, adjusted automatically (2026-12-25)
The target machine has an Intel UHD 620, where time goes with the number of pixels. A megapixel budget costs the
same on a 1080p laptop and a 4K screen, which a pixel ratio doesn't. Auto mode judges the slow frames, since those
are the ones that are felt. *Considered:* detecting the graphics card by name (lists go stale, and heat or battery
change the answer).

## D9. Buildings may never hide ground that is in play (2026-12-25)
Early pictures showed towers covering balls behind them. Heights are now limited by what each building could hide.
*Considered:* transparent buildings (muddy, and slow on this hardware) and a camera straight above (safe, but it
throws away the 3D).

## D10. All sound is synthesized (2026-12-25)
The owner chose this. It means no licences, no downloads, and music that can react: layers follow the state of the
level, and effects play notes from the current chord. The price is that instruments are simpler than samples.

## D11. DOM for menus, without a framework (2026-12-25)
Text stays sharp when the 3D resolution drops, and focus, keyboard and screen readers work. There are about ten
screens, so a framework would weigh more than it saves. *Considered:* drawing the interface in WebGL.

## D12. Shape as well as colour (2026-12-25)
Every ball type has its own silhouette and movement, and every pickup its own icon, so nothing depends on telling
colours apart. The two halves of a wall are pink and cyan, which differ in brightness too.

## D13. Bots measure the balance (2026-12-25)
Three bots play every level: perfect, careful and careless. A level must be winnable by the perfect one. The other
two show where the difficulty jumps. This caught a real fault: with a ball added per level, endless cores ran out
of time at level 8 even in careful hands, so there a ball is added every second level. *Limits:* bots aim much
faster than people, so the clock is barely tested, and only people can say if a level is fun.

## D14. Turn the board on tall screens (2026-12-25)
A wide board on an upright phone was a strip a quarter of the height. Turned, it more than doubles in area.
*Considered:* asking the player to turn the phone (annoying, and often ignored).

## D15. Browser tests report but don't block a release (2026-12-25)
GitHub's machines have no graphics card, so the game runs at a few frames per second there. Lint, unit tests and
build must pass before a deploy. The browser runs are for reading.

## D16. In a core, a cut slides along the middle of the room being pointed at (2026-12-25)
A pointer gives two numbers and a place in a volume needs three. At first the cut followed the middle line of the
whole cube. Once part of the cube was captured, that line ran through dead ground: a bot that aimed by pointing
missed on 8 of 8 cuts. Now the room under the pointer lights up and the cut follows that room's own middle line:
27 of 27 landed as meant. Every aim is a cut that can be made. *Considered:* pointing at the grid on the far walls
(a third of the picture then gives no answer) and a separate depth control (one more thing to hold in mind while
balls move).

## D17. A daily run with everything in it (2026-12-25)
The campaign ends and endless mode keeps strictly to the 1992 rules, so nothing gave a reason to return tomorrow.
The daily run mixes all ball types, pickups and obstacles from a seed made of the date, so everyone gets the same
levels with no server. Tries are unlimited, because a limit kept in the browser is easily avoided and only annoys
honest players. Scores are compared by copying a line of text. *Considered:* online scores (a server to run and
cheating to fight).

## D18. A finished level always ends in light (2026-12-25)
Winning is when the game should look best. The board becomes a lit skyline and a core becomes one lit block, even
the part that was not captured. The percentage tells the exact result, so the picture is free to celebrate.
