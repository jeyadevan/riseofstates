# World Campaign: spy missions and overthrow. Implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** From the world map, the player sends a spy into an enemy province. The spy mission is a battle where the spy turns soldiers for free, plants bombs that explode, and captures the city. A win overthrows the province's rule: it becomes the player's.

**Architecture:**
- **A fourth battle goal, `spy`, in `src/sim/battle.ts`.** The defender's half reuses `createBattle`. The attacker gets a hideout fort and five spies (changed after execution at the user's request). The end rules live in `updateBattle`.
- **Spy-mission rules** (free bribes, bombs with a fuse, a shorter rest, free spies from the hideout, no attrition) are gated by one helper, `inSpyMission(world, player)`. Normal matches never reach them.
- **The campaign** gains a `spy` command, a `'spy'` pending battle, auto-resolve odds, and the overthrow and alert in `applyBattleResult`. `fought.ts` and `flow.ts` carry it to and from the battle.

**Tech Stack:** TypeScript strict, Vitest (node), deterministic fixed-tick sim, React HUD, Canvas 2D render.

**Spec:** `docs/superpowers/specs/2026-12-09-world-campaign-spy-mission-design.md`.

## Global Constraints

- **Normal matches play exactly as before.** The recorded hash `e4bd53c1` in `tests/battle-setup.test.ts` stays. Conquest, defence and rescue battles set up and end as before. Outside a spy mission, a bribe costs metal and sabotage stops the building for `SABOTAGE_SECONDS`.
- **The values:**

  | Name | Value | File |
  |---|---|---|
  | `BATTLE_LIMIT.spy` | `1200` | `src/sim/battle.ts` |
  | `BOMB_FUSE` | `8` s | `src/sim/config.ts` |
  | `BOMB_DAMAGE` | `0.4` (40% of full hit points, city or fort) | `src/sim/config.ts` |
  | `SPY_MISSION_COOLDOWN` | `30` s | `src/sim/config.ts` |
  | `SPY_MISSION_PRICE` | `120` | `src/campaign/config.ts` |
  | `ALERT_TURNS` | `3` | `src/campaign/config.ts` |
  | `SPY_ODDS` | `{ base: 0.75, perUnit: 0.025, perFort: 0.1, min: 0.1, max: 0.75 }` | `src/campaign/config.ts` |
  | `SPY_KEEP_WON` | `0.4` (auto-resolve win: ⌈40%⌉ of the garrison per kind turns) | `src/campaign/config.ts` |
  | `SPY_KEEP_LOST` | `0.8` (auto-resolve loss: ⌊80%⌋ per kind stays) | `src/campaign/config.ts` |

