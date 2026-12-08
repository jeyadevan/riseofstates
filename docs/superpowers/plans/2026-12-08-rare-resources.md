# Rare Resources Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rare sites on every generated map that a Merchant claims by setting up a Trading Camp. The camp pays its good directly and gives a lasting bonus. Goods open up with the ages.

**Architecture:**
- Sites are plain map data (`world.sites`), placed by a seeded, symmetric pass after map generation.
- The Merchant is a new land unit (`factor`) with a `deploy` order. On arrival it becomes a `tradingCamp` building.
- Each tick a per-player bit mask of held goods (`player.goods`) is recomputed. The cost, rate and damage functions read that mask, and camp income is banked outside the commerce limit.

**Tech Stack:** TypeScript strict, Vitest, Canvas 2D, React HUD, three.js models pre-rendered to sprites.

**Spec:** `docs/superpowers/specs/2026-12-08-rare-resources-design.md`

## Global Constraints

- The sim is deterministic:
  - Iterate entities through `world.ids` only.
  - Site placement uses its own RNG, `createRng((seed ^ 0x5173a11e) >>> 0)`, never `world.rng`.
- `SAVE_VERSION` stays 3. New fields are optional, and an old save loads with `sites = []`.
- Players see the unit as "Merchant", but the internal kind is `factor`, because `merchant` is the ship. The building kind is `tradingCamp` and the order and command are `deploy`.
- Art is our own; nothing copied from the reference games.
- Never run Prettier with its defaults. Do not commit: the user commits.
- Gates: `npx tsc --noEmit -p .`, `npm run lint`, `node scripts/vitest.mjs run`, `npm run build`.

Goods (exact values, from the spec):

| good id | name | opens (age) | income shares | bonus |
|---|---|---|---|---|
| `spice` | Spice | 1 | food 1 | food raw rate ×1.1 |
| `ironwood` | Ironwood | 1 | timber 1 | building timber cost ×0.9 |
| `horses` | Wild Horses | 1 | food 1 | `cavalry` train cost ×0.85 |
| `tin` | Tin | 2 | metal 1 | metal raw rate ×1.1 |
| `papyrus` | Papyrus | 2 | knowledge 1 | research cost ×0.9 |
| `jade` | Jade | 3 | knowledge 1 | age advance cost ×0.9 |
| `saltpetre` | Saltpetre | 3 | metal 1 | `siege` damage ×1.1 |
| `gold` | Gold | 4 | food ⅓, timber ⅓, metal ⅓ | commerce limit (not knowledge) ×1.1 |
| `rareEarths` | Rare Earths | 5 | metal ½, oil ½ | age advance cost ×0.85 |
| `lithium` | Lithium | 6 | oil 1 | `fighter`/`bomber`/`helicopter` train cost ×0.9 |

- Camp income is `30 + 5 × owner's age` a minute in total, split by the shares.
- Bonuses of different goods multiply. A good counts once, however many camps the player has on it.
- Merchant: cost `{ food: 80, timber: 60 }`, train time 12, HP 60, speed 2.6, sight 6, radius 0.42, damage 0. Trained at the `market`, from age 1, with the name "Merchant" in every age.
- Trading Camp: size 2, HP 500, cost `{}`, buildTime 1, minAge 1, no resource, slots 0, trains nothing, no attack.

## Review Focus

1. A deploy issued on a site and then taken by a rival before arrival. Expected: the merchant stops, gets the notice "That site is already taken", and no camp appears. Pinned in Task 2.
2. A capture whose border holds a camp of a third player (not the old owner). Expected: only the old owner's camps are destroyed, and the third player's camp stays. Pinned in Task 2.
3. Queueing a discounted unit, losing the good, then cancelling. Expected: the refund is the price paid, not the current or list price. Pinned in Task 3.
4. The AI placing an ordinary building on a free site. Expected: it never does, and `refused` stays 0. Pinned in Task 4.
5. Loading an old save, then immediately validating a train command. Expected: `player.goods` is a number (0), and the costs are the list prices. Pinned in Task 3.

---

### Task 1: Goods, sites and placement

