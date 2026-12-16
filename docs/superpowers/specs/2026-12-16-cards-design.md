# Cards: design

Approved 2026-12-16 (option A: only the player has cards). New campaigns on
easy and normal; Hard and saved campaigns keep their rules.

## Why

A small reward for attacking that makes a single turn exciting, where regions
and wonders pay off slowly.

## What the player gets

- A card the first time it takes a province with a rare good, a capital, or the
  last province of a whole region. Each place pays once; the provinces it
  starts with never do.
- Two random cards are offered and one is kept. The hand holds five; a full
  hand gives one up for the new one, or passes.
- One card a turn, free.

| Card | What it does |
|---|---|
| Forced March | a second attack (or spy mission) this turn, after the first |
| Call to Arms | 4 soldiers join one of your provinces, ready now |
| Sappers | a rival's province next to yours loses all its forts |
| Supply Train | 6 supply wagons for one province's next attack |
| Master Builders | a province gains a level |
| Full Coffers | half a turn's income |
| Gathering of Scholars | the next age costs 30% less this turn |
| Sworn Truce | a rival makes no move against you for 3 turns, unless you attack it |

## Approaches

- **A. Only the player** (picked): no surprises from rivals, and it favours the
  player.
- **B. Rivals too:** difficulty stays closer, but a rival attacking twice or
  stripping forts may feel unfair.

## How (builder's calls)

- `CampaignSetup.cards` switches them on; `Campaign.cards` is null without them.
  Save version 13.
- An offer is drawn from the campaign's own random state when it is earned and
  is saved with it, so a reload shows the same two.
- A turn with a Forced March is not a turn without an attack: no bonus is paid.
- A truce also stops ambushes on convoys. Attacking the rival, sending a spy to
  overthrow it, or sending Sappers ends it; spying to see its garrison does not.
- The proposal had 6 soldiers, a whole turn's income and all cards equally
  likely. That won 71% on normal, so the first two were cut and Forced March and
  Call to Arms, worth the most, are drawn a third as often as the others.

## Checked by simulation (5 rivals, 40 turns)

The player's turns follow the AI's rules, and tests/campaignCardPlayer.ts plays
the cards. About 11 are played in a campaign.

| | Without cards | With cards |
|---|---|---|
| Easy (480 campaigns) | won 435, capital lost 2 | won 433, capital lost 0 |
| Normal (960 campaigns) | won 485, capital lost 77 | won 597, capital lost 55 |
