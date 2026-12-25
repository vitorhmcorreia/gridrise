# Backlog

Known weaknesses first, then ideas. Within each list, the most valuable is on top.

## Needs a person or a device
These could not be checked by a machine. Everything here is an open question, not a known fault.
- **Listen to it.** Music and effects were balanced by measurement (loudness, spectrum), never by ear.
- **Play it as a newcomer.** Difficulty was tuned with bots, which aim faster than people and never get flustered.
- **Play far into an endless core.** The careful bot wins nearly all late ones, up to level 30, and the careless one none.
- **Real phones and tablets.** Touch, speed and heat were only emulated.
- **A real gamepad.** Tested with a simulated one only.
- **Safari.** Only Chromium and Firefox were run.
- **A strong graphics card and a 120 Hz or faster screen.** Only an Intel UHD 620 was measured.

## Improvements
- **Firewalls and wells that bite harder.** Measured with bots, slick lanes add about one broken wall per game (5.3 against
  4.4). Firewalls change nothing on average, and wells make a level easier (7.7 against 9.5), because balls gather around
  them. (That sector's average also includes one level with a firewall and one with slick lanes.) They change how a level plays, but not yet how tense it is.
- **Flat endless level 24.** The careful bot still loses 2 of 4 games to the clock there. The other flat levels tried, up to 30,
  lose at most one. The balance run doesn't play level 24: add it to `endless-flat-b.balance.ts` when tuning this.
- **Remappable keys and buttons.**
- **High contrast.** A setting that darkens the backdrop and thickens balls and walls.
- **Watching replays.** `Sim.replay()` already rebuilds a game from its cuts. Missing: keeping the best ones, a screen to
  watch them, and racing against one.
- **Online scores.** Needs a server, and replays to check that a score is real.
- **Translations.** English only. Most text is in `src/ui/text.ts` and `src/ui/ui.ts`, but `coach.ts`, `cues.ts` and `game.ts` in
  `src/game`, and `src/main.ts`, hold some too.
- **Offline play.** Add a service worker, so that the installed app starts without a network.
- **Blocks in cores.** Blocks are flat rectangles today, so the simulation needs a third dimension for them. Rooms would no
  longer be boxes, so drawing them needs work too.
- **Level editor.** Levels are plain data and could be shared as a link.
- **Smaller download.** three.js is most of the script. A trimmed build could save about half.
