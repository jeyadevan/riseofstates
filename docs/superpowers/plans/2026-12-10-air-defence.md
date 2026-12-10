# Air defence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An anti-aircraft unit (Flak Gun / Flak Half-track / Missile Truck) and a SAM site that fire only at aircraft, balanced against fighters, bombers and gunships, used by the AI, with original models, sounds, shot effects and help notes.

**Architecture:** Two new kinds in the deterministic sim: unit `antiAir` (trained at the Siege Works from age 5) and building `samSite` (from age 6). The air-only rule lives in `canHit`/`acquireTarget` for the unit and in `buildingFire` (a new `airOnly` flag on a building's attack) for the site. The AI gets an anti-aircraft rule beside `trainAir` and a SAM rule in `wantedBuilding`. Art is a new three.js studio file pre-rendered to sprites like every other model.

**Tech Stack:** TypeScript (strict), Vitest, three.js studio sprites, Web Audio synth, React HUD.

**Spec:** `docs/superpowers/specs/2026-12-10-air-defence-design.md`

## Global Constraints

- The SAM site and anti-aircraft fire only at aircraft (fighters, bombers, gunships); never at ground units, ships, buildings or nuclear missiles.
- Anti-aircraft: from the Industrial age (age 5), trained at the Siege Works; names by tier: 0–5 "Flak Gun", 6 "Flak Half-track", 7 "Missile Truck".
- SAM site: from the Modern age (age 6); no cap on how many a player builds.
- World Campaign armies are unchanged (`CampaignUnit` gets no new kind).
- Original art only: the user's screenshots are reference for the idea and the realistic style, never copied.
- No change to how fighters, ranged infantry, cities, forts or warships hit aircraft today.
- The battle-setup hash `e4bd53c1` in `tests/battle-setup.test.ts` stays unchanged.
- `src` and `tests` files are LF. Never run Prettier with defaults.
- Gates: `npx tsc --noEmit -p .`, `npx tsc --noEmit -p tsconfig.sim.json`, `npm run lint`, `node scripts/vitest.mjs run`, `npm run build`.

## Review Focus

1. A unit in a sim with no fog of war: `visibleTo` is true for every non-spy unit, so "the AI sees enemy aircraft" means "the enemy has aircraft". Check that the AI rules don't assume anything more.
2. An anti-aircraft unit given an attack order on a building or ground unit by the player: it must refuse (the command is rejected), not walk up and stand there.
3. A SAM site or anti-aircraft unit with an enemy nuclear missile in range: it must not fire at it, and must keep firing at aircraft beside it.
4. A player whose Military research lags their age trains anti-aircraft below tier 5: it is still a "Flak Gun", with weaker stats, and the tier-5 model.
5. A SAM site that is under construction, reduced, or sabotaged (`disabled`) does not fire, as for any building with an attack.

---

### Task 1: The anti-aircraft unit

**Files:**
- Modify: `src/sim/types.ts` (`UnitKind`)
- Modify: `src/sim/config.ts` (`UNIT_DEFS`, `UNIT_ACCEL`, `BUILDING_DEFS.siegeWorks.trains`, new `AA_VS_AIR`)
- Modify: `src/sim/units/combat.ts` (`canHit`, `damageMultiplier`, `acquireTarget`)
- Modify: `src/sim/commands.ts` only if an attack order on an invalid target is not already refused through `canHit`
- Modify: every `Record<UnitKind, …>` that tsc then lists (render tables, sounds): give `antiAir` the same entry as `siege` for now; Task 5 and Task 6 replace them
- Test: `tests/air-defence.test.ts` (new)

**Interfaces:**
- Produces: `UnitKind` member `'antiAir'`; `UNIT_DEFS.antiAir`; `AA_VS_AIR = 2.5` exported from `config.ts`; `canHit('antiAir', target)` true only for a unit that `isAir` and is not a `'missile'`.

- [ ] **Step 1: Write the failing tests** in `tests/air-defence.test.ts`, describe `'anti-aircraft'`:
  - `'hits aircraft and nothing else'`: in `emptyWorld(flatMap())` spawn enemy `fighter`, `bomber`, `helicopter`, `light`, `warship` (on water if needed, or just assert `canHit` on a spawned entity), `missile`, and `placeBuilding(world, 1, 'barracks', …, true)`. `canHit('antiAir', e)` is true for the three aircraft and false for the rest.
  - `'deals 2.5× to aircraft'`: `damageMultiplier('antiAir', bomber)` is `2.5`.
  - `'is named by tier'`: `unitName('antiAir', 3)` and `unitName('antiAir', 5)` are `'Flak Gun'`, `unitName('antiAir', 6)` is `'Flak Half-track'`, `unitName('antiAir', 7)` is `'Missile Truck'`.
  - `'the Siege Works trains it from the Industrial age'`: player 0 with a finished `siegeWorks`, ample resources; at age 4, `validateCommand(world, 0, { kind: 'train', building, unit: 'antiAir' })` fails with `'Requires the Industrial Age'`; at age 5 it is ok.
  - `'leaves ground troops and buildings alone, and shoots an aircraft'`: owner 0 `antiAir` at tier 5 beside an enemy `light` and an enemy `barracks`, both within 3 tiles; `tick(world, [])` for 10 s: the light and the barracks keep full hp. Then spawn an enemy `bomber` 4 tiles away and tick 5 s: the bomber has lost hp.
  - `'refuses an order to attack a ground unit'`: `validateCommand(world, 0, { kind: 'attack', units: [aa.id], target: light.id })` is not ok.

- [ ] **Step 2: Run them to verify they fail**

Run: `node scripts/vitest.mjs run tests/air-defence.test.ts`
Expected: FAIL (tsc-level: `'antiAir'` is not a `UnitKind`; vitest reports the type error or undefined defs).

- [ ] **Step 3: Implement**
  - `UnitKind`: add `'antiAir'` after `'helicopter'`. It is not in `AIR_UNITS` or `NAVAL_UNITS`; `roleOf` returns `null` for it.
  - `UNIT_DEFS.antiAir` (starting numbers from the spec; Task 3 tunes them): names `['Flak Gun' ×6, 'Flak Half-track', 'Missile Truck']`, hp 120, damage 10, range 6, period 1.2, sight 9, speed 2.4, radius 0.45, cost `{ metal: 80, oil: 40 }`, trainTime 14, minAge 5, trainedAt `'siegeWorks'`, military true.
  - `UNIT_ACCEL.antiAir = 4`.
  - `BUILDING_DEFS.siegeWorks.trains = ['siege', 'antiAir']`.
  - `canHit`: an `antiAir` attacker hits only a unit target that `isAir` and is not a missile (the building clause and the general fall-through must not let it hit anything else).
  - `damageMultiplier`: `antiAir` against an aircraft returns `AA_VS_AIR`.
  - `acquireTarget`: an `antiAir` unit returns the nearest aircraft (as fighters do) and never a building.
  - If the attack command is not already refused through `canHit`, refuse it in `validateCommand` with the reason `'It fires only at aircraft'`.

- [ ] **Step 4: Run the tests and the type checks**

Run: `npx tsc --noEmit -p . && npx tsc --noEmit -p tsconfig.sim.json && node scripts/vitest.mjs run tests/air-defence.test.ts tests/combat.test.ts tests/battle-setup.test.ts`
Expected: all pass; the hash test still `e4bd53c1`.

- [ ] **Step 5: Commit** — `git add` the touched files; message `Air defence: the anti-aircraft unit`.

### Task 2: The SAM site

**Files:**
- Modify: `src/sim/types.ts` (`BuildingKind`)
- Modify: `src/sim/config.ts` (`BuildingDef.attack` gains `airOnly?: true`; `BuildingDef` gains `sight?: number`; `BUILDING_DEFS.samSite`)
- Modify: `src/sim/units/combat.ts` (`buildingFire`)
- Modify: `src/sim/units/agents.ts:143` (building sight)
- Modify: `src/game/snapshot.ts` (`BUILD_HOTKEYS.samSite = 'Y'`)
- Modify: every `Record<BuildingKind, …>` tsc lists (2D painter in `src/render/art/buildings.ts`, studio builders): reuse the `fort` entry for now; Task 5 replaces it
- Test: `tests/air-defence.test.ts`

**Interfaces:**
- Consumes: Task 1's `canHit`.
- Produces: `BuildingKind` member `'samSite'`; `BUILDING_DEFS.samSite.attack.airOnly === true`; `BUILDING_DEFS.samSite.sight`.

- [ ] **Step 1: Write the failing tests**, describe `'the SAM site'`:
  - `'is built from the Modern age'`: a citizen of player 0 with ample resources; `validateCommand` of a `build` of `samSite` fails with `'Requires the Modern Age'` at age 5 and is ok at age 6.
  - `'fires only at aircraft, never at a nuclear missile'`: a finished `samSite` of player 0 (age 6, military research 6); enemy `light` 4 tiles from its edge, enemy `missile` 5 tiles away (idle, so it does not fly off), enemy `bomber` 8 tiles away. Tick 6 s: the light and the missile keep full hp, the bomber has lost hp.
  - `'hits harder as its owner's age rises'`: one shot at a bomber by a site whose owner is at tier 6, and one by a site at tier 7; damage ratio equals `tierScale(7) / tierScale(6)` (1.15) within 1e-6.
  - `'sees as far as it fires'`: `BUILDING_DEFS.samSite.sight` is at least `BUILDING_DEFS.samSite.attack.range`, and after a tick with no other units of player 0 on the map, the tile 10 tiles from the site's edge is explored by player 0 (`exploredAt`).
  - `'does not fire while under construction'`: an unfinished site (progress 0.5) beside a bomber for 6 s: the bomber keeps full hp.

- [ ] **Step 2: Run them to verify they fail**

Run: `node scripts/vitest.mjs run tests/air-defence.test.ts`
Expected: FAIL (`'samSite'` is not a `BuildingKind`).

- [ ] **Step 3: Implement**
  - `BuildingKind`: add `'samSite'` after `'missileSilo'`.
  - `BUILDING_DEFS.samSite`: name `'SAM Site'`, size 2, hp 900, cost `{ metal: 150, oil: 100 }`, buildTime 24, minAge 6, resource null, slots 0, trains `[]`, attack `{ damage: 30, range: 10, period: 2, airOnly: true }`, sight 11.
  - `buildingFire`: with `atk.airOnly`, skip every candidate that is not an aircraft (missiles stay excluded by `canHit('building', …)`), and deal `atk.damage × tierScale(min(owner.age, owner.research.military)) × shots × walls × leadership` with no `GROUND_VS_AIR` penalty. Other buildings fire exactly as today.
  - `agents.ts:143`: a building reveals `(BUILDING_DEFS[e.kind].sight ?? BUILDING_SIGHT) + e.size / 2`.
  - `BUILD_HOTKEYS.samSite = 'Y'`.

- [ ] **Step 4: Run the tests**

Run: `npx tsc --noEmit -p . && npx tsc --noEmit -p tsconfig.sim.json && node scripts/vitest.mjs run tests/air-defence.test.ts tests/combat.test.ts tests/battle-setup.test.ts tests/hud.test.ts`
Expected: all pass.

- [ ] **Step 5: Commit** — message `Air defence: the SAM site`.

### Task 3: Balance

**Files:**
- Create: `tests/air-defence-balance.test.ts`
- Modify: `src/sim/config.ts` (the numbers of `UNIT_DEFS.antiAir`, `BUILDING_DEFS.samSite`, `AA_VS_AIR`)

**Interfaces:**
- Consumes: Tasks 1 and 2.

Each scenario runs in `emptyWorld(flatMap())`, both players at the given age with `research.military` equal to it, units spawned with `spawnUnit(world, owner, kind, x, y, tier)`, the attackers given an `attack` or `attackMove` order onto the defenders, and `tick(world, [])` until one side has no unit (or the target falls), capped at 180 s. Run every scenario at tier 6 and at tier 7 (`for (const tier of [6, 7])`).

- [ ] **Step 1: Write the tests** (from spec goal 3):
  - `'4 anti-aircraft beat 4 bombers that attack them, with at least 2 left'`.
  - `'4 anti-aircraft beat 4 gunships that attack them'`.
  - `'a lone SAM site shoots down at least 2 of 4 bombers sent at it'`: count bombers dead when the site falls or the bombers are gone.
  - `'4 heavy infantry beat 4 anti-aircraft units'`.
  - `'8 bombers bring down a city guarded by 2 SAM sites, losing at least 4'`: player 1's finished city with two finished SAM sites beside it; the bombers attack the city; the city ends `reduced` and at least 4 bombers are dead.

- [ ] **Step 2: Run them**

Run: `node scripts/vitest.mjs run tests/air-defence-balance.test.ts`
Expected: some fail with the starting numbers (the spec's reviewer estimated the lone site dies to about 5 bomber hits after about 3 shots).

- [ ] **Step 3: Tune** the numbers in `config.ts` until all pass at both tiers. Prefer the smallest changes; keep anti-aircraft cost within metal 60–120 and oil 30–80, and the SAM site's cost unchanged. Ledger every final number as a ruling.

- [ ] **Step 4: Run the tests and the AI and air suites**

Run: `node scripts/vitest.mjs run tests/air-defence-balance.test.ts tests/air-defence.test.ts tests/combat.test.ts tests/ai.test.ts`
Expected: all pass.

- [ ] **Step 5: Commit** — message `Air defence: balance`.

### Task 4: The AI

**Files:**
- Modify: `src/sim/ai/brain.ts` (`wantedBuilding`, `trainArmy`, a new `trainAntiAir`, `commandArmy`, a new exported `countsTowardArmy`)
- Test: `tests/ai-air-defence.test.ts` (new)

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces: `export function countsTowardArmy(u: Unit): boolean` (false for `antiAir`, true for every other military unit); `const AA_MAX = 6`; `const AIR_PER_AA = 2`.

- [ ] **Step 1: Write the failing tests**, each with an AI player built as in `tests/ai.test.ts` or an `emptyWorld` with `players[0].ai = 'normal'`, driving `runAi(world, 0, (cmd) => …)` and recording the commands:
  - `'trains anti-aircraft at the Siege Works when the enemy has aircraft'`: AI at age 5 with a finished `siegeWorks`, ample resources, no anti-aircraft; enemy has 4 fighters. A `train` of `antiAir` at the siege works is issued.
  - `'trains about one per two enemy aircraft, at most 6'`: with 4 enemy aircraft and 2 anti-aircraft already, no `antiAir` train is issued; with 20 enemy aircraft and 6 anti-aircraft, none is issued.
  - `'trains none when the enemy has no aircraft'`.
  - `'builds a SAM site in the Modern age once the enemy has aircraft or an airfield'`: AI at age 6 with the buildings `wantedBuilding` asks for before it, an enemy airfield and no enemy aircraft: a `build` of `samSite` is issued; with a SAM site already, none.
  - `'anti-aircraft do not count toward the army'`: `countsTowardArmy` of an `antiAir` is false and of a `heavy` true.
  - `'anti-aircraft march with the army when it attacks'`: AI with `armyTarget` ground units and 2 anti-aircraft, an enemy city and no enemy military; the issued `attackMove` includes the anti-aircraft ids.

- [ ] **Step 2: Run them to verify they fail**

Run: `node scripts/vitest.mjs run tests/ai-air-defence.test.ts`
Expected: FAIL (`countsTowardArmy` not exported; no `antiAir` trains or `samSite` builds).

- [ ] **Step 3: Implement**
  - `trainAntiAir(ctx)`, called from `trainArmy` beside `trainAir`: from `UNIT_DEFS.antiAir.minAge`, with a finished siege works whose queue is under 2, train one when `have('antiAir') < Math.min(AA_MAX, Math.ceil(enemyAir / AIR_PER_AA))`, `enemyAir` counted from `ctx.enemyMilitary` as in `trainAir`.
  - `wantedBuilding`: after the airfield line, `samSite` when `p.age >= 6`, none built yet, and the enemy has an aircraft (`ctx.enemyMilitary`) or a hostile `airfield` exists. Placement uses the existing `build`/`siteFor` path.
  - `trainArmy`'s `room` and `commandArmy`'s `army.length < armyTarget(ctx)`, `army.length < 3` and the `mine` sum use only units for which `countsTowardArmy` is true; every order still sends the whole `army`, anti-aircraft included.

- [ ] **Step 4: Run the tests and the AI suites**

Run: `node scripts/vitest.mjs run tests/ai-air-defence.test.ts tests/ai.test.ts tests/ffa.test.ts tests/battle-ai.test.ts tests/battle-setup.test.ts`
Expected: all pass, hash unchanged.

- [ ] **Step 5: Commit** — message `Air defence: the AI`.

### Task 5: Models

**Files:**
- Create: `src/render/studio/airdefence3d.ts`
- Modify: `src/render/studio/units3d.ts` (`figure()` case `'antiAir'`, `vehicle()`, `normalPose()`)
- Modify: the studio building index that maps `BuildingKind` to a `Builder` (where `late3d.ts`'s `missileSilo` is wired)
- Modify: `src/render/art/units.ts` and `src/render/art/buildings.ts` (2D fallback painters and per-kind tables, replacing Task 1–2 placeholders)
- Modify: `src/game/scenarios.ts` (the `air` demo shows the three anti-aircraft tiers and a SAM site)

**Interfaces:**
- Produces: `export function antiAirModel(k: Kit, age: number, pose: Pose): THREE.Group` and `export const samSite: Builder`.

- [ ] **Step 1: Build the models**, original designs in the project's realistic style with team colour on a panel or stripe:
  - age 5 and below, Flak Gun: a towed twin-barrelled gun on a two-wheeled carriage when moving; when standing or firing, the same gun lowered on its outriggers inside a low ring of sandbags with two ammunition boxes.
  - age 6, Flak Half-track: a half-track (wheels front, tracks behind) with a twin gun mount on the open rear bed.
  - age 7, Missile Truck: a six-wheeled truck with a box launcher of four missile tubes on a turntable on the rear bed.
  - SAM site: a square concrete platform with a turntable launcher carrying two missiles on rails, raised at about 35°; a ring of sandbags with one gap; a stack of ammunition crates and a small radar dish on a post.

- [ ] **Step 2: Wire them**: `figure()` returns `antiAirModel` for `'antiAir'`; `vehicle('antiAir', age)` is true for age 6 and up; the SAM builder is registered for `'samSite'`; the 2D fallback painters draw a simple recognisable shape for each.

- [ ] **Step 3: Verify by eye**: `npx tsc --noEmit -p .`, `npm run lint`, then open the `air` demo in the dev server (the user runs it on port 5173) and screenshot the three tiers and the site in two directions. Ledger what was checked. If no browser is available, ledger that and ask the user to check.

- [ ] **Step 4: Commit** — message `Air defence: models`.

### Task 6: Sound, shot effects and help notes

**Files:**
- Modify: `src/audio/sound.ts` (`attackSound`, two new synth sounds `'flak'` and `'launch'`)
- Modify: `src/render/layers/effects.ts` (a `'rocket'` `FxKind`; flak shells burst at the target)
- Modify: `src/game/snapshot.ts` (train and build action `note`, the selected SAM site's `note`)
- Test: `tests/audio.test.ts` or the existing test of `attackSound` (find it with `grep -rn attackSound tests`), `tests/hud.test.ts`

**Interfaces:**
- Consumes: the `attack` event `{ from, to, ranged }`; the sound and effect code look up the shooter's kind (a building's `kind` for a SAM site).

- [ ] **Step 1: Write the failing tests**:
  - `attackSound('antiAir', true, 5)` and `(…, 6)` are `'flak'`; `attackSound('antiAir', true, 7)` is `'launch'`; `attackSound('samSite', true, 6)` is `'launch'`; `attackSound('building', true, 6)` is still `'cannon'`.
  - HUD: the Siege Works' train action for `antiAir` has `note` `'Fires only at aircraft'`; the citizen's build action for `samSite` has the same note; a selected SAM site's `note` is `'Fires only at aircraft'`.

- [ ] **Step 2: Run them to verify they fail**

Run: `node scripts/vitest.mjs run tests/hud.test.ts` plus the sound test file
Expected: FAIL.

- [ ] **Step 3: Implement**: `attackSound` takes the building's kind for a SAM site (the caller passes `'samSite'` instead of `'building'` for it); `'flak'` is two quick low cracks, `'launch'` a rising whoosh, both synthesised like the others. Effects: a shot from a Missile Truck or SAM site draws a `'rocket'` (a small missile with a fading smoke trail from shooter to target); a Flak Gun or Half-track shot draws a `'shell'` that bursts at the target. The notes as tested.

- [ ] **Step 4: Run all the gates**

Run: `npx tsc --noEmit -p . && npx tsc --noEmit -p tsconfig.sim.json && npm run lint && node scripts/vitest.mjs run && npm run build`
Expected: all pass, hash unchanged.

- [ ] **Step 5: Commit** — message `Air defence: sound, effects and help`.