**Files:**
- Modify: `src/sim/types.ts`: add `RareGood`, `RARE_GOODS_LIST`, `RareSite`; add `'tradingCamp'` to `BuildingKind` and `BUILDING_KINDS`; add `'factor'` to `UnitKind`.
- Modify: `src/sim/config.ts`: add `RARE_GOODS`, `CAMP_INCOME_BASE = 30`, `CAMP_INCOME_PER_AGE = 5`, the `UNIT_DEFS.factor` and `BUILDING_DEFS.tradingCamp` entries, and `'factor'` in `market.trains` after `'caravan'`. Put them under a new `// ── Rare resources ──` section, and move the farm constants under a `// ── Farms ──` heading while there.
- Create: `src/sim/map/sites.ts`
- Modify: `src/sim/world.ts`: `World.sites: RareSite[]`; `makeWorld` sets `[]`; `createWorld` fills it with `placeSites(gen)` only when `setup.map` is absent.
- Modify: `src/sim/save.ts`: `SavedWorld.sites?: RareSite[]`; save it, load `?? []`, include it in `hashWorld`.
- Modify: `src/sim/buildings/placement.ts`: refuse any footprint that overlaps a site.
- Test: `tests/sites.test.ts`

**Interfaces:**
- Produces:
  - `type RareGood = 'spice'|'ironwood'|'horses'|'tin'|'papyrus'|'jade'|'saltpetre'|'gold'|'rareEarths'|'lithium'`
  - `RARE_GOODS_LIST: readonly RareGood[]`, in the order above.
  - `interface RareSite { good: RareGood; tx: number; ty: number }`, the 2×2 footprint's top-left corner.
  - `RARE_GOODS: Record<RareGood, { name: string; age: Age; income: Partial<Record<ResourceKind, number>>; bonus: string }>`. Here `bonus` is the panel text, for example `'+10% food'`, `'Buildings cost 10% less timber'`, `'Cavalry 15% cheaper'`, `'+10% metal'`, `'Research 10% cheaper'`, `'New ages 10% cheaper'`, `'Siege +10% damage'`, `'Commerce limit +10%'`, `'New ages 15% cheaper'`, `'Aircraft 10% cheaper'`.
  - `placeSites(map: GeneratedMap): RareSite[]`, in `src/sim/map/sites.ts`.
  - `siteAt(world: World, tx: number, ty: number): number` returns the index into `world.sites` of the site covering that tile, or −1.
  - `siteCamp(world: World, i: number): Building | null` returns the building standing on site `i`, if any.

- [ ] **Step 1: Write the failing tests** in `tests/sites.test.ts`:

```ts
it('places the same sites for the same seed, and none for a test map', () => {
  const a = createWorld({ seed: 9, players: [{ name: 'A', nation: 'traders' }, { name: 'B', nation: 'builders' }] });
  const b = createWorld({ seed: 9, players: [{ name: 'A', nation: 'traders' }, { name: 'B', nation: 'builders' }] });
  expect(a.sites.length).toBeGreaterThanOrEqual(4);
  expect(a.sites).toEqual(b.sites);
  expect(emptyWorld().sites).toEqual([]);
});
it('gives every seat the same goods, mirrored', () => {
  for (const players of [2, 4]) {
    const w = createWorld({ seed: 3, players: Array.from({ length: players }, (_, i) => ({ name: `P${i}`, nation: 'traders' as const })) });
    const goods = w.sites.map((s) => s.good).sort();
    for (const g of new Set(goods)) expect(goods.filter((x) => x === g).length % (players === 2 ? 2 : 4)).toBe(0);
  }
});
it('keeps sites on open land, apart, and outside every home border', () => {
  for (const seed of [1, 2, 3, 4, 5]) for (const mapKind of ['continent', 'islands'] as const) {
    const w = createWorld({ seed, mapKind, players: [{ name: 'A', nation: 'traders' }, { name: 'B', nation: 'builders' }] });
    for (const s of w.sites) {
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) expect(w.passable[(s.ty + dy) * w.map.width + s.tx + dx]).toBe(1);
      for (const st of w.starts) expect(Math.hypot(s.tx + 1 - st.tx, s.ty + 1 - st.ty)).toBeGreaterThan(BORDER_RADIUS_BASE + 3);
      for (const o of w.sites) if (o !== s) expect(Math.hypot(o.tx - s.tx, o.ty - s.ty)).toBeGreaterThanOrEqual(8);
    }
  }
});
it('mixes early, middle and late goods; late goods only out in the contested land', () => {
  const w = createWorld({ seed: 7, players: [{ name: 'A', nation: 'traders' }, { name: 'B', nation: 'builders' }] });
  const ages = w.sites.map((s) => RARE_GOODS[s.good].age);
  expect(Math.min(...ages)).toBeLessThanOrEqual(2);
  expect(Math.max(...ages)).toBeGreaterThanOrEqual(4);
});
it('refuses an ordinary building on a site', () => {
  const w = emptyWorld();
  w.sites.push({ good: 'spice', tx: 30, ty: 30 });
  claimAll(w, 0); // test helper: world.owner.fill(0)
  expect(checkPlacement(w, 0, 'library', 29, 29)).toEqual({ ok: false, reason: 'A rare site: send a Merchant to set up camp' });
});
it('saves and loads sites; an old save has none', () => {
  // as the farms old-save test: saveGame → loadGame keeps sites equal;
  // strip only the world's top-level `sites` key → loaded world.sites is []
});
```

