# Varied Farms Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every farm becomes, at random, a crop field, a poultry farm or a cattle pasture. Poultry and cattle yield more food. Each kind has its own model per age, crop fields show as paddy beside water, and live hens and cows move about.

**Architecture:**
- **Sim.** The kind is drawn with the world's seeded RNG in `placeBuilding`. It is stored as an optional `farm` field on `Building`, so it saves automatically. Absent means crops.
- **Gathering.** `updateEconomy` multiplies a farm's raw yield by its kind's factor.
- **Look.** The renderer derives a look variant (`grain`, `paddy`, `poultry`, `cattle`) and passes it through `BuildingLook` into the 3D farm builders. It also draws animals live each frame from a stateless wander function, the way banners and smoke are drawn.

**Tech Stack:** TypeScript (strict), Vitest, three.js studio (models pre-rendered to sprites), Canvas 2D.

**Spec:** `docs/superpowers/specs/2026-12-08-farm-variety-design.md`

## Global Constraints

- Chances: crops 3, poultry 1, cattle 1 (weights out of 5).
- Food factors: crops ×1.0, poultry ×1.2, cattle ×1.3, applied to the farm's raw gathering before the commerce limit.
- The kind is drawn from `world.rng` at placement. There are no `Math.random` calls in the sim.
- Saves made before this change load with every farm as crops. No `SAVE_VERSION` bump.
- No change to farm cost, footprint, slots, HP or build time, or to the AI.
- Animals are render-only:
  - none on an unfinished farm;
  - more with more workers;
  - never selectable, never blocking.
- The panel names the kind and its bonus: "Poultry Farm", "Cattle Pasture", note "+20% food per worker" / "+30% food per worker". Crop fields keep the age's farm name and have no note.
- Original art only, built in the 3D studio.
- Gates after every task:
  - `npx tsc --noEmit -p .`
  - `npm run lint`
  - `node scripts/vitest.mjs run`
- **Do not commit.** The user commits and pushes themselves, so each task ends at the gates instead of a commit step.
- Never run Prettier with its defaults.

## Review Focus

1. **A save from before this change** (farms with no `farm` field): it loads, the farms gather at ×1.0 and look like crop fields. Pinned in Task 1.
2. **Same seed, same build orders:** the same farm kinds in both runs. Drawing from the RNG must not break determinism or the existing seeded tests. Pinned in Task 1, and the full suite runs.
3. **A farm placed by the map generator or a scenario** (`complete = true`): it also gets a kind, and a non-farm building never carries a `farm` field. Pinned in Task 1.
4. **The placement ghost and command icons** draw a farm with no variant: the default is `grain`, with no crash and no missing sprite. Pinned in Task 3.
5. **Unfinished farms and zero workers:** an unfinished farm shows no animals; a finished farm with no workers still shows a few. Pinned in Task 4.

---

## File structure

| File | Change |
|---|---|
| `src/sim/types.ts` | `FarmKind` type and `FARM_KINDS` list |
| `src/sim/config.ts` | `FARM_WEIGHTS`, `FARM_YIELD`, `FARM_NAMES` |
| `src/sim/economy/farms.ts` (new) | `rollFarmKind`, `farmKindOf`, `farmYield` |
| `src/sim/world.ts` | `Building.farm?`; draw it in `placeBuilding` |
| `src/sim/economy/gather.ts` | apply `farmYield` |
| `src/game/snapshot.ts` | farm name and note |
| `src/render/art/buildings.ts` | `BuildingLook.variant?`, cache key |
| `src/render/studio/town.ts` | `B.variant` |
| `src/render/studio/farms3d.ts` (new) | all farm models, every age and variant; the old `farm` builders in `buildings3d.ts` and `late3d.ts` move here |
| `src/render/studio/buildings3d.ts` | use `farms3d`'s `farm`; pass `variant` into `B` |
| `src/render/layers/livestock.ts` (new) | `farmVariant`, `livestockCount`, `drawLivestock` |
| `src/render/layers/world.ts` | pass the variant to `buildingSprite`; call `drawLivestock` after blitting a finished farm |
| `tests/farms.test.ts` (new) | sim tests |
| `tests/livestock.test.ts` (new) | render-helper tests |

