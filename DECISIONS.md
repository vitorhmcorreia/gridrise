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
slower balls and faster walls. They also had an extra life at first; since D25 lives are set by hand.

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
are the ones that are felt. How it moves was changed in D24. *Considered:* detecting the graphics card by name (lists
go stale, and heat or battery change the answer).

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

## D19. Each sector changes the board, not only the balls (2026-12-25)
A review of the first draft found that 24 levels felt like one level with other colours. Each sector now has one
idea of its own: shapes in Sunset Strip, fast lanes in Neon Harbor, timed firewalls in Mainframe, gravity wells in Event
Horizon. No finished wall is ever harmed by them, so the one skill of the game, judging when a line is safe, stays
the same and gets new questions. *Considered:* more ball types (six is already a lot to remember) and mechanics that
move walls (they would break the promise that a finished wall is safe). Firewalls
were given a hold on growing walls in D27.

## D20. Score pays for nerve (2026-12-25)
In the first draft, shaving thin slivers off the edge raised the multiplier safely and beat bold play. Now a capture
pays more than in proportion to its size, small ones don't raise the multiplier, and the main end bonuses are a share of the
level's own score (lives and seconds left add small fixed amounts). A timid bot checks this: bold play has to earn more on average in every sector. *Considered:* a minimum
size for walls (it forbids a move that is sometimes needed).

## D21. The first level teaches by being played (2026-12-25)
A card of instructions before the first wall went unread. Now time runs at a third of its speed, a marker shows a spot
that is safe at that moment, and one short line asks for one thing. Later ideas still get a card, once, when they first
appear. *Considered:* a separate tutorial (skipped by most, and it delays the game).

## D22. Runs are kept between visits (2026-12-25)
Endless and daily runs are stored at the start of each level. This lets a player repeat a level by closing the page.
*Replaced by D26.* That was accepted: scores are local, so the only person fooled is the one doing it, while losing a long run to a phone
call punishes everyone. The five best runs are listed. *Considered:* saving mid-level (the whole simulation could be
stored, but coming back into the middle of a dodge is no fun).

## D23. A tap builds where the finger is (2026-12-25)
Aiming above the finger is right for holding, and wrong for tapping: the wall appeared 58 pixels from where people
touched. A touch shorter than 300 ms now builds in place, and the offset only grows in after that. *Considered:* a setting
(nobody would find it).

## D24. Quality rises only in menus (2026-12-25)
Replaces how Auto moved in D8. It used to try higher settings during play and fall back, which showed as stutter every
few seconds. Now play only lowers it, a setting that failed is off limits for a while (the limit fades slowly, in menus only), and the
result is remembered. One exception: when lowering it doesn't help at all, something else holds the frame rate down, and it goes
back to where it began. On the
reference laptop, 95% of frames took about 17 ms or less in a 1080p window, in each of the five levels measured last. The
3D picture is drawn at about 1400 × 790 there and scaled up. Single slow frames of 20 to 35 ms still happen.

## D25. Difficulty has a target for each sector (2026-12-25)
A careless bot should win about 60 to 95% of the first sector's levels, then 40 to 75%, 20 to 60% and 12 to 50%. The
balance run fails outside those bands, so a change to one rule can't quietly bend the whole campaign, as long as someone runs
it: it is too slow for every push, so it isn't part of CI. Lives and clock are set
by hand for each level, instead of following the number of balls. *Limits:* the bands describe a bot. What they mean for
people is still to be found out (see the backlog).

## D26. A run continues from the exact moment it was left (2026-12-25)
Replaces the part of D22 that restarted the level. A second review showed that anyone about to lose could quit and get the
level back with full lives, which made the list of best runs worthless. The run now stores its cuts and rebuilds the
game from them. It is fair to someone who was interrupted and useless to someone who wants to escape. *Considered:*
restarting the level with the lives and time that were left (a phone call then costs all the ground already won) and
storing the whole state (more to store, more to validate, and it breaks with every change of a field). The daily run may still be
tried again, so the copied result says which try it was. *Corrected the same day:* a lost run used to be removed only when the
result showed, about a second later, and closing the page in that second brought it back. Now it ends at the moment it is lost.

## D27. A lit firewall slows the walls that cross it (2026-12-25)
At first walls ignored firewalls, and measurements showed that players could too: careless bots won as often with them as
without. Growing through a lit one now takes two and a half times as long, so the timer is something to plan around.
*Considered:* lit firewalls that break walls (one more way to lose a life that isn't a ball, against the core rule).

## D28. The clock allows about five seconds per cut (2026-12-25)
The first clocks were many times longer than any level needed. From the second sector they are shorter, with a floor: the
balance run fails if a level gives less than 4.5 seconds for each cut that a careful player makes. The number is an
estimate of a person's pace, not a measurement (see the backlog).

## D29. The GitHub repo is called gridrise, the local folder stays jezzball3d (2026-12-25)
The repo now carries the game's name, and so does its address on GitHub Pages. The old repo address redirects, but the old
Pages address does not. That was accepted because the game had been public for only a few hours. Saved
progress survives, since browsers keep it per host and not per path. The folder keeps its name because the tools around it
(session history, shared notes) find the project by its path. *Considered:* renaming the folder too (it can be done, but it
means moving that history by hand, for no gain to the game).

## D30. Late endless levels get faster, not fuller (2026-12-25)
Endless added balls up to 12 (7 in cores) and then sped up only the balls. Late levels had almost no safe gaps left, and careful
bots mostly lost to the clock. In cores, 7 balls were too many even before they sped up. Now the number stops at 10 (5 in
cores), and walls speed up with the balls. For walls in a core that bonus counts double: a wall there is a whole sheet, and
core balls also gain a little speed at every level up to 15. Careful bots, 12 games for each level and rule:

| Level | Won, before | Won, now | Seconds waiting per game, before | Now |
| --- | --- | --- | --- | --- |
| Flat 14 | 6 | 11 | 154 | 67 |
| Flat 20 | 0 | 5 | 201 | 71 |
| Core 12 | 8 | 12 | 146 | 24 |
| Core 16 | 2 | 12 | 202 | 25 |

The balance run fails if, at a level it plays, the clock beats careful play more than once in four games or the perfect bot loses.
*Limits:* these are bots, and on flat levels waiting is still over 90% of a careful game: it is shorter, not gone. Flat level 24
still loses two of four games to the clock (see the backlog). The careful bot wins nearly every late core and the careless one
none. A run saved in the middle of a level that changed usually starts that level over; if its cuts still capture as much, it
goes on under the new rules. *Considered:* a longer clock (more waiting), a shorter one (the same loss, sooner), and faster walls
with 12 balls (roughly 1.5 to 2.5 times as long on flat levels, in five games per level). *Corrected the same day:* the first text
gave the old share of waiting without the new one, and said that a saved level always starts over.

## D31. Google Search Console, by a tag in the page (2026-12-27)
The owner asked to add the game to Search Console, which shows whether it is on Google and whether people find it there.
`index.html` carries Google's verification tag.
It runs nothing and sends nothing; it has to stay, or Google drops the verification. *Considered:* verifying the whole domain
(not possible, `github.io` is not ours), and a sitemap (no use for a site of one page).