- **These hold only in a spy mission, and only for the attacker** (the player):
  - a bribe is free;
  - sabotage plants a bomb;
  - the spy rests `SPY_MISSION_COOLDOWN`;
  - the hideout trains spies free with no age check, as many as the queue (5) and population allow (changed after execution at the user's request);
  - the player's units suffer no attrition.
- **In a spy mission the defender's AI** trains and sends no spies or generals.
- **The texts:**
  - **Campaign log and result headline:**
    - won: `` `Your spy overthrew ${def}'s rule in ${place}.` ``
    - lost: `` `${def} caught your spy in ${place}.` ``
  - **Battle end texts, the player's side:**
    - won (`'taken'`): `` `You overthrew ${def}'s rule in ${p}.` ``
    - `'exposed'`: `'Your hideout is lost and no spy is left.'`
    - `'held'`: `` `${p} still stands. Time ran out.` ``
  - **HUD:**
    - goal: `` `Capture ${p} within 20:00` ``;
    - progress: `` `${n} soldiers turned, ${m} bombs set off` ``, or once the city is reduced, `` `${p}'s defences are down: hold the city` ``.
  - **Spy buttons in a spy mission:** `Turn soldier` and `Plant a bomb`.
  - **Refusals** (validation order):
    - `'You have already attacked this turn'`
    - `'A capital cannot be overthrown'`
    - `` `${name} is on alert for ${turns}` ``
    - `` `You need ${SPY_MISSION_PRICE} in the treasury` ``
- **Code conventions:**
  - Never run Prettier with defaults (single quotes, 160 columns).
  - Files in `src` and `tests` are LF.
  - No commits unless the user asks.
  - Work on branch `feature/spy-mission` from main `11e32db`.
- **Gates:**
  - `npx tsc --noEmit -p .`
  - `npx tsc --noEmit -p tsconfig.sim.json`
  - `npm run lint`
  - `node scripts/vitest.mjs run`
  - `npm run build`

## Review Focus

1. **The spy dies on the same tick the hideout falls:** `'exposed'`. A spy alive with the hideout gone plays on.
2. **A bomb whose building is gone, or no longer the enemy's, when the fuse ends.** It does nothing and never throws.
3. **A spy mission saved with a bomb mid-fuse.** On load it explodes on the same tick and plays on to the same hash.
4. **A won overthrow with more turned soldiers than the province holds.** The garrison is trimmed to its cap and the rest are lost. Nothing is sent to another province.
5. **Normal matches and other battles.** A bribe still costs metal and sabotage still only stops the building. The recorded hash holds.

Owning tasks: Task 4 (1), Task 2 (2, 3, 5), Task 6 (4).

---

### Task 1: The spy-mission set-up

**Files:**
- Modify: `src/sim/battle.ts`
- Test: `tests/battle-spy.test.ts` (new), plus a `spySetup(over)` helper in `tests/helpers.ts`

**Interfaces:**
- **Produces:**
  - `BattleGoal` gains `'spy'`. `BATTLE_LIMIT.spy = 1200`.
  - `export interface SpyState { turned: number; bombs: number; charges: { building: EntityId; owner: PlayerId; at: number }[] }`. `BattleState.spy?: SpyState`.
    - `turned` and `bombs` count acts done.
    - A charge explodes when `world.tick >= at`.
  - `export function inSpyMission(world: World, player: PlayerId): boolean`: true when `world.battle?.goal === 'spy'` and `player === world.battle.attacker`.
  - **`createBattle` with `goal === 'spy'`:**
    - **The defender's half** is exactly as in conquest: city, forts, economy, rare site, citizens, garrison, `battleStock`.
    - **In place of the attacker's camp:**
      - a finished `'fort'` owned by the attacker on the camp's footprint spot. This is the hideout, and `BattleState.camp` holds its id.
      - one `'spy'` on the nearest free tile in front of it.
    - The attacker gets no citizens, no army and zero stockpiles.
    - `extraPop[att]` counts the spy.
    - `BattleState.spy = { turned: 0, bombs: 0, charges: [] }`.

- [ ] **Step 1: Write the failing test**

```ts
it('a spy mission: their city, economy, forts and garrison; your hideout fort and one spy, nothing else', () => {
  const w = createWorld(spySetup());
  expect(buildings(w, 1, 'city')).toHaveLength(1);
  expect(buildings(w, 1, 'farm').length).toBeGreaterThanOrEqual(2);
  expect(buildings(w, 1, 'fort')).toHaveLength(1);
  expect(military(w, 1)).toEqual({ light: 6, ranged: 4 });
  const mine = [...w.entities.values()].filter((e) => e.owner === 0);
  expect(mine.map((e) => e.kind).sort()).toEqual(['fort', 'spy']);
  expect(w.battle).toMatchObject({ goal: 'spy', attacker: 0, limit: 1200, camp: buildings(w, 0, 'fort')[0]!.id, spy: { turned: 0, bombs: 0, charges: [] } });
  expect(Object.values(w.players[0]!.stored).every((n) => n === 0)).toBe(true);
  expect(inSpyMission(w, 0)).toBe(true);
  expect(inSpyMission(w, 1)).toBe(false);
  expect(inSpyMission(createWorld(battleSetup()), 0)).toBe(false);
});
```

`spySetup(over)` is `battleSetup` with:
- `goal: 'spy'`, `attacker: 0`, `limit: 1200`, `ground: 'inland'`, `forts: 1`;
- `sides: [{ age: 2, army: {} }, { age: 2, army: { light: 6, ranged: 4 } }]`.

- [ ] **Step 2: Run it and watch it fail**

Run: `node scripts/vitest.mjs run tests/battle-spy.test.ts`
Expected: FAIL. `'spy'` is not a goal.

- [ ] **Step 3: Implement as in Interfaces**

- [ ] **Step 4: Run it, with the battle suites**

Run: `node scripts/vitest.mjs run tests/battle-spy.test.ts tests/battle-setup.test.ts tests/battle-rescue.test.ts`
Expected: PASS. The normal-match hash is unchanged.

---

### Task 2: Free bribes, bombs and the shorter rest

**Files:**
- Modify: `src/sim/config.ts`, `src/sim/units/agents.ts`, `src/sim/commands.ts`, `src/sim/tick.ts`, `src/sim/ai/brain.ts` (only its `bribeCost` call)
- Test: `tests/battle-spy.test.ts`

**Interfaces:**
- **Consumes:** Task 1's `inSpyMission` and `SpyState`.
- **Produces:**
  - `export function bribePrice(world: World, owner: PlayerId, u: Unit): Cost`. It is `{}` in a spy mission for that owner, otherwise `bribeCost(u)`. Every caller of `bribeCost` that charges or checks uses it: command validation, `stepSpy`, and the AI's `spyMission`.
  - **`stepSpy`,** for an owner in a spy mission:
    - a bribe adds 1 to `battle.spy.turned`;
    - sabotage pushes a charge `{ building, owner, at: tick + round(BOMB_FUSE / DT) }` in place of disabling the building;
    - the rest is `SPY_MISSION_COOLDOWN`.
  - `export function updateCharges(world: World): void` in `agents.ts`, run in `tick.ts` right after `updateAgents`. In a spy mission, each due charge, in list order:
    - **The building is gone, dead, or not hostile to the charge's owner:** the charge is dropped.
    - **A city or a fort:** `hp -= BOMB_DAMAGE × maxHp`, floored at 0. At 0, the existing `resolveDeaths` reduces a city or destroys a fort.
    - **Any other building:** `hp = 0`.
    - When it explodes, `battle.spy.bombs += 1`, and a notice goes to both sides.
    - Due charges are then removed.
  - A wonder still can't be sabotaged: `sabotageBlocker` is unchanged.

- [ ] **Step 1: Write the failing tests**

```ts
it('in a spy mission a bribe is free and the spy rests 30 seconds', () => {
  // place the spy next to a defender light, issue { kind: 'bribe' }, s.run until the soldier is owner 0
  // expect metal unchanged (0), battle.spy.turned 1, spy.readyAt - tick === round(30 / DT)
});

it('a bomb explodes after its fuse: a fort loses 40%, a farm is destroyed', () => {
  // sabotage the fort: after round(8 / DT) - 1 ticks the fort is untouched; one tick more: hp = maxHp × 0.6; battle.spy.bombs 1
  // sabotage a farm: it is gone after the fuse
});

it('a bomb on a building gone before the fuse does nothing', () => {
  // plant on a farm, removeEntity(farm) before the fuse; run past it: no throw, charges [], bombs 0
});

it('a spy mission saved with a bomb mid-fuse explodes on the same tick after loading', () => {
  // plant, run 20 ticks, save, load; run both past the fuse: equal battle.spy and equal hashWorld
});

it('outside a spy mission a bribe costs metal and sabotage only stops the building', () => {
  // battleSetup() conquest: bribe needs bribeCost metal (refused with 0 metal: 'A bribe needs …' or validation fail); sabotage sets disabledUntil; no charges
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `node scripts/vitest.mjs run tests/battle-spy.test.ts`
Expected: FAIL. The bribe needs metal; sabotage disables.

- [ ] **Step 3: Implement as in Interfaces**

- [ ] **Step 4: Run them, with the suites that use spies**

Run: `node scripts/vitest.mjs run tests/battle-spy.test.ts tests/battle-setup.test.ts tests/agents.test.ts tests/ai.test.ts`
Expected: PASS. The hash is unchanged. If no `tests/agents.test.ts` exists, run the suites that `grep -l "bribe\|sabotage" tests/*.ts` lists.

---

### Task 3: The hideout trains spies, and the player suffers no attrition

**Files:**
- Modify: `src/sim/commands.ts` (`train` validation and execution), `src/sim/territory/attrition.ts`
- Test: `tests/battle-spy.test.ts`

**Interfaces:**
- **Consumes:** `inSpyMission`.
- **Produces:**
  - **`train` validation, for a player in a spy mission:**
    - Only `unit === 'spy'` at `building === battle.camp` is allowed. Anything else fails with `'Only the hideout can train, and only spies'`.
    - It fails with `'Your spy is still alive'` while the player has a spy, or one queued.
    - There is no age, population or cost check, and execution pays `{}`.
  - **Attrition:** `updateAttrition` and `suffersAttrition` skip units whose owner is in a spy mission.

- [ ] **Step 1: Write the failing tests**

```ts
it('the hideout trains a new spy, free and in any age, only when none is alive', () => {
  const s = new Session(spySetup({ sides: [{ age: 0, army: {} }, { age: 0, army: { light: 4 } }] }));
  const hideout = s.world.battle!.camp;
  expect(s.issue(0, { kind: 'train', building: hideout, unit: 'spy' })).toEqual({ ok: false, reason: 'Your spy is still alive' });
  removeEntity(s.world, spyOf(s.world).id);
  expect(s.issue(0, { kind: 'train', building: hideout, unit: 'spy' }).ok).toBe(true);
  expect(s.issue(0, { kind: 'train', building: hideout, unit: 'general' }).ok).toBe(false);
  s.run(Math.round(16 / DT));
  expect(units(s.world, 0).filter((u) => u.kind === 'spy')).toHaveLength(1);
});

it('in a spy mission your units are not worn down on enemy ground', () => {
  // a turned light (set owner 0) standing next to the defender's city at age 2: after 30 s idle its hp is unchanged
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `node scripts/vitest.mjs run tests/battle-spy.test.ts`
Expected: FAIL. The age check refuses the spy, and attrition wears the soldier.

- [ ] **Step 3: Implement as in Interfaces**

- [ ] **Step 4: Run them**

Run: `node scripts/vitest.mjs run tests/battle-spy.test.ts tests/battle-setup.test.ts`
Expected: PASS.

---

### Task 4: The spy mission's end

**Files:**
- Modify: `src/sim/battle.ts` (`updateBattle`), `src/sim/world.ts` (the victory reason union)
- Test: `tests/battle-spy.test.ts`

**Interfaces:**
- **Consumes:** Tasks 1–3.
- **Produces:**
  - The victory reason gains `'exposed'`.
  - **`updateBattle` for `goal === 'spy'`,** checked in this order:
    1. **The defender's city owned by the attacker:** the attacker wins, `'taken'`.
    2. **The hideout gone, dead, or not the attacker's, while the attacker has no spy alive:** the defender wins, `'exposed'`.
    3. **The clock runs out:** the defender wins, `'held'`.
  - There is no `'routed'` check and no other camp check in a spy mission.

- [ ] **Step 1: Write the failing tests**

```ts
it('capturing the city wins the spy mission', () => {
  // captureCity(world, city, 0); s.step(): { winner: 0, reason: 'taken' }
});

it('the hideout lost with no spy alive loses it; a spy alive plays on', () => {
  // removeEntity(hideout); s.step(): winner -1; removeEntity(spy) on the same tick as nothing else: s.step(): { winner: 1, reason: 'exposed' }
  // a second world: remove the spy and the hideout before the same step: 'exposed'
});

it('the clock running out loses the spy mission; having no soldiers does not', () => {
  // s.run(1): winner -1 (the player has no soldiers); world.tick = 1200 * TICK_RATE - 1; s.step(): { winner: 1, reason: 'held' }
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `node scripts/vitest.mjs run tests/battle-spy.test.ts`
Expected: FAIL. The routed check ends the battle at once.

- [ ] **Step 3: Implement as in Interfaces**

- [ ] **Step 4: Run them**

Run: `node scripts/vitest.mjs run tests/battle-spy.test.ts tests/battle-end.test.ts tests/battle-rescue.test.ts`
Expected: PASS.

---

### Task 5: The defender's AI in a spy mission

**Files:**
- Modify: `src/sim/ai/brain.ts` (`runAi`, `battleArmy`, `AiState`)
- Test: `tests/battle-spy.test.ts`

**Interfaces:**
- **Consumes:** `inSpyMission`; `BattleState.camp` as the hideout.
- **Produces:**
  - In a spy mission, `trainAgents` and `commandSpies` are skipped for the defender.
  - `AiState` gains `hideoutSeen?: number` (a tick) and `strike?: EntityId[]`.
  - **The defender branch of `battleArmy` in a spy mission:**
    - **Seeing the hideout:** the first time any cell under the hideout's centre is set in `world.explored[defender]`, set `hideoutSeen`. Add `exploredAt(world, player, x, y): boolean` in `agents.ts` for this.
    - **The strike:** once seen, and while `strike` is empty or every unit in it is dead or no longer the defender's:
      - take `ceil(soldiers / 3)` of the defender's free soldiers, nearest the hideout first, ties by id;
      - store their ids in `strike`;
      - issue one `attack` on the hideout.
    - **The rest** keep the existing defender behaviour.
  - Its turn never throws, and `refused` stays 0.

- [ ] **Step 1: Write the failing tests**

```ts
it('in a spy mission the defender trains no spies or generals', () => {
  // spySetup with age 2 and forts 1, run 180 s: no unit of player 1 is a spy or a general
});

it('once the defender has seen the hideout it sends a third of its soldiers at it, one strike at a time', () => {
  // mark the hideout's cell explored for player 1; run until the AI decides: ceil(10/3) = 4 units ordered to attack battle.camp, the other 6 not
  // run more decisions with the strike alive: still 4 attacking, no new strike
  // remove the strike's units: the next decision sends a new third of those left
});

it('a spy mission plays 5 minutes without refused commands', () => {
  // run 300 s: aiState(world, 1).refused === 0
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `node scripts/vitest.mjs run tests/battle-spy.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement as in Interfaces**

- [ ] **Step 4: Run them, with the AI suite**

Run: `node scripts/vitest.mjs run tests/battle-spy.test.ts tests/ai.test.ts tests/battle-setup.test.ts`
Expected: PASS. The hash is unchanged.

---

### Task 6: The campaign: sending a spy, odds, auto-resolve, overthrow and alert

**Files:**
- Modify: `src/campaign/types.ts`, `src/campaign/config.ts`, `src/campaign/rules.ts`, `src/campaign/battle.ts`, `src/campaign/save.ts`
- Test: `tests/campaign-spy.test.ts` (new)

**Interfaces:**
- **Produces:**
  - **Types:**
    - `PendingBattle.kind` gains `'spy'`. The army is `{}`.
    - `Province.alertUntil: number` (a round, 0 for none), the last key of a province.
    - `CampaignEvent.kind` gains `'overthrow' | 'caught'`.
    - `CampaignCommand` gains `{ kind: 'spy'; to: number }`.
  - **Validation of `spy`** (human only). Fails in this order:
    1. not another power's province, or an ally's;
    2. not next to one of yours, over land or sea;
    3. `attacked` this turn;
    4. a capital (level 3);
    5. `c.round < to.alertUntil` (the alert text with `turns(to.alertUntil - c.round, 'more ')`);
    6. a treasury under `SPY_MISSION_PRICE`.
  - **Executing `spy`:**
    - pay the price;
    - set `attacked`;
    - `c.pending = { from: <your lowest-id province next to it>, to, attacker: you, defender: owner, army: {}, kind: 'spy' }`;
    - log an `'attack'` event: `` `You sent a spy into ${to.name}.` ``
  - **`odds` for a spy:** `clamp(base − perUnit × armySize(garrison) − perFort × forts, min, max)`.
  - **`autoResolve` for a spy:**
    - **win:** `attackerSurvivors` is `ceil(SPY_KEEP_WON × n)` per kind of the garrison, `defenderSurvivors` is `{}`, `fortsLeft` is `max(0, forts − 1)`;
    - **loss:** `defenderSurvivors` is `floor(SPY_KEEP_LOST × n)` per kind, `attackerSurvivors` is `{}`, `fortsLeft` is the forts.
  - **`applyBattleResult` for a spy:**
    - Clamp the counts to whole numbers ≥ 0. Clamp `fortsLeft` to `0..MAX_FORTS`.
    - **Won (overthrow):**
      - the owner becomes the attacker;
      - `stores = 0`;
      - `garrison = trimArmy(attackerSurvivors, capOf(to))`, and the rest is lost;
      - `fresh = garrison`;
      - `forts = fortsLeft`;
      - log `'overthrow'` with the won text.
    - **Lost:**
      - `garrison = trimArmy(defenderSurvivors, capOf(to))`, then `clampFresh`;
      - `forts = fortsLeft`;
      - `alertUntil = c.round + ALERT_TURNS`;
      - log `'caught'` with the lost text.
    - The `from` province is never touched.
  - **Save:** `VERSION = 4`. Upgrading a v1–3 save sets `alertUntil ??= 0`.

- [ ] **Step 1: Write the failing tests**

```ts
it('a spy can be sent into a neighbouring province: it costs 120 and the turn's attack', () => {
  // pendingCampaign-like set-up: treasury 200; playerOrder / applyCampaignCommand { kind: 'spy', to }: ok; treasury 80; attacked; pending { kind: 'spy', army: {}, attacker: 0 }
});

it('a spy is refused for a capital, an alerted province, a second attack and a short treasury', () => {
  // each refusal text exactly as in Global Constraints
});

it('spy odds: 0.75 less 2.5% a soldier and 10% a fort, between 10% and 75%', () => {
  // garrison 12, forts 2 → 0.25; garrison 0, forts 0 → 0.75; garrison 40, forts 3 → 0.1
});

it('an overthrow makes the province yours with the turned soldiers, trimmed to its cap', () => {
  // applyBattleResult with winner 'attacker', attackerSurvivors larger than capOf(to): owner 0, garrison size === capOf, fresh = garrison, stores 0, from province unchanged, log 'overthrow'
});

it('a caught spy leaves the province on alert for 3 turns', () => {
  // winner 'defender': garrison = defenderSurvivors, alertUntil = round + 3, log 'caught'
});

it('a v3 campaign save loads with no province on alert', () => { /* strip alertUntil, set version 3, load: every alertUntil 0 */ });
```

- [ ] **Step 2: Run them and watch them fail**

Run: `node scripts/vitest.mjs run tests/campaign-spy.test.ts`
Expected: FAIL. There is no `spy` command.

- [ ] **Step 3: Implement as in Interfaces**

- [ ] **Step 4: Run the campaign set**

Run: `node scripts/vitest.mjs run tests/campaign-`
Expected: PASS. Exact-shape tests that list province keys gain `alertUntil: 0`. Record that in the ledger.

---

### Task 7: Fought spy missions and their report

**Files:**
- Modify: `src/campaign/fought.ts`, `src/campaign/flow.ts`, `src/campaign/types.ts` (`BattleReport.spy`)
- Test: `tests/campaign-spy.test.ts`

**Interfaces:**
- **Consumes:** Tasks 1, 4 and 6.
- **Produces:**
  - **`battleSetup` for `kind === 'spy'`:**
    - goal `'spy'`, `attacker: 0` (the human);
    - `limit: BATTLE_LIMIT.spy`;
    - the province's `ground`, `level`, `forts` and `good`;
    - `sides: [{ age: you.age, army: {} }, sideOf(def.age, to.garrison)]`.
  - **`battleResult` for a spy:**
    - `attackerSurvivors` is every military unit the attacker owns at the end. Every soldier it holds was turned, so count by kind with no veterans check.
    - `defenderSurvivors` is the defender veterans standing and still theirs.
    - `fortsLeft` is counted as for any battle.
  - **`settleBattle` for a spy:**
    - the headline is the won or lost text;
    - `youAttacked: true`;
    - `sides[0].before = {}`;
    - `BattleReport.spy = { turned: applied.attackerSurvivors }` when won.

- [ ] **Step 1: Write the failing tests**

```ts
it('a spy mission is set up from the campaign: their province, your hideout', () => {
  // send a spy, battleSetup(c, c.pending!): toMatchObject { goal: 'spy', attacker: 0, limit: 1200, forts: to.forts }; sides[0].army {}; new Session(...) has a fort and a spy for player 0
});