---

### Task 1: Farm kinds in the sim (draw, yield, save, HUD)

**Files:**
- Modify: `src/sim/types.ts`, `src/sim/config.ts`, `src/sim/world.ts` (`Building` at about line 140, `placeBuilding` at about line 591), `src/sim/economy/gather.ts` (`updateEconomy`, the `p.rates[def.resource].raw +=` line), `src/game/snapshot.ts` (building `name` and `note` in `hudSelection`, about line 218)
- Create: `src/sim/economy/farms.ts`
- Test: `tests/farms.test.ts`

**Interfaces:**
- Produces:
  - `type FarmKind = 'crops' | 'poultry' | 'cattle'` and `FARM_KINDS: readonly FarmKind[]` in `src/sim/types.ts`.
  - In `config.ts`:
    - `FARM_WEIGHTS: Record<FarmKind, number> = { crops: 3, poultry: 1, cattle: 1 }`
    - `FARM_YIELD: Record<FarmKind, number> = { crops: 1, poultry: 1.2, cattle: 1.3 }`
    - `FARM_NAMES: Record<Exclude<FarmKind, 'crops'>, string> = { poultry: 'Poultry Farm', cattle: 'Cattle Pasture' }`
  - `Building.farm?: FarmKind`, set only when `kind === 'farm'`.
  - In `src/sim/economy/farms.ts`:
    - `rollFarmKind(rng: Rng): FarmKind`: one `nextInt(rng, 5)` draw mapped through the weights in `FARM_KINDS` order.
    - `farmKindOf(b: Building): FarmKind`: `b.farm ?? 'crops'`.
    - `farmYield(b: Building): number`: `FARM_YIELD[farmKindOf(b)]` for farms, 1 for any other building.

- [ ] **Step 1: Write the failing tests** in `tests/farms.test.ts`:

```ts
it('draws crops three times in five, poultry and cattle once each', () => {
  const rng = createRng(7);
  const n = { crops: 0, poultry: 0, cattle: 0 };
  for (let i = 0; i < 5000; i++) n[rollFarmKind(rng)]++;
  expect(n.crops / 5000).toBeCloseTo(0.6, 1);
  expect(n.poultry / 5000).toBeCloseTo(0.2, 1);
  expect(n.cattle / 5000).toBeCloseTo(0.2, 1);
});

it('gives every placed farm a kind, and nothing else one', () => {
  const world = emptyWorld(flatMap());
  const farm = placeBuilding(world, 0, 'farm', 30, 30, false);
  const built = placeBuilding(world, 0, 'farm', 40, 30, true);
  const mine = placeBuilding(world, 0, 'mine', 50, 30, true);
  expect(FARM_KINDS).toContain(farm.farm);
  expect(FARM_KINDS).toContain(built.farm);
  expect(mine.farm).toBeUndefined();
});

it('draws the same kinds for the same seed and orders', () => {
  const kinds = () => {
    const w = emptyWorld(flatMap());
    return Array.from({ length: 12 }, (_, i) => placeBuilding(w, 0, 'farm', 10 + (i % 4) * 3, 10 + Math.floor(i / 4) * 3, true).farm);
  };
  expect(kinds()).toEqual(kinds());
});

it('poultry yields ×1.2 and cattle ×1.3 what crops do, before the commerce limit', () => {
  // Three players' farms with the kind forced (`b.farm = …` after placing),
  // 4 citizens each, set working with order { type: 'gather', site },
  // then one updateEconomy(world).
  // Assert each player's raw food rate relative to the crops player:
  //   poultry / crops ≈ 1.2   (toBeCloseTo, 5)
  //   cattle  / crops ≈ 1.3   (toBeCloseTo, 5)
});

it('loads a save from before farm kinds as crop fields', () => {
  // Place a poultry farm in a Session, saveGame(s).
  // Parse the text, delete `farm` from every entity, stringify.
  // loadGame(...): the farm's `farm` field is undefined,
  // farmKindOf → 'crops', farmYield → 1.
});

it('names the kind and its bonus in the selection panel', () => {
  // A poultry farm selected: hudSelection name === 'Poultry Farm', note === '+20% food per worker'.
  // A cattle farm selected: name === 'Cattle Pasture', note === '+30% food per worker'.
  // A crops farm selected: name === buildingName('farm', age), note === null.
});
```