- [ ] **Step 2:** Run `node scripts/vitest.mjs run tests/sites.test.ts`. Expected: it FAILS (`sites` is undefined, and the imports are missing).
- [ ] **Step 3: Implement.**
  - `placeSites` uses its own RNG (Global Constraints) and `orbit`/`inFirstPart`/`seatsOf` from `generate.ts`.
  - Rings around the first start `s0`:
    - **near:** one orbit at a distance of 18–26 tiles from `s0`;
    - **middle:** one orbit at 30–50 tiles;
    - **late:** one orbit at 30 tiles or more, nearest the map's centre half.
  - Goods per ring, all seeded:
    - near: from age 1–2 goods;
    - middle: from age 2–3 goods;
    - late: from age 4–6 goods.
  - **Acceptance rule for a candidate first-part tile:** every orbit image's 2×2 is passable land (not `T_OIL`), more than `BORDER_RADIUS_BASE + 3` from every start, and at least 8 tiles from every placed site.
  - **Retries:** up to 400 candidates per ring. If none fits, the ring is skipped.
  - **Output order:** rings in order, orbit images in `orbit` order.
  - `checkPlacement` gets the refusal from the test, checked before the terrain loop.
- [ ] **Step 4:** Run `node scripts/vitest.mjs run tests/sites.test.ts` and then the full suite. Expected: PASS. If an existing test's world changed (only generated maps change), fix it under a ledgered ruling.

### Task 2: The Merchant and the Trading Camp

**Files:**
- Modify: `src/sim/world.ts`:
  - `UnitOrder` gains `{ type: 'deploy'; site: number }`;
  - `Building.good?: RareGood`.
- Create: `src/sim/economy/rare.ts`, the camp lifecycle (and the bonuses in Task 3).
- Modify:
  - `src/sim/commands.ts`: validate and apply `deploy`;
  - `src/sim/units/behavior.ts`: `case 'deploy'`;
  - `src/sim/tick.ts`: call `updateCamps` straight after `updateBehaviors`;
  - `src/sim/buildings/cities.ts`: the capture handling and `distinctKindsInRadius`;
  - `src/sim/victory.ts`: elimination;
  - `src/sim/units/combat.ts`: the destroyed notice.
- Test: `tests/camps.test.ts`

**Interfaces:**
- Consumes: `world.sites`, `siteAt`, `siteCamp`, `RARE_GOODS` (Task 1).
- Produces:
  - `Command { kind: 'deploy'; units: EntityId[]; site: number }`. Apply sends only the unit nearest the site's centre; the rest keep their orders.
  - `stepDeploy(world, u, site)` in `rare.ts`: it walks to the site with `navigate`. Within `unitRadius(u) + WORK_DISTANCE + 0.3` of the footprint it stops and sets `u.working = true`.
  - `updateCamps(world)`: for each `factor` in id order with a `deploy` order and `working`:
    - **If the site is taken:** go idle, with the notice `That site is already taken`.
    - **Otherwise:** `removeEntity` the unit, then `placeBuilding(world, owner, 'tradingCamp', tx, ty, true)` with `b.good = site.good`. Add the notice `Trading camp set up (${name})`.
    - **Iteration:** collect the units first, then mutate, so that `ids` is never spliced mid-loop.
  - `destroyCamp(world, b)`: removes the camp and pushes the notice `Your trading camp (${name}) was destroyed` to its owner.

