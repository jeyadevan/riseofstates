# Free land and a turn limit: design

Approved 2026-12-15 (option A; Hard unchanged).

## Why

On easy and normal the player is surrounded by enemies from turn 1 and the
campaign has no end but conquest. Free land gives safe early growth; a turn
limit with a score gives an end to aim for.

## What the player gets (easy and normal)

- **Free land.** Each power starts with 3 provinces (its capital and two
  more). The rest of the map, about half, belongs to no one. A small local
  militia guards each free province. It never attacks, has no forts, and
  stays in the starting age.
- **Taking it** uses the normal attack, the player's one a turn. Free land
  has no diplomacy, no spy missions and no spying.
- **Rivals** expand into free land by the same rules. They leave the player
  alone for the first 10 turns (12 on easy): simulated campaigns on normal
  lost their capital by turn 9 in 5 of 16 when it was 5.
- **Turn limit.** 40 turns, shown as "Turn 12 of 40". The start screen offers
  "40 turns" or "No limit".
- **Score.** 10 for a province, 15 with a rare good, 30 for a capital, 5 for
  each age reached. After the last turn the highest score wins; the player
  wins ties. Every power's score shows from the top bar.
- Defeating every rival still wins, and losing the capital still loses.

**Hard** has neither, and saved campaigns keep the rules they began with.

## Approaches

- **A. Same map, smaller starts** (picked): room to grow, readable map.
- **B. Bigger map:** rivals still touch from turn 1, and the map crowds.
- **C. Capital only:** one lost battle could end the game.

## How (builder's calls)

- `CampaignSetup` gains optional `realm` (provinces each power starts with)
  and `turns` (the last turn). Absent means the old rules, so Hard and old
  saves need no special case. `campaignSetupFrom` sets them.
- Free land belongs to one extra `Power` at the end of `powers`, with
  `free: true`, `alive: false` and no capital. It takes no turn, never counts
  as a survivor, and the battle code needs no new case.
- Free land is no enemy for alliances, threats, help or ambushes.
- The save version becomes 9, so an older build refuses these campaigns.

## Build order

1. World, setup and save: generation, militia, version 9.
2. Rules, battles, AI: refusals, wording, neighbours, AI expansion.
3. Score and the last turn.
4. Screens: start choices, map colour, panel, top bar, standings, end card.
5. Balance: whole simulated campaigns on the settings the player gets.

## Review focus

1. Hard and version 8 saves play exactly as before.
2. Militia never attacks, ambushes, withdraws next door or counts as alive.
3. A battle in the last turn is settled before the score is.
4. Free land next door does not make a power "a neighbour" in diplomacy.
5. The player eliminated in the last turn sees the capital text, not a score.