- [ ] **Step 2: Run the new tests and check they fail**

Run: `node scripts/vitest.mjs run tests/farms.test.ts`
Expected: FAIL. `rollFarmKind` and `FARM_KINDS` are not exported yet.

- [ ] **Step 3: Implement the types, config, `farms.ts`, the draw in `placeBuilding`, the yield and the HUD.**
  - **Draw:** in `placeBuilding`, `if (kind === 'farm') b.farm = rollFarmKind(world.rng);` right after the object literal. Draw for both `complete` values.
  - **Yield:** in `updateEconomy`, multiply the site's contribution by `farmYield(b)`.
  - **HUD:** in `hudSelection`, for `first.kind === 'farm'` with a kind other than crops:
    - `name = FARM_NAMES[kind]`;
    - `note = \`+${Math.round((FARM_YIELD[kind] - 1) * 100)}% food per worker\``.

- [ ] **Step 4: Run the new tests, then the full suite**

Run: `node scripts/vitest.mjs run tests/farms.test.ts`, then `node scripts/vitest.mjs run`.
Expected: all pass. Drawing from `world.rng` shifts the RNG stream for scenes with farms. If an existing seeded test fails, check whether it depended on an exact RNG sequence; if so, update its expectation and note it in the task report.

- [ ] **Step 5: Gates.** `npx tsc --noEmit -p .` and `npm run lint` are clean.

---

### Task 2: The look variant reaches the farm model

**Files:**
- Modify:
  - `src/render/art/buildings.ts`: `BuildingLook` at about line 35; the cache key at line 53.
  - `src/render/studio/town.ts`: `interface B`.
  - `src/render/studio/buildings3d.ts`: the `const b: B` at about line 95; the `farm` builder at about line 441, which moves; `BUILDERS`.
  - `src/render/studio/late3d.ts`: `export const farm` at about line 251, which moves.
  - `src/render/layers/world.ts`: `drawBuilding`, about line 319.
- Create:
  - `src/render/studio/farms3d.ts`
  - `src/render/layers/livestock.ts` (only `farmVariant` in this task)
- Test: `tests/livestock.test.ts`

**Interfaces:**
- Consumes: `farmKindOf(b)` (Task 1).
- Produces:
  - `type FarmVariant = 'grain' | 'paddy' | 'poultry' | 'cattle'` in `src/render/layers/livestock.ts`.
  - `farmVariant(world: World, b: Building): FarmVariant`: poultry and cattle map to themselves. Crops become `paddy` if any tile in the ring one tile outside the footprint is `T_WATER`, otherwise `grain`.
  - `BuildingLook.variant?: string`. The cache key appends `|${look.variant ?? ''}`.
  - `B.variant: string`, set from `look.variant ?? ''`.
  - `farm: Builder` exported from `farms3d.ts`, used by `BUILDERS.farm`. Until Task 3 it reproduces today's early and late fields for every variant.

- [ ] **Step 1: Write the failing tests** in `tests/livestock.test.ts`:

```ts
it('shows a crop field beside water as paddy, and inland as grain', () => {
  const map = flatMap();
  paint(map, 20, 10, 20, 14, T_WATER); // a stream along x = 20
  const world = emptyWorld(map);
  const wet = placeBuilding(world, 0, 'farm', 21, 11, true); // footprint 21–22, ring touches x = 20
  const dry = placeBuilding(world, 0, 'farm', 40, 40, true);
  wet.farm = 'crops';
  dry.farm = 'crops';
  expect(farmVariant(world, wet)).toBe('paddy');
  expect(farmVariant(world, dry)).toBe('grain');
});

it('keeps poultry and cattle whatever is next to them', () => {
  // The same wet farm with farm = 'poultry' → 'poultry'; with farm = 'cattle' → 'cattle'.
});

it('treats a farm with no kind (an old save) as crops', () => {
  // delete wet.farm → 'paddy'.
});
```