- [ ] **Step 1: Write the failing tests** in `tests/camps.test.ts`. Use `emptyWorld()` with a pushed site and `p.age = 1`.
  - `'a merchant walks to a site and becomes a trading camp there'`: run ticks until the factor is gone. Expect a `tradingCamp` at the site's `tx,ty`, owned by player 0, with `good === 'spice'`, `progress === 1`, `hp === 500`, and a matching notice event.
  - `'refuses a deploy on a good the player’s age has not opened'`: on a `jade` site at age 2, `validateCommand` gives `{ ok: false, reason: 'Jade needs the Gunpowder Age' }`.
  - `'refuses a deploy by anything but a merchant, on an unknown site, or on a taken one'`. The reasons, in order:
    - `'Only merchants set up camp'`;
    - `'You have not found that site'`, when the site's explore cell is 0 for that player;
    - `'That site is already taken'`.
  - `'a camp may stand in enemy territory'`: set `world.owner.fill(1)`. The deploy is valid and the camp is placed.
  - `'a site taken while the merchant walks stops it with a notice'` (Review Focus 1).
  - `'sends only the nearest of several merchants'`.
  - `'destroying a camp frees the site'`: set `hp = 0` via combat, or call `destroyCamp`. Then `siteCamp(world, i)` is null and the notice text matches.
  - `'capturing a city destroys the old owner’s camps in its borders, and only theirs'` (Review Focus 2): one camp of the old owner and one of a third player sit in the radius. After `captureCity`, the first is gone and the second stands.
  - `'an eliminated player’s camps are destroyed'`.
  - `'a camp does not count toward a large city'`: `distinctKindsInRadius` is unchanged when a camp is added.
