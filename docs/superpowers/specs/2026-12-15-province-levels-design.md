# Skip-turn bonus and province levels: design

Approved 2026-12-15 (option A: levels alongside forts; the bonus for the
player only; Hard unchanged).

## Why

Holding back an attack should be a choice, not a wasted turn, and Treasury
piles up from the middle of a campaign with nothing to spend it on
(simulated: about 1,000 unspent from turn 20).

## What the player gets (easy and normal)

- **Skip-turn bonus.** Ending a turn without attacking pays 15% of the
  turn's income, 30% the second turn running, 45% from the third on. An
  attack or a spy mission resets it; defending or spying on a province does
  not. The top bar shows the amount before the turn ends. Rivals get none.
- **Province levels.** Every province starts at level 1. Raising it costs
  120, 240, then 360 Treasury, up to level 4, once a turn for each province.
  A level adds 50% of the province's level 1 income, 15% to its defence and
  3 to the score.
- In a fought battle the defender of a higher province has more farms,
  workers and supplies.
- A province that changes hands drops one level.
- Rivals build up too.

Forts are unchanged. **Hard** and campaigns already saved keep their rules.

## Approaches

- **A. Levels alongside forts** (picked): levels for income, forts for defence.
- **B. Levels replace forts:** simpler panel, but changes fort battles.
- **C. Provinces grow by themselves:** no decision, nothing to spend on.

## How (builder's calls)

- `CampaignSetup.growth` switches both on; absent means neither.
- `Province.built` counts the raises (0 to 3; the level shown is one more),
  because `Province.level` already means ordinary, rare site or capital.
- The save version becomes 10.
- A rival builds one province a turn, before it recruits, when the level
  costs at most half of what it has to spend (`AI_BUILD_SHARE`).

## Checked by simulation (24 campaigns each, 5 rivals, 40 turns)

| Player | Before | After |
|---|---|---|
| Easy, played by the AI's rules | won 21 | won 21 |
| Normal, played by the AI's rules | won 11, capital lost 5 | won 12, capital lost 3 |
| Builds up every turn, never attacks (easy, normal) | won 0 | won 0 |

## Review focus

1. Hard, and free-land campaigns saved at version 9, play as before.
2. A fought attack, an auto-resolved one and a surrender all reset the bonus.
3. Free land, rescues and spy missions keep their battle set-up.
4. Never attacking does not win.