- [ ] **Step 2: Run the tests and check they fail**

Run: `node scripts/vitest.mjs run tests/livestock.test.ts`
Expected: FAIL. `farmVariant` is not defined yet.

- [ ] **Step 3: Implement.**
  - `farmVariant` and the `FarmVariant` type in `livestock.ts`.
  - Move both farm builders into `farms3d.ts`, dispatching `b.age >= 5 ? late(b, n) : early(b, n)`. Remove the old ones and point `BUILDERS.farm` at it.
  - Add `variant` to `BuildingLook`, the cache key and `B`.
  - In `drawBuilding`, pass `variant: b.kind === 'farm' ? farmVariant(this.world, b) : undefined`.
  - The painted 2D fallback ignores `variant`.

- [ ] **Step 4: Run the tests and the full suite; they pass.** The gates are clean.

---

### Task 3: Farm models for every variant and age

**Files:**
- Modify: `src/render/studio/farms3d.ts`
- Test: `tests/livestock.test.ts` (one guard test). The models are checked by screenshot in Step 3.

**Interfaces:**
- Consumes: `b.variant`, `b.age` (Task 2).
- Produces: `farm: Builder` drawing these looks. The footprint is `n = 2`, and everything stays inside 0.06..n−0.06.

| Variant | Ancient–Gunpowder (age 0–3) | Enlightenment–Industrial (4–5) | Modern–Information (6–7) |
|---|---|---|---|
| `grain` | today's early field and hut | today's early field with a barn | today's late field, barn and silos |
| `paddy` | flooded terraces (a still water material under rice rows) with earth banks and a hut | the same, with stone banks and a granary | the same, with concrete channels and a pump house |
| `poultry` | a woven coop, a fenced yard of trodden earth, a feed trough | a long timber henhouse, a yard and a feed bin | a long white poultry barn with roof vents and a feed silo |
| `cattle` | a fenced grass paddock, a trough, a thatched lean-to | a paddock with a timber barn | a paddock with a red barn and a silo (corrugated metal from age 6) |

Animals are not modelled in the sprite (Task 4 draws them live). Leave the open yard or paddock ground clear for them:
- poultry: x 0.15..1.2, z 0.6..1.85;
- cattle: x 0.15..1.85, z 0.55..1.85.

- [ ] **Step 1: Write the guard test**, which asserts what Review Focus 4 needs: a look with no variant uses the `grain` builder.

```ts
it('draws a farm look with no variant as a grain field', () => {
  // A unit test of the dispatch: export `farmLookOf(variant: string): FarmVariant`
  // from farms3d.ts (the builder's switch key) and assert:
  //   farmLookOf('')        === 'grain'
  //   farmLookOf('unknown') === 'grain'
  //   farmLookOf('paddy')   === 'paddy'
});
```

- [ ] **Step 2: Implement the four variants per age band** in `farms3d.ts`, with `farmLookOf` as the dispatch. Run the test; it passes.

- [ ] **Step 3: Screenshot check.**
  - Start the dev server (`npx vite --port 5317`).
  - Render a gallery of `buildingSprite3d({ kind: 'farm', variant, age, … })` for the 4 variants × ages 0, 2, 4, 6, 7. The scratchpad gallery-script pattern works.
  - Expected: each variant reads at a glance and differs from the others, and nothing pokes outside the footprint.
  - Fix and re-shoot until true.

- [ ] **Step 4: Gates** are clean.

---

### Task 4: Live animals

**Files:**
- Modify:
  - `src/render/layers/livestock.ts`
  - `src/render/layers/world.ts`: in `drawBuilding`, after the finished-building blit.