- [ ] **Step 2:** Run `node scripts/vitest.mjs run tests/camps.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **Validation order:**
    1. Own units.
    2. All units are `factor`.
    3. The site index is valid.
    4. The site is known: `world.explored[player][cell]` of its tile, where the cell is `(tx / EXPLORE_CELL | 0) + (ty / EXPLORE_CELL | 0) × exploreCells(map).w`.
    5. The age has opened the good: `` `${name} needs the ${AGE_NAMES[age]} Age` ``.
    6. The site is not taken.
  - **Capture:** in `captureCity`, while transferring, collect the old owner's `tradingCamp`s in range instead of transferring them, and `destroyCamp` them after the loop. They don't count in `transferred`.
  - **Combat death notice:** for a `tradingCamp`, use `destroyCamp`'s text rather than `` `${name} destroyed` ``. The removal still goes through `dead`.
- [ ] **Step 4:** Run `node scripts/vitest.mjs run tests/camps.test.ts` and then the full suite. Expected: PASS.

### Task 3: Income and bonuses

**Files:**
- Modify:
  - `src/sim/economy/rare.ts`: `updateGoods`, `hasGood`, `campIncome`, `goodFactor`;
  - `src/sim/world.ts`: `Player.goods: number`, set to 0 in `makePlayer`; `Building.queuePaid?: Cost[]`;
  - `src/sim/economy/gather.ts`: call `updateGoods` first. Multiply the raw rate by `goodFactor(p, r)` next to `wonderFactor`, then bank camp income after the capped amount.
  - `src/sim/economy/commerce.ts`: `capFor`, for Gold;
  - `src/sim/buildings/kinds.ts`: `buildCost` for Ironwood, plus a new `unitCost`;
  - `src/sim/tech/tracks.ts`: `researchCost` for Papyrus;
  - `src/sim/tech/ages.ts`: `ageAdvanceCost` for Jade and Rare Earths;
  - `src/sim/units/combat.ts`: in `updateCombat` where `hitDamage` is applied (line ~218), ×1.1 for a `siege` attacker whose owner holds Saltpetre;
  - `src/sim/commands.ts`: `train` validates and pays with `unitCost`, and pushes the paid price to `queuePaid`. `cancelTrain` refunds `queuePaid.pop() ?? UNIT_DEFS[last].cost`;
  - `src/sim/buildings/production.ts`: shift `queuePaid` with `queue`;
  - `src/sim/buildings/cities.ts` and `src/sim/units/combat.ts`: wherever `queue.length = 0`, also clear `queuePaid`;
  - `src/sim/save.ts`: after load, call `updateGoods(world)`.
- Test: `tests/rare-bonus.test.ts`

**Interfaces:**
- Produces:
  - `updateGoods(world)` sets each player's `goods` to a bit per held good (bit = index in `RARE_GOODS_LIST`). A good is held when a finished, standing `tradingCamp` with that good exists, whether sabotaged or not.
  - `hasGood(p: Player, g: RareGood): boolean`
  - `campIncome(world, player): Record<ResourceKind, number>`: per minute, from the camps that aren't sabotaged.
  - `goodFactor(p, r): number`: Spice ×1.1 for food, Tin ×1.1 for metal, otherwise 1.
  - `unitCost(player: Player, kind: UnitKind): Cost`

- [ ] **Step 1: Write the failing tests** in `tests/rare-bonus.test.ts`. Each one places a camp directly: `placeBuilding(..., 'tradingCamp', ..., true)` plus `good`.
  - `'a camp pays 30 + 5 per age a minute, outside the commerce limit'`: at age 2 with no workers, after 60 s of `updateEconomy` ticks, food is up by about 40 (within 0.01). This holds even with the food rate cap at 0 raw.
  - `'gold splits its income three ways; rare earths two'`.
  - `'a sabotaged camp pays nothing but keeps its bonus'`.
  - `'each bonus applies once, however many camps'`: two Spice camps give income ×2 and a factor of 1.1.
  - One test per bonus, asserting the exact factors:
    - `buildCost(world, p, 'library').timber` ×0.9 with Ironwood;
    - `researchCost` ×0.9 with Papyrus;
    - `ageAdvanceCost` ×0.9 with Jade, ×0.85 with Rare Earths, ×0.765 with both;
    - `unitCost(p, 'cavalry')` ×0.85 with Horses, and `unitCost(p, 'fighter')` ×0.9 with Lithium;
    - `capFor(p, 'food')` ×1.1 with Gold, and knowledge is unchanged;
    - the food raw rate ×1.1 with Spice, and metal ×1.1 with Tin;
    - siege damage ×1.1 with Saltpetre, measured as the HP lost by a target building in one hit.
  - `'cancelling refunds what was paid'` (Review Focus 3): queue a cavalry with Horses held, destroy the camp, cancel. Stored food and metal return to exactly what they were before the queue.
  - `'an old save gets goods 0'` (Review Focus 5): strip `goods` from the players, then `loadGame`. `typeof p.goods === 'number'`, and `unitCost` equals the list price.
- [ ] **Step 2:** Run `node scripts/vitest.mjs run tests/rare-bonus.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** to the signatures above. The AI's `trainAt` should check its budget with `unitCost`.
- [ ] **Step 4:** Run the tests and the full suite. Expected: PASS.

### Task 4: AI

**Files:**
- Modify: `src/sim/ai/brain.ts`:
  - `Ctx.factors: Unit[]`, filled where `traders` is;
  - a new `manageRare(ctx)`, called after `manageTrade`;
  - `projectedRates` adds `campIncome`;
  - `attackTarget` treats enemy camps as candidates;
  - `footprintFree` returns false on any site tile.
- Test: `tests/ai-rare.test.ts`

**Interfaces:**
- Consumes: `deploy`, `siteCamp`, `RARE_GOODS`, `campIncome`.
- `manageRare`:
  - A site is a **candidate** when it is known (explored cell), free, open to the AI's age, and its tile's `world.owner` is not hostile.
  - Each idle factor is sent to the nearest candidate that no other factor has been sent to.
  - If a finished `market` has an empty queue, there are no idle factors, and some candidate has no factor sent to it, train one factor.
- `attackTarget`: an enemy `tradingCamp` scores `distance + 12`. It is only considered when no city scores better.

