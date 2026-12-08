# World Campaign: the rescue battle. Implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the player fight an ambush on an ally's convoy as a 20-minute battle: bring the wagons or the general to the city. Also put generals and stored supply wagons into fought conquest and defence battles.

**Architecture:**
- **A third battle goal, `rescue`, in `src/sim/battle.ts`.** It sits beside conquest and defence, with its own set-up and its own end rules in `updateBattle`. It reuses the clock, saves, retreat, the result path and the survivors.
- **`BattleSide` can carry generals and supply wagons**, placed whatever the side's age.
- **The battle AI** (`src/sim/ai/brain.ts` `battleArmy`) gets a rescue branch that hunts the convoy.
- **`src/campaign/fought.ts`** turns a rescue `PendingBattle` into a set-up and a finished rescue world into a `BattleResult` with `arrived`. Plan A already settles that result.

**Tech Stack:** TypeScript strict, Vitest (node), deterministic fixed-tick sim, React HUD.

**Spec:** `docs/superpowers/specs/2026-12-08-world-campaign-rescue-design.md`, the sections "The rescue battle" and "The payoff" (fought parts). Plan A (`docs/superpowers/plans/2026-12-08-campaign-alliances.md`) is merged.

## Global Constraints

- **Normal matches play exactly as before.** The recorded hash `e4bd53c1` in `tests/battle-setup.test.ts` stays. Conquest and defence battles without generals or wagons set up exactly as before (the existing battle-setup tests are unchanged).
- **The rescue battle:**
  - The clock is **20 minutes**: `BATTLE_LIMIT.rescue = 1200`.
  - **The ground** is the province's seed, inland or coastal.
  - **Your city** stands at your start, sized by level, with **no economy**, no forts and no citizens.
  - **The convoy and your escort** start together about **80 tiles** from the city (`RESCUE_ROUTE = 80`), on the line towards the other start.
  - **The ambush force** waits in **two groups** beside the route, in its middle third. The enemy has no city and no camp.
  - **No economy:** both sides have `battleStock` stockpiles, but there are no citizens and no buildings except your city.
- **Arrival:** a convoy unit (a wagon, the general or an ally soldier) **arrives** when it comes within **6 tiles** of the city's centre (`ARRIVE_RADIUS = 6`). It then enters the city: it leaves the field and is safe. Arrived units count as arrived for the rest of the battle.
- **The end rules.** Checked each tick, after arrivals:
  - **Supply convoy:** you win when ⌈0.6 × wagons⌉ have arrived (`RESCUE_SHARE` from `src/campaign/config.ts`, passed in as `need`). You lose when wagons arrived + wagons alive < `need`.
  - **Escort (troops):** you win when the general arrives. You lose when he is dead.
  - **Either kind:** the clock running out loses. A retreat loses. Your city taken loses. The ambush force being wiped out ends nothing.
