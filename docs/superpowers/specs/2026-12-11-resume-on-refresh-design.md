# Resume on refresh (short design)

**Status:** approved in conversation, 2026-12-11. A small change.

## Intent

A page refresh drops the player on the start screen, even in the middle of
a game. A battle they are fighting is lost back to their last saved game.
After a refresh, the player should be back where they were.

## Behaviour

- **Single battle (match).** The game saves itself every 30 s and when the
  page is hidden or unloaded (`pagehide`, or `visibilitychange` to hidden).
  After a refresh it reopens at that moment.
- **Campaign map.** A refresh reopens the campaign from its slot. The
  campaign already saves itself where it stops for the player.
- **Campaign battle.** The battle saves itself the same way, with the
  campaign, and a refresh reopens the battle.
- **Where the resume save is kept.** It lives in the tab's `sessionStorage`,
  apart from the player's own save slots in `localStorage`. A refresh keeps
  it. A new visit does not, and lands on the start screen, where Continue
  works as today.
- **When it is cleared.** Quitting to the menu clears it, and so does a game
  that has ended (a decided match, or a campaign that is over).
- **Dev links.** URL dev links (`?demo`, `?battle`, `?campaign`) ignore the
  resume save and do not write one. A dev scenario has no AI, so reopening
  it as an ordinary game would be wrong.

## Approaches

- **Per-tab resume in `sessionStorage` (chosen).** A refresh resumes; a
  fresh visit starts at the menu.
- **Always jump back into the last game, from `localStorage`.** Rejected: a
  player opening the game to start something new would land in an old battle.
- **Autosave into the player's own match slot.** Rejected: it would overwrite
  a save the player made on purpose.

## Left to the builder

- The module shape. The suggestion is `src/ui/resume.ts`, holding the
  record, read/write/clear, and the choice of what to open.
- Storage failures (full or blocked) are swallowed silently. A resume save
  is a convenience, never an error shown to the player.