- [ ] **Step 1: Write the failing tests** in `tests/ai-rare.test.ts`:
  - `'the AI trains a merchant and works a nearby free site'`: set up an AI player at age 1 with a market and resources, and an explored site 20 tiles away. After about 3 minutes of ticks, it owns a `tradingCamp` there.
  - `'the AI never builds on a site'` (Review Focus 4): play a normal match on several seeds for 10 minutes. No non-camp building overlaps a site, and `aiState(world, p).refused === 0`.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the full suite. Expected: PASS. AI match tests may shift, since generated maps now hold sites. Re-probe any that time out and ledger a ruling.

### Task 5: Art, HUD and controls

**Files:**
- Create: `src/render/studio/rare3d.ts`:
  - `depositSprite3d(good: RareGood): Sprite`, one 2×2 deposit model per good;
  - `export const tradingCamp: Builder`: tents, crates, bales and a fire with a pack animal, in three bands by age (0–3 tents, 4–5 timber sheds, 6+ prefab units). The owner's flag uses the existing flag hook. The `variant` is the good, which tints the crates.
- Modify:
  - `src/render/studio/buildings3d.ts`: register `tradingCamp`, with the variant from `look.variant`;
  - `src/render/layers/world.ts`: pass `variant: b.good` for camps;
  - `src/render/studio/units3d.ts`: `factor`, a trader leading a pack donkey for ages 0–4, and a small delivery van for ages 5+;
  - `src/render/art/units.ts`: the sprite sizes for `factor`, like `caravan`.
- Modify `src/render/layers/world.ts` to draw known deposits:
  - **Where:** depth-sorted with the scenery, before buildings.
  - **When:** only where `fog.explored` (or with fog off).
  - **Faded:** `globalAlpha = 0.55` when the local player's age is below the good's age.
- Modify `src/render/minimap.ts`: a 3px diamond in the good's colour for each known site.
- Modify `src/game/controller.ts`:
  - `hoverSite()`, like `hoverShoal`;
  - right-click with factors selected on a site issues `deploy` (ping `'work'`), and the other selected units move;
  - the cursor is `pointer` over a site while factors are selected;
  - `view.hoverSite` is passed to the overlays.
- Modify `src/render/layers/overlays.ts`: the hover label over a known site.
  - One of:
    - `` `${name}: ${bonus}` ``, then `` `Needs the ${AGE_NAMES[age]} Age` ``;
    - or `` `Held by ${player name}` ``;
    - or `'Free: send a Merchant'`.
- Modify `src/game/snapshot.ts`:
  - `hudSelection` for a camp:
    - `name: \`Trading Camp (${good name})\``;
    - `note: \`+${income}/min · ${bonus}\``, plus `' (already counted)'` when an older camp of the same good exists (lower id);
    - `look: good`.
  - For a `factor`: `note: 'Right-click a rare site to set up camp'`.
  - A player-level `goods: RareGood[]` in the HUD snapshot.
- Modify:
  - `src/ui/ResourceBar.tsx`: a row of small good chips after the resources, `title` = `` `${name}: ${bonus}` ``;
  - `src/ui/Console.tsx`: the selection picture for a camp passes `sel.look`.
- Modify `src/game/scenarios.ts`: `?demo=rare`. It has every good's site near home with fog off, three camps already set up (Spice, Jade, Gold, owned by player 0), age 4, and two merchants idle by the market.
- Test: `tests/hud.test.ts` (extend).

- [ ] **Step 1: Write the failing tests** in `tests/hud.test.ts`:
  - `'names a trading camp, its income and bonus'`: at age 2, Spice gives `'Trading Camp (Spice)'` and `'+40/min · +10% food'`. A second camp gives `'… (already counted)'`.
  - `'a merchant’s panel tells how to deploy it'`.
  - `'the HUD lists the goods held'`.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement** the snapshot, then the art, controls and overlays.
- [ ] **Step 4:** Run the full gates. Then open `?demo=rare` in the browser and screenshot:
  - every deposit;
  - camps at ages 0, 4 and 6;
  - a merchant at ages 1 and 5;
  - the hover label;
  - the top-bar chips.

  Fix what looks wrong (scale, readability).
