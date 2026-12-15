# Wonders: design

Approved 2026-12-15 (step A: regions first, then wonders). New campaigns on
easy and normal; Hard and saved campaigns keep their rules.

## Why

Something to spend a large Treasury on, and a prize worth fighting over.

## What the player gets

The eight wonders of the battles, one for each age, one of each in the world:

| Wonder | Cost | Effect |
|---|---|---|
| Megalith Ring | 500 | soldiers cost 10% less |
| Grand Amphitheatre | 700 | each province holds 10 more soldiers |
| Great Cathedral | 900 | new ages cost 20% less |
| Star Fortress | 1,100 | provinces defend 15% better |
| Royal Exchange | 1,300 | income is 20% higher |
| Exhibition Palace | 1,500 | forts and levels cost 25% less |
| Space Centre | 1,700 | every province's troops are seen |
| Orbital Elevator | 1,900 | scores 40 instead of 15 |

- Whoever starts one first has claimed it. It needs its age and takes 3 turns.
- One at a time, one in a province, never in a capital.
- Taking the province takes a finished wonder. An unfinished one is lost, and
  anyone may start it again.
- Every finished wonder scores 15 (the Orbital Elevator 40).
- The province panel offers them, the top bar lists all eight, the map marks
  them (an outline while being built), and the turn report tells of each.

## How (builder's calls)

- `CampaignSetup.wonders` switches them on; `Campaign.wonders` lists only the
  claimed ones. The owner is the province's owner, never stored. Save version 12.
- A wonder finished at the start of a turn counts for that turn's income.
- The Star Fortress counts as a level higher in a fought battle, as a highland
  region does.
- A garrison over the limit after the Grand Amphitheatre is lost keeps its
  soldiers, but takes in no others.
- Rivals raise the cheapest unclaimed wonder when they can pay for it out of
  what they have to spend, in the province least in danger. They do not pick
  targets for their wonders.

## Checked by simulation (240 campaigns each, 5 rivals, 40 turns)

| Player | Without | With |
|---|---|---|
| Easy, by the AI's rules | won 210, capital lost 2 | won 213, capital lost 2 |
| Normal, by the AI's rules | won 114, capital lost 28 | won 117, capital lost 28 |
| Never attacks, builds everything | won 0 | won 0 |
| Never attacks, wonders before all else | | won 0 |

Between 5 and 6 of the eight are claimed in a campaign; the first around turn 18.
