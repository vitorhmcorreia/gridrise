# Backlog

Known weaknesses first, then ideas. Within each list, the most valuable is on top.

## Needs a person or a device
These could not be checked by a machine. Everything here is an open question, not a known fault.
- **Listen to it.** Music and effects were balanced by measurement (loudness, spectrum), never by ear.
- **Play it as a newcomer.** Difficulty was tuned with bots, which aim faster than people and never get flustered.
- **Real phones and tablets.** Touch, speed and heat were only emulated.
- **Safari.** Only Chromium and Firefox were run.
- **A strong graphics card and a 120 Hz or faster screen.** Only an Intel UHD 620 was measured.

## Improvements
- **Gamepad support.** Stick to aim, shoulder buttons to turn.
- **Endless saves.** Closing the page ends a run. Store the run after each level.
- **Replays.** The simulation is deterministic, so a list of inputs is a full replay. Also the base for ghosts.
- **Online scores.** Needs a server, and replays to check that a score is real.
- **Translations.** Text is in `src/ui/text.ts` and `src/ui/ui.ts`, in English only.
- **Offline play.** Add a service worker, so that the installed app starts without a network.
- **Blocks in cores.** The simulation allows them. Rooms would no longer be boxes, so drawing them needs work.
- **Level editor.** Levels are plain data and could be shared as a link.
- **Smaller download.** three.js is most of the script. A trimmed build could save about half.