- Test: `tests/livestock.test.ts`

**Interfaces:**
- Consumes: `FarmVariant`, `farmVariant` (Task 2); the yard and paddock regions (Task 3).
- Produces:
  - `livestockCount(variant: FarmVariant, workers: number, progress: number): number`:
    - 0 if `progress < 1`;
    - 0 for `grain` and `paddy`;
    - poultry: `5 + 2 × min(workers, 4)`, so 5..13;
    - cattle: `2 + min(workers, 4)`, so 2..6.
  - `drawLivestock(ctx: CanvasRenderingContext2D, variant: FarmVariant, isoX: number, isoY: number, count: number, seed: number, t: number): void`.
    - It draws in iso pixels, with `(isoX, isoY)` the farm's `tileToIso(b.tx, b.ty)`.

- [ ] **Step 1: Write the failing tests**:

```ts
it('puts no animals on an unfinished farm or on a crop field', () => {
  expect(livestockCount('poultry', 4, 0.6)).toBe(0);
  expect(livestockCount('paddy', 4, 1)).toBe(0);
  expect(livestockCount('grain', 4, 1)).toBe(0);
});

it('shows more animals the more hands are working', () => {
  expect(livestockCount('poultry', 0, 1)).toBe(5);
  expect(livestockCount('poultry', 4, 1)).toBe(13);
  expect(livestockCount('poultry', 9, 1)).toBe(13);
  expect(livestockCount('cattle', 0, 1)).toBe(2);
  expect(livestockCount('cattle', 4, 1)).toBe(6);
});
```

- [ ] **Step 2: Run them and check they fail.** `node scripts/vitest.mjs run tests/livestock.test.ts` reports FAIL because `livestockCount` is not defined.

- [ ] **Step 3: Implement `livestockCount` and `drawLivestock`; call it from `drawBuilding`.**
  - **Stateless.** Each animal `i`'s position, facing and pose are pure functions of `(seed + i, t)`. Use slow, eased wander between hashed points inside the yard or paddock region (Task 3's bounds, tile coords relative to the farm, converted with `(x − z) × ISO_HW`, `(x + z) × ISO_HH`).
  - **Hens:**
    - about 4 px bodies, white, brown or speckled by hash;
    - short dashes between pauses;
    - a pecking head bob while paused.
  - **Cows:**
    - about 13×7 px bodies, brown, black-and-white or tan;
    - slow drift;
    - long grazing pauses with the head down;
    - an occasional tail flick.
  - **Order:** sort the animals by iso y each frame, so nearer ones draw over farther ones.
  - **Call from `drawBuilding`:** only when `b.kind === 'farm' && b.progress >= 1`, with `count = livestockCount(variant, b.workers, b.progress)` and `seed = b.id`.

- [ ] **Step 4: Run the tests (they pass) and the full suite.** The gates are clean.

- [ ] **Step 5: Screenshot check in the running game.**
  - Use a scene with all three kinds: force `farm` kinds in a dev scenario, or place several farms in `?demo=plain`.
  - Capture two frames about 1 s apart with the RAF loop stopped and `renderer.draw` called with chosen `now` values.
  - Expected:
    - hens and cows inside their yards, in different places in the two frames;
    - none on the unfinished farm;
    - units walk over the farm as before.
  - Remove any temporary debug handle before finishing.

---

## Self-review

- **Spec coverage:**
  - Chances, factors, the RNG draw, saves and the HUD: Task 1.
  - Paddy beside water: Task 2.
  - Per-age models: Task 3.
  - Moving animals, more with workers, none when unbuilt: Task 4.
  - AI unchanged: no task needed.
  - Non-goals: no task touches cost, HP or choice.
- **Names checked across tasks:** `FarmKind`, `farmKindOf`, `farmYield`, `FarmVariant`, `farmVariant`, `farmLookOf`, `livestockCount`, `drawLivestock`, `B.variant`, `BuildingLook.variant`.
