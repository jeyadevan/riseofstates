# Regions: design

Approved 2026-12-15 (step A: regions first, wonders after). New campaigns on
easy and normal; Hard and saved campaigns keep their rules.

## Why

A reason to take one province over another. Treasury already piles up, so
only one kind of region pays money.

## What the player gets

- The world is grouped into 8 to 11 named regions of about 4 provinces.
- Holding every province of one scores 10 and gives its bonus:

| Kind | Bonus |
|---|---|
| Market | its provinces earn 50% more |
| Recruiting | soldiers cost 10% less |
| Highland | its provinces defend 20% better |
| Learned | the next age costs 10% less |

- Two regions of a kind add up. Rivals get the bonuses too.
- The province panel counts your provinces in its region, the map outlines
  the selected province's region, the top bar lists them all, and the turn
  report says when one is won or lost.

## Approaches

- **A. Regions, then wonders** (picked): each can be played and balanced alone.
- **B. Both at once:** quicker, but a balance problem is harder to trace.

## How (builder's calls)

- `CampaignSetup.regions` switches them on. They are drawn after everything
  else, so a seed gives the same world with and without them. Save version 11.
- Who holds a region is worked out from the provinces, never stored.
- Every capital has a region of its own. The grouping is searched for, so that
  each has 3 provinces or more and every power has 2 or more still to win
  (3,000 worlds: no region held at the start, 8 with only one to win).
- A highland province attacked in a fought battle counts as a level higher.
- Rivals prefer provinces that fill a region, but not the player's.

## Checked by simulation (240 campaigns each, 5 rivals, 40 turns)

| Player, played by the AI's rules | Without | With |
|---|---|---|
| Easy | won 213, capital lost 2 | won 213, capital lost 1 |
| Normal | won 133, capital lost 24 | won 117, capital lost 25 |

Capitals lost before turn 25 on normal: 10 of 336 both ways.
Building up and never attacking still wins none (pinned in the balance tests).