- **Victory reasons** gain `'rescued'` (the convoy's side won), `'ambushed'` (the convoy was destroyed) and `'late'` (the clock ran out). In a rescue, `world.battle.attacker` is the ambusher and `defender` is the convoy's side, as in the campaign's `PendingBattle`.
- **The HUD goal:** "Bring 4 of 6 wagons to Ostrava within 20:00" or "Bring the general to Ostrava within 20:00", plus a progress line ("2 of 4 wagons in" / "The general is on the road").
- **The end texts, your side:**
  - won: `` `The convoy reached ${p}.` ``;
  - lost (supplies): `` `Too few wagons are left to reach ${p}.` ``;
  - lost (troops): `'The general has fallen.'`;
  - late: `` `The convoy did not reach ${p} in time.` ``.
- **Generals and wagons in conquest and defence battles:**
  - A side's generals stand with its army and are veterans: survivors go back to the campaign.
  - An attack carrying stores starts with that many supply wagons beside its army, and with its stockpiles raised by half (`× 1.5`, rounded down). The wagons don't go back.
  - All of these are placed whatever the side's age. Training keeps its age rules.
- **Code conventions:**
  - Never run Prettier with defaults (single quotes, 160 columns).
  - The files are LF in `src` and `tests`.
  - No commits unless the user asks.
  - Work on branch `feature/rescue-battle`.
- **Gates:**
  - `npx tsc --noEmit -p .`
  - `npx tsc --noEmit -p tsconfig.sim.json`
  - `npm run lint`
  - `node scripts/vitest.mjs run`
  - `npm run build`

## Review Focus

1. **The last needed wagon arrives on the same tick the clock runs out, or the same tick another wagon dies.** Arrivals are counted first, so the rescue is won.
2. **Every wagon still on the field is killed after enough have arrived.** That's a win, not a loss: arrived wagons count.
3. **An escort that includes the player's own general** (from the garrison). He's an escort veteran, not cargo. Only the ally's general arriving wins a troops rescue, and the player's general goes home as an escort survivor.
4. **A rescue battle saved mid-way and loaded.** It resumes with the same arrived list and plays on to the same hash.
5. **The ambushing AI has no buildings at all.** Its turn never throws, and it never issues a refused command that stops it hunting.

Each line has a test in the task that owns it: Task 4 (1, 2), Task 6 (3), Task 4 (4), Task 5 (5).

---

### Task 1: Generals and wagons on a battle side

**Files:**
- Modify: `src/sim/battle.ts`
- Test: `tests/battle-setup.test.ts`

**Interfaces:**
- **Produces:**
  - `BattleSide` gains:
    - `generals?: number`;
    - `wagons?: number`;
    - `supplied?: boolean` (stockpiles × 1.5, rounded down).
  - `export type VeteranKind = MilitaryRole | 'general'`. `BattleState.veterans[].kind` becomes `VeteranKind`.
  - **`standArmy`** places, in order, the soldiers (`MILITARY_ROLES`), then the generals, then the wagons, all on the same nearest tiles. Generals are veterans; wagons are not. All count in `extraPop`. Units are spawned with `spawnUnit` regardless of `minAge`.

- [ ] **Step 1: Write the failing test**

```ts
it('a side may bring generals and supply wagons, in any age; wagons are no veterans; supplied stock is half again', () => {
  const w = createWorld(battleSetup({ sides: [{ age: 0, army: { light: 4 }, generals: 1, wagons: 3, supplied: true }, { age: 0, army: { light: 4 } }] }));
  const mine = units(w, 0);
  expect(mine.filter((u) => u.kind === 'general')).toHaveLength(1);
  expect(mine.filter((u) => u.kind === 'supply')).toHaveLength(3);
  expect(w.battle!.veterans.filter((v) => v.owner === 0).map((v) => v.kind).sort()).toEqual(['general', 'light', 'light', 'light', 'light']);
  const stock = battleStock(0);
  expect(w.players[0]!.stored.food).toBe(Math.floor(stock.food * 1.5));
  expect(w.players[1]!.stored.food).toBe(stock.food);
  expect(w.battle!.extraPop[0]).toBeGreaterThanOrEqual(8);
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `node scripts/vitest.mjs run tests/battle-setup.test.ts`
Expected: FAIL. No general or supply units are placed.

- [ ] **Step 3: Implement as in Interfaces**

- [ ] **Step 4: Run it**

Run: `node scripts/vitest.mjs run tests/battle-setup.test.ts tests/campaign-fought.test.ts`
Expected: PASS, including "a normal match plays exactly as before".

---

### Task 2: Generals and stores in fought campaign battles

**Files:**
- Modify: `src/campaign/fought.ts`
- Test: `tests/campaign-fought.test.ts`

**Interfaces:**
- **Consumes:** Task 1's `BattleSide.generals`, `wagons` and `supplied`.
- **Produces:**
  - **`battleSetup` (conquest and defence):**
    - each side's `army` without `general`, and `generals: army.general` (only when > 0);
    - the attacker's side gets `wagons: b.stores` and `supplied: true` when `b.stores > 0`.
    - Plan A's "generals sit out" code goes: `onField` and `withGenerals` are removed.
  - **`battleResult`:** survivors count `general` veterans like any kind (no special case).

- [ ] **Step 1: Write the failing tests**

```ts
it('a general fights in the battle and only comes back if he survives', () => {
  const { c } = pendingCampaign('attack');
  c.pending!.army.general = 1;
  const setup = battleSetup(c, c.pending!);
  expect(setup.battle!.sides[0]).toMatchObject({ generals: 1 });
  expect(setup.battle!.sides[0]!.army.general).toBeUndefined();
  const s = new Session(setup);
  const general = [...s.world.entities.values()].find((e) => e.type === 'unit' && e.owner === 0 && e.kind === 'general')!;
  removeEntity(s.world, general.id); // killed
  s.world.victory.winner = 1;
  s.world.victory.reason = 'held';
  expect(battleResult(c, c.pending!, s.world).attackerSurvivors.general).toBeUndefined();
});

it('an attack with stores brings that many supply wagons and half again the stockpiles', () => {
  const { c } = pendingCampaign('attack');
  c.pending!.stores = 6;
  expect(battleSetup(c, c.pending!).battle!.sides[0]).toMatchObject({ wagons: 6, supplied: true });
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `node scripts/vitest.mjs run tests/campaign-fought.test.ts`
Expected: FAIL. `generals` is undefined; the general is added back by `withGenerals`.

- [ ] **Step 3: Implement as in Interfaces**

- [ ] **Step 4: Run them**

Run: `node scripts/vitest.mjs run tests/campaign-fought.test.ts tests/campaign-flow.test.ts`
Expected: PASS.

---

### Task 3: The rescue set-up

**Files:**
- Modify: `src/sim/battle.ts`
- Test: `tests/battle-rescue.test.ts` (new), plus a `rescueSetup(over)` helper in `tests/helpers.ts`

**Interfaces:**
- **Produces, in `src/sim/battle.ts`:**
  - `BattleGoal = 'conquest' | 'defence' | 'rescue'`. `BATTLE_LIMIT.rescue = 1200`.
  - `export interface RescueSetup { cargo: 'supplies' | 'troops'; wagons: number; generals: number; troops: BattleArmy; need: number }`. `BattleSetup.rescue?: RescueSetup`.
    - The escort is `sides[defender]` (its army and its own generals).
    - The ambush is `sides[attacker].army`.
  - `export type CargoKind = MilitaryRole | 'general' | 'supply'`.
  - `export interface RescueState { cargo: 'supplies' | 'troops'; need: number; wagons: number; convoy: { id: EntityId; kind: CargoKind }[]; arrived: { id: EntityId; kind: CargoKind }[] }`.
    - `convoy` lists the ally's units still on the field (wagons, or the general and the soldiers).
    - `arrived` lists those that entered the city.
  - `BattleState.rescue?: RescueState`. For a rescue, `BattleState.camp` is `-1`.
  - `export const RESCUE_ROUTE = 80`, `export const ARRIVE_RADIUS = 6`.
  - **`createBattle` with `goal === 'rescue'`** calls `createRescue(world, gen, b)`:
    - Your city is placed at `gen.starts[defender]`, promoted when level 3. There's no economy and no forts.
    - The convoy start is the passable tile nearest the point `RESCUE_ROUTE` tiles from the city's centre, towards `gen.starts[attacker]`.
    - The convoy (wagons, or the general and soldiers) stands there with the escort (soldiers, then the escort's generals). The escort are veterans; the convoy units are not veterans.
    - **The ambush** is split into two halves: per kind, `ceil(n/2)` to the first group, the rest to the second.
      - The first group stands 12 tiles to one side of the route at 0.45 of the way from the convoy start to the city.
      - The second stands 12 tiles to the other side at 0.6 of the way.
      - Both are veterans.
    - `extraPop` counts every unit placed.

- [ ] **Step 1: Write the failing tests in `tests/battle-rescue.test.ts`**

```ts
it('a rescue: your city at your start, the convoy and escort about 80 tiles away, two ambush groups between', () => {
  const w = createWorld(rescueSetup());
  const city = buildings(w, 0, 'city');
  expect(city).toHaveLength(1);
  expect(buildings(w, 1)).toHaveLength(0);
  expect(buildings(w, 0)).toHaveLength(1); // no economy, no forts
  expect(units(w, 0).filter((u) => u.kind === 'citizen')).toHaveLength(0);
  const cc = buildingCenter(city[0]!);
  const wagons = units(w, 0).filter((u) => u.kind === 'supply');
  expect(wagons).toHaveLength(6);
  for (const u of wagons) expect(Math.hypot(u.x - cc.x, u.y - cc.y)).toBeGreaterThan(70);
  const ambush = units(w, 1);
  expect(ambush).toHaveLength(8);
  for (const u of ambush) {
    const d = Math.hypot(u.x - cc.x, u.y - cc.y);
    expect(d).toBeGreaterThan(20);
    expect(d).toBeLessThan(60);
  }
  expect(w.battle!.rescue).toMatchObject({ cargo: 'supplies', need: 4, wagons: 6, arrived: [] });
  expect(w.battle!.rescue!.convoy.map((v) => v.kind)).toEqual(Array(6).fill('supply'));
  expect(w.battle!.camp).toBe(-1);
});

it('a troop convoy: the general and the ally soldiers are the convoy, the escort are veterans', () => {
  const w = createWorld(rescueSetup({ rescue: { cargo: 'troops', wagons: 0, generals: 1, troops: { light: 3 }, need: 1 } }));
  expect(w.battle!.rescue!.convoy.map((v) => v.kind).sort()).toEqual(['general', 'light', 'light', 'light']);
  expect(w.battle!.veterans.filter((v) => v.owner === 0).length).toBe(4); // the escort of rescueSetup
});
```

`rescueSetup(over)` in `tests/helpers.ts` is like `battleSetup`, with:
- `goal: 'rescue'`, `attacker: 1`, `limit: 1200`, `ground: 'inland'`;
- `sides: [{ age: 2, army: { light: 4 } }, { age: 2, army: { light: 5, ranged: 3 } }]`;
- `rescue: { cargo: 'supplies', wagons: 6, generals: 0, troops: {}, need: 4 }`.

- [ ] **Step 2: Run them and watch them fail**

Run: `node scripts/vitest.mjs run tests/battle-rescue.test.ts`
Expected: FAIL. `'rescue'` is not a goal; there is no `rescue` state.

- [ ] **Step 3: Implement `createRescue` as in Interfaces**

- [ ] **Step 4: Run them, and the battle and save suites**

Run: `node scripts/vitest.mjs run tests/battle-rescue.test.ts tests/battle-setup.test.ts tests/save.test.ts`
Expected: PASS.

---

### Task 4: Arrival and the rescue's end

**Files:**
- Modify: `src/sim/battle.ts` (`updateBattle`), `src/sim/world.ts` (victory reasons)
- Test: `tests/battle-rescue.test.ts`

**Interfaces:**
- **Consumes:** Task 3's `RescueState`.
- **Produces:**
  - `world.victory.reason` gains `'rescued' | 'ambushed' | 'late'`.
  - **`updateBattle` with `b.rescue`,** run each tick:
    1. Every convoy unit within `ARRIVE_RADIUS` of the city centre moves from `convoy` to `arrived` and is removed (`removeEntity`). Units dead or no longer the defender's drop out of `convoy`.
    2. If the city is gone or not the defender's: the attacker wins with `'taken'`.
    3. **Supplies:** arrived wagons ≥ `need` means the defender wins with `'rescued'`. Arrived plus convoy wagons < `need` means the attacker wins with `'ambushed'`.
    4. **Troops:** a `general` in `arrived` means the defender wins with `'rescued'`. No `general` in `convoy` or `arrived` means the attacker wins with `'ambushed'`.
    5. When the clock runs out (the existing test), the attacker wins with `'late'`.
  - The conquest and defence rules are unchanged, and the camp check is skipped for a rescue.

- [ ] **Step 1: Write the failing tests**

```ts
it('wagons that reach the city enter it; enough of them win the rescue', () => {
  const s = new Session(rescueSetup());
  const cc = buildingCenter(buildings(s.world, 0, 'city')[0]!);
  const wagons = units(s.world, 0).filter((u) => u.kind === 'supply');
  for (const u of wagons.slice(0, 4)) { u.x = cc.x + 3; u.y = cc.y; }
  s.run(1);
  expect(s.world.battle!.rescue!.arrived).toHaveLength(4);
  for (const u of wagons.slice(0, 4)) expect(s.world.entities.has(u.id)).toBe(false);
  expect(s.world.victory).toMatchObject({ winner: 0, reason: 'rescued' });
});

it('too few wagons left to make the share loses; arrived ones still count', () => {
  const s = new Session(rescueSetup());
  const cc = buildingCenter(buildings(s.world, 0, 'city')[0]!);
  const wagons = units(s.world, 0).filter((u) => u.kind === 'supply');
  for (const u of wagons.slice(0, 2)) { u.x = cc.x + 3; u.y = cc.y; }
  s.run(1);
  expect(s.world.victory.winner).toBe(-1);
  removeEntity(s.world, wagons[2]!.id); // 2 in + 3 alive = 5 ≥ 4
  s.run(1);
  expect(s.world.victory.winner).toBe(-1);
  removeEntity(s.world, wagons[3]!.id); // 2 in + 2 alive = 4 ≥ 4
  removeEntity(s.world, wagons[4]!.id); // 2 in + 1 alive = 3 < 4
  s.run(1);
  expect(s.world.victory).toMatchObject({ winner: 1, reason: 'ambushed' });
});

it('the last needed wagon arriving as the others die, or as the clock ends, still wins', () => {
  // 3 arrived, the 4th placed inside ARRIVE_RADIUS, the 5th and 6th removed, world.tick set to the last tick of the clock: winner 0, 'rescued'
});

it('a troop convoy is won when the general arrives, lost when he dies', () => { /* two worlds */ });

it('the clock running out loses the rescue; wiping out the ambush does not end it', () => {
  // remove every unit of player 1: winner stays -1 after s.run(1); then set world.tick to the limit: winner 1, 'late'
});

it('a rescue saved mid-way resumes with what has arrived, and plays on the same', () => {
  // arrive 2 wagons, s.run(30); save, load; expect battle.rescue toEqual; run both 300 ticks; hashes equal
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `node scripts/vitest.mjs run tests/battle-rescue.test.ts`
Expected: FAIL. Nothing arrives, and the camp check ends the battle at once.

- [ ] **Step 3: Implement as in Interfaces**

- [ ] **Step 4: Run them**

Run: `node scripts/vitest.mjs run tests/battle-rescue.test.ts tests/battle-setup.test.ts tests/campaign-fought.test.ts`
Expected: PASS.

---

### Task 5: The ambush hunts the convoy

**Files:**
- Modify: `src/sim/ai/brain.ts` (`battleArmy`)
- Test: `tests/battle-rescue.test.ts`

**Interfaces:**
- **Consumes:** `world.battle.rescue.convoy`.
- **Produces, in `battleArmy` for the attacker when `b.rescue`:**
  - **It springs** when a convoy unit comes within `AMBUSH_SPRING = 24` tiles of any of its units, or after `AMBUSH_WAIT = 60` seconds. The tick is kept in `ctx.state` (`sprungAt`), as the rally does.
  - **Before it springs,** units only fight what comes within their own reach. It issues no orders.
  - **Once sprung,** each unit not already attacking a convoy unit attacks the convoy unit nearest to it (`{ kind: 'attack', units, target }`).
  - **With no convoy unit left on the field,** idle units attack-move to the centroid of the defender's units, and otherwise do nothing.
  - It never targets units that have arrived (they have left the field).
- The rescue branch returns before the existing attacker and defender code. The existing `battleArmy` behaviour is unchanged for conquest and defence.

- [ ] **Step 1: Write the failing tests**

```ts
it('once sprung, the ambush goes for the wagons, not the escort', () => {
  const s = new Session(rescueSetup());
  s.run(Math.round(70 / DT)); // past AMBUSH_WAIT, the player idle
  const convoy = new Set(s.world.battle!.rescue!.convoy.map((v) => v.id));
  const orders = units(s.world, 1).map((u) => u.order);
  expect(orders.some((o) => o.type === 'attack')).toBe(true);
  for (const o of orders) if (o.type === 'attack') expect(convoy.has(o.target)).toBe(true);
});

it('an ambush with no buildings plays on without refused commands', () => {
  // run 120 s; expect the AI's refusal counter for player 1 to stay 0 (use the brain's existing debug counter, or that no 'reject' event for player 1 is in world.events)
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `node scripts/vitest.mjs run tests/battle-rescue.test.ts`
Expected: FAIL. With no camp, `battleArmy` returns early or drives at the city.

- [ ] **Step 3: Implement as in Interfaces**

- [ ] **Step 4: Run them, and the AI and battle suites**

Run: `node scripts/vitest.mjs run tests/battle-rescue.test.ts tests/battle-setup.test.ts tests/ai.test.ts`
Expected: PASS. The normal-match hash is unchanged.

---

### Task 6: Rescues from the campaign: set-up and result

**Files:**
- Modify: `src/campaign/fought.ts`
- Test: `tests/campaign-fought.test.ts`

**Interfaces:**
- **Consumes:** Tasks 3 and 4; Plan A's `PendingBattle.rescue` and `BattleResult.arrived`.
- **Produces:**
  - **`battleSetup` for `kind === 'rescue'`:**
    - The human is the defender (player 0); the ambusher is the attacker (player 1).
    - `sides[0]` is `{ age, army: escort without general, generals: escort.general }`. `sides[1]` is `{ age, army: b.army }`.
    - `rescue` is `{ cargo: help, wagons, generals: troops.general ?? 0, troops: troops without general, need: help === 'supplies' ? ceil(RESCUE_SHARE × wagons) : 1 }`.
    - `place` is the province's name, with `ground`, `level` and `limit: BATTLE_LIMIT.rescue`; `forts: 0`, `good: null`.
  - **`battleResult` for a rescue:**
    - `winner` comes from `world.victory`.
    - `attackerSurvivors` are the ambush veterans alive.
    - `defenderSurvivors` are the escort veterans alive, the player's own general included.
    - `arrived` is `{ wagons: count of 'supply' in rescue.arrived, troops: the other arrived kinds as an Army }`.
    - `fortsLeft` is the province's forts.

- [ ] **Step 1: Write the failing tests**

```ts
it('a rescue is set up from the campaign: escort and convoy for the player, the ambush for the AI', () => {
  // build a waiting supplies ambush as tests/campaign-flow.test.ts does (allyCampaign, askHelp, convoyArrives)
  // expect setup.battle toMatchObject { goal: 'rescue', attacker: 1, limit: 1200, rescue: { cargo: 'supplies', wagons: 6, need: 4 } }
});

it("a fought rescue's result: arrivals, escort survivors and the player's own general", () => {
  // escort { light: 4, general: 1 }; troops convoy; arrive the ally general and 2 soldiers by placing them at the city and s.run(1)
  // battleResult → winner 'defender', arrived.troops { general: 1, light: 2 }, defenderSurvivors includes general: 1 (the escort's own)
  // settleBattle through flow: the province's garrison gains the arrived troops and the escort survivors
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `node scripts/vitest.mjs run tests/campaign-fought.test.ts`
Expected: FAIL with "A rescue is not fought yet".

- [ ] **Step 3: Implement as in Interfaces**

- [ ] **Step 4: Run the campaign set**

Run: `node scripts/vitest.mjs run tests/campaign-`
Expected: PASS.

---

### Task 7: The HUD, the end texts, Fight on the prompt, and a dev rescue

**Files:**
- Modify: `src/game/snapshot.ts` (`hudBattle`, `hudVictory`), `src/ui/VictoryUi.tsx`, `src/ui/CampaignPanels.tsx` (`BattlePrompt`), `src/game/scenarios.ts` (`devBattle`), `src/ui/App.tsx`
- Test: `tests/battle-rescue.test.ts`, `tests/campaign-ui.test.ts`

**Interfaces:**
- **Consumes:** Tasks 3–6.
- **Produces:**
  - **`HudBattle` gains `progress: string | null`.** For a rescue:
    - `goal` is "Bring 4 of 6 wagons to X within 20:00" or "Bring the general to X within 20:00" (`battleClock(limit)`);
    - `progress` is "2 of 4 wagons in", or "The general is on the road" / "The general is in X";
    - `youAttack` is false for the convoy's side.
    - `BattleClock` shows `progress` under the goal.
  - **`HudVictory` gains `rescue: 'supplies' | 'troops' | null`.** `battleEnd` handles:
    - `'rescued'`: won, `` `The convoy reached ${p}.` ``; lost, `` `The convoy reached ${p}.` ``;
    - `'ambushed'`: lost, `` `Too few wagons are left to reach ${p}.` `` or `'The general has fallen.'`; won, `'The convoy is destroyed.'`;
    - `'late'`: lost, `` `The convoy did not reach ${p} in time.` ``; won, `'The convoy never arrived.'`.
  - **`BattlePrompt` on a rescue** shows **Fight** (primary, autofocused) and **Auto-resolve**, like any battle.
  - **`devBattle(seed, defend, rescue?: 'supplies' | 'troops')`.** `App` reads `?battle=<seed>&rescue` and `&rescue=troops` for checking by eye.

- [ ] **Step 1: Write the failing tests**

```ts
it('the HUD states the rescue goal and how many wagons are in', () => {
  const s = new Session(rescueSetup());
  expect(hudBattle(s.world, 0)).toMatchObject({ goal: 'Bring 4 of 6 wagons to Ostrava within 20:00', progress: '0 of 4 wagons in', youAttack: false });
});

it('the end of a rescue reads from the convoy side', () => {
  // a world ended 'rescued' (winner 0): html of GameOver contains 'The convoy reached Ostrava.'
  // a troops world ended 'ambushed' (winner 1): 'The general has fallen.'
});
```

In `tests/campaign-ui.test.ts`, change the Plan A test "the rescue prompt … offers only auto-resolve" to expect both `>Fight<` and `Auto-resolve`.

- [ ] **Step 2: Run them and watch them fail**

Run: `node scripts/vitest.mjs run tests/battle-rescue.test.ts tests/campaign-ui.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement as in Interfaces**

- [ ] **Step 4: Run all the gates**

Run each gate from Global Constraints.
Expected: all pass.

- [ ] **Step 5: Check by eye in the running game**

Open `http://localhost:5317/?battle=3&rescue` and `…&rescue=troops` with the DevTools driver. Check:
- the goal and progress lines;
- the city at one end and the convoy with its escort far off;
- the ambush springing and going for the wagons;
- moving wagons into the city: the count goes up and they leave the field;
- the end text.

Then play one rescue from the campaign screen: a prepared save with an ambush waiting, **Fight**, retreat, and the result card.
Expected: everything reads, and the battle returns to the campaign with the result applied.
