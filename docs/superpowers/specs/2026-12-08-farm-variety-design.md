# Varied farms: design

Approved by the user on 2026-12-08. This is a small change and the first step of a larger plan:

1. farm types (this document);
2. rare resources;
3. world campaign core;
4. mission battles;
5. diplomacy and intelligence.

## Intent

The countryside should look alive and varied rather than repeating one crop field. Farms come in kinds: crop fields, poultry farms and cattle pastures. The kind is not chosen by the player. It "appears randomly", in the user's example one poultry farm among three paddy fields. Poultry and cattle give more food than crops, and their animals move about.

## Goals

- **Building a farm is unchanged.** One Farm button, the same cost, the same footprint and the same 4 worker slots. The kind is drawn at random when the farm is placed:

  | Kind | Chance | Food per worker | Look |
  |---|---|---|---|
  | Crop field | 3 in 5 | ×1.0 | flooded paddy if the footprint touches water, grain field otherwise |
  | Poultry farm | 1 in 5 | ×1.2 | coop and yard with hens |
  | Cattle pasture | 1 in 5 | ×1.3 | fenced pasture with cows and a trough |

- **The bonus applies to the farm's raw gathering.** The commerce limit still caps banked food, so a lucky farm mostly saves workers.
- **The draw is deterministic.** It comes from the match's seeded randomness at placement, so replays and saves reproduce it.
- **The kind is saved.** Saves made before this change load with every farm as a crop field.
- **Moving animals.** Hens peck and scurry in the yard; cows wander and graze inside the fence.
  - They are drawn live by the renderer, like banners and chimney smoke, so they are not sim entities.
  - They cannot be selected, block nothing, and cost no sim time.
  - More are out while the farm has workers.
  - None appear while the farm is unbuilt or reduced.
- **Each kind changes with the age**, like the other buildings:
  - Poultry: a woven coop, then a long henhouse, then a modern poultry barn.
  - Cattle: a herd in a fenced paddock, later with a barn and silo.
  - Crops: paddy or grain fields in the age's style.
- **The selection panel** names the kind and shows its bonus, for example "Poultry Farm, +20% food".
- **The AI is unchanged.** It builds farms as now and gets the same luck.

## Non-goals

- Choosing the farm kind.
- Animals that can be killed, stolen or herded.
- Any other difference between the kinds: cost, hit points, terrain needs or build time.

## Constraints

- **Determinism.** Draw the kind with the world's seeded RNG at the moment of placement, in command order, as all other sim randomness is drawn.
- **Save format.** A new optional field on buildings. It is absent on old saves, and absent means crops.
- **Original art only.** Models are built in the 3D studio and rendered to sprites.

## Approaches considered

1. **Store the kind on the building, drawn at placement (chosen).** Needed because the kind changes output, so it is part of the rules and the save.
2. **Derive the kind from the farm's map position (rejected).** It needs no save field, but players could pick sites to get a better kind once the kind matters.
3. **Let the player choose the kind (rejected).** The user wants it to appear randomly.

## Calls made in design (the user can revisit)

- The chances (3:1:1) and bonuses (+20% poultry, +30% cattle).
- Paddy versus grain: paddy when the footprint touches water.
- Animals are drawn live, not simulated.

## Left to the builder

- Animal counts, wander paths and timing.
- Exact model details per age.
- How a farm sprite is keyed by its kind, and whether paddy and grain are separate sprite variants.
