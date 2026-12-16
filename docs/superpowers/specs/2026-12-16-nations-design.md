# Three more nations: design

Approved 2026-12-16 with trade and pacts. New World Campaigns on easy and
normal; Hard, saved campaigns and single matches keep the first three.

## Why

Three nations among up to six rivals meant most of them played alike.

## The nations

| Nation | On the map | In battle |
|---|---|---|
| Sages | the next age costs 15% less | Library research costs 10% less |
| Riders | cavalry costs 25% less | cavalry trains 20% faster |
| Wardens | provinces defend 15% better | cities and forts have 15% more health |

The Builders, one of the first three, won only 55%. In these campaigns their
discount covers province levels as well as forts, which brought them level.

## How (builder's calls)

- `CampaignSetup.nations` switches them on: the player may pick any of the six
  and rivals are drawn from them. The world is the same either way. Save
  version 15, so an older build refuses a campaign it cannot play.
- Cavalry keeps the perk in later ages, when it is tanks.
- The Wardens' extra health goes with the owner: a captured city or fort loses
  it, and one the Wardens capture gains it.
- A rival's panel names its nation and what it does on the map.
- Choosing Hard with one of the new three picked plays the Traders; going back
  to easy or normal restores the choice.

## Checked by simulation (normal, 5 rivals, 40 turns, cards, no diplomacy)

| Traders | Builders | Legion | Sages | Riders | Wardens |
|---|---|---|---|---|---|
| 64% | 58% | 65% | 58% | 62% | 60% |

960 campaigns each (about 1.6 points of luck either way); all won 90 to 93 in
100 on easy (240 each, the Builders before their change).
