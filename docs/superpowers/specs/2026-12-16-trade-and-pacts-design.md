# Trade and pacts between rivals: design

Approved 2026-12-16 (option A: on normal, rivals may make a pact against the
player; on easy never). New campaigns on easy and normal; Hard and saved
campaigns keep their rules. Three more nations were approved with it and come
next, on their own.

## Why

Peace only stopped the fighting, and rivals only ever fought each other. Trade
gives a reason to keep a peace, and pacts make being far ahead more
interesting, with diplomacy as the answer.

## Trade

- The player opens a route with a rival it is allied or at peace with: one at
  a time, free to close.
- It pays each side 10 a turn, plus 10 for each rare good only the other has
  (and its age can use), 30% more for each age reached.
- On normal a rival refuses a player whose score is 1.5 times its own.
- It closes when the peace or the alliance does.
- Not included: buying provinces (a way to win without fighting) and trading
  cards (only the player has them).

## Pacts

- At the start of a round, two neighbouring rivals that both border one much
  stronger power make a pact against it: 1.5 times as strong as either, or 2.5
  times if it is the player. A rival is in one at most.
- They do not attack or fear each other, and want that power's provinces more.
  They do not fight battles together.
- It lasts five rounds, then until that power is no longer stronger than both,
  or borders neither. It ends at once if that power falls.
- A rival at peace or allied with the player is in none: making either breaks
  its pact.
- None is made against the player on easy, nor before the breathing period is
  over on normal. The cap on attacks on the player a round still holds.

## Approaches

- **A. Pacts against the player on normal only** (picked).
- **B. Never against the player:** gentler, but pacts would matter little.

## How (builder's calls)

- `CampaignSetup.trade` and `.pacts` switch them on; `Campaign.routes` and
  `.pacts` are empty without them. Save version 14.
- A route's pay is part of income.

## Changed from the proposal, by simulation

- One route, not two, but growing with the ages. Flat pay was 2.5% of income,
  too little to notice; two growing routes won 80% on normal.
- A pact against the player needs 2.5 times the strength, not 1.5, which cost a
  player who never makes peace 10 wins in 100.

## Checked by simulation (5 rivals, 40 turns, cards played)

tests/campaignTradePlayer.ts makes peace and trades.

| Won | Neither | Pacts, no diplomacy | Peace only | Peace, trade and pacts |
|---|---|---|---|---|
| Easy (480 campaigns) | 444 | 448 | 430 | 443 |
| Normal (960 campaigns) | 608 | 595 | 736 | 761 |

Peace, which was there before, is worth far more on normal than trade.