it("a fought spy mission's result: the turned soldiers take the province", () => {
  // Session: set owner 0 on three defender lights, captureCity(city, 0), step: 'taken'
  // battleResult → winner 'attacker', attackerSurvivors { light: 3 }
  // settleBattle(c, result, true): headline `Your spy overthrew ${def}'s rule in ${place}.`, province owner 0, garrison { light: 3 }, report.spy.turned { light: 3 }
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `node scripts/vitest.mjs run tests/campaign-spy.test.ts`
Expected: FAIL. `battleSetup` has no spy branch.

- [ ] **Step 3: Implement as in Interfaces**

- [ ] **Step 4: Run the campaign set**

Run: `node scripts/vitest.mjs run tests/campaign-`
Expected: PASS.

---

### Task 8: On screen: Send a spy, the prompt, the HUD, the end texts, the bomb, and a dev mission

**Files:**
- Modify:
  - `src/campaign/view.ts` (`ProvinceView.spy`)
  - `src/ui/CampaignPanels.tsx` (`ProvincePanel`, `BattlePrompt`, `BattleResultCard`)
  - `src/ui/CampaignScreen.tsx`
  - `src/game/snapshot.ts` (`hudBattle`, `hudVictory`, the spy commands)
  - `src/ui/VictoryUi.tsx` (`battleEnd`)
  - `src/render/layers/overlays.ts` (the charge countdown)
  - `src/game/scenarios.ts` (`devBattle`), `src/ui/App.tsx`
- Test: `tests/campaign-ui.test.ts`, `tests/battle-spy.test.ts`

**Interfaces:**
- **Consumes:** Tasks 1–7.
- **Produces:**
  - **`ProvinceView.spy`:**
    - `null` unless it is another power's province;
    - otherwise `{ price: number; ok: boolean; reason: string }`, with the reason from validating `{ kind: 'spy', to }`.
  - **`ProvincePanel`** gains `onSpy: () => void`.
    - A **Send a spy (120)** button, disabled with the reason shown under it when refused.
    - Under it: `` `Your one attack this turn. A won mission makes ${name} yours.` ``
    - Existing panel tests pass `onSpy: none`.
  - **`CampaignScreen`:** `onSpy` runs `playerOrder(c, { kind: 'spy', to })` and goes to the stage it returns, as an attack does.
  - **`BattlePrompt` for a spy:**
    - title `` `Spy mission in ${name}` ``, and the line `` `Sabotage ${name} and capture it within 20:00.` ``;
    - the defender's side as for an attack;
    - the player's side reads "One spy and a hideout" and "Turned soldiers become yours";
    - the odds line, **Fight** (primary) and **Auto-resolve**.
  - **`BattleResultCard`:** when `report.spy`, the line `` `Turned soldiers now holding ${province}: ${list}.` ``
  - **`HudBattle` for a spy:** the goal and progress texts in Global Constraints. `youAttack` is true.
  - **`HudVictory`** gains `spy: boolean`. `battleEnd` gives the spy texts for `'taken'`, `'exposed'` and `'held'`, and `def` comes from the defender's player name.
  - **Selection commands:** in a spy mission, the spy's buttons are labelled `Turn soldier` and `Plant a bomb`, with no cost.
  - **Overlays:** each charge draws a small countdown (whole seconds left) over its building, for both players. It uses original art in the existing overlay style.
  - **`devBattle(seed, defend, rescue?, spy?: boolean)`:** `App` reads `?battle=<seed>&spy`.

- [ ] **Step 1: Write the failing tests**

```ts
it('an enemy province offers Send a spy with its price, or the reason it cannot', () => {
  // panel html contains 'Send a spy (120)' and 'Your one attack this turn.'; a capital's panel shows 'A capital cannot be overthrown'
});

it('the spy prompt states the mission and offers Fight and Auto-resolve', () => {
  // html contains `Spy mission in ${name}`, `Sabotage ${name} and capture it within 20:00.`, '>Fight<', 'Auto-resolve'
});

it('the HUD states the spy goal and progress, and the end reads from your side', () => {
  // hudBattle(spy world, 0): goal 'Capture Ostrava within 20:00', progress '0 soldiers turned, 0 bombs set off'
  // GameOver for 'taken' (winner 0): 'You overthrew Them's rule in Ostrava.'; 'exposed': 'Your hideout is lost and no spy is left.'; 'held': 'Ostrava still stands. Time ran out.'
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `node scripts/vitest.mjs run tests/campaign-ui.test.ts tests/battle-spy.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement as in Interfaces**

- [ ] **Step 4: Run all the gates**

Run each gate from Global Constraints.
Expected: all pass.

- [ ] **Step 5: Check by eye**

Open `http://localhost:5317/?battle=3&spy` with the DevTools driver. Check:
- the goal and progress lines;
- the hideout fort and the spy at one end, the city far off;
- the spy's buttons read Turn soldier and Plant a bomb;
- a planted bomb counts down and explodes;
- a turned soldier counts in the progress line;
- the end text.

Then play one from the campaign screen with a prepared save: **Send a spy**, Fight, Retreat, and the result card.
