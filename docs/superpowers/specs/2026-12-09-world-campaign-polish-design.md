# World Campaign: polish and balance (design)

Status: approved 2026-12-09. Step 9 of the World Campaign build order (steps 1–8 done; step 8 was peace and tribute).

## Intent

Steps 7 (enemy spies) and 8 (peace and tribute) added two systems with untried numbers and a list of known rough edges. The user picked a polish and balance pass before the next feature, so they do not pile up.

## What was measured (2026-12-09)

- **Fought spy defence:** the battle AI playing the defender never catches a spy. The city's defences fall in about 2–3 minutes, and the city is taken at about 3–4 minutes, whatever the garrison (only 16 soldiers held to 20:00). The pace comes from the spies' 15-second rest between actions (`SPY_MISSION_COOLDOWN`), with five spies.
- **Peace, over 72 scripted campaigns:** losing powers offer peace regularly, AI breaks are occasional, and tribute adds up to a useful income. No change needed.
- **Easy:** no enemy spy missions happen (starting provinces sit just below easy's odds). Kept as it is.

## Approaches (for the spy pace)

- **A. Slow the spies: a longer rest between actions (chosen by the user).** Against a defender who does nothing, the city should fall in about 8–10 minutes, leaving time to group soldiers and hunt the spies. The rest first applied to the player's own spy missions too. The final review measured that this left them unable to take an AI city in 20:00, so the user chose separate rests: a spy on a side the AI plays rests 90 s; the player's own spy rests 15 s, as before.
- B. Leave it, and the user play-tests first.
- C. Let the city see spies close by (changes the approved rule that only soldiers see them).

## Goals

1. **Spy pace:** a new `SPY_RAID_COOLDOWN` (90 s) for a spy on a side the AI plays, where `SPY_MISSION_COOLDOWN` (15 s) was (first guess about 45 s), so that against a passive defender of `{ light: 6, ranged: 4 }`, the city's defences fall no sooner than 8 minutes and the AI still takes the city within 20:00. The value is tuned by measurement (my call: the smallest round number that meets both).
2. **The defender's end-of-battle text** reads from the defender's side, plural: "Every spy is caught and their hideout destroyed." and "{place} still stands. The spies ran out of time." (today: "The spy is caught…", "The spy ran out of time.").
3. **The bomb note** is accurate: "Then click an enemy building: {fuse} s later the bomb takes 40% of its full strength; a city brought to nothing loses its defences. Free." (today it says a third bomb destroys any building, which is wrong for a city and for a damaged building).
4. **Plurals** in the spy mission's progress line: "1 bomb went off", "1 soldier turned" (both sides).
5. **The turn report after answering an offer** shows "Peace made." or "Declined." in place of the buttons (today the buttons just vanish, and the confirmation is behind the report's backdrop).
6. **Missing tests:** a whole break cycle through the turn order (an AI announces a break, the player's turn is still at peace, war resumes at the AI's next turn and it may attack); the final war ending treaties through the turn order, not only by calling `checkFinalWar`.

## Non-goals

- Peace numbers, spy odds and easy's lack of enemy spies: measured, kept.
- `STORM_AT` (turned soldiers storm the city at 12): rarely reached, harmless; kept.
- New features.

## Left to the builder

The exact cooldown value (by measurement), and the exact test shapes.
