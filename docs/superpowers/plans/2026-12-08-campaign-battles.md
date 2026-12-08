# World Campaign: fought battles. Implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn a campaign attack that involves the player into a real-time battle on the existing sim, then turn its end back into a `BattleResult`. The battle is set up from the campaign, has a goal and a clock, and has an AI that plays for the goal.

**Architecture:**
- A new optional `battle` field on `WorldSetup` makes `createWorld` build a battle world instead of a normal match. It holds the ground, both sides' ages and armies, the defender's city, economy and forts, and the goal and clock.
- The world carries a `BattleState` (`world.battle`, null in normal matches). The victory check, a new `retreat` command, the population limit and the AI's army orders read it.
- The campaign side, `src/campaign/fought.ts`, builds the setup from a `PendingBattle` and reads the result back out of the finished world. That result goes through Plan 1's `applyBattleResult` like any other.
- Normal matches are untouched, and a recorded hash proves it.

**Tech Stack:** TypeScript strict, Vitest, React (HUD only), the existing deterministic sim.

**Spec:** `docs/superpowers/specs/2026-12-08-world-campaign-core-design.md`, the section "Attacks and battles" from "A fought battle" through "After a battle". Plan 1 (`docs/superpowers/plans/2026-12-08-campaign-rules.md`) is done and merged. Plan 3 adds the screens: the start-screen entry, campaign screen, battle prompt and result screens, storage and the in-battle save.

## Global Constraints

- "Normal matches must play exactly as before." Every battle path is gated on `setup.battle` / `world.battle`.
- **Battle time limits:**
  - Conquest is 40 minutes (2400 s). On time out the defender holds.
  - Defence is 30 minutes (1800 s). On time out the defender wins.
- **Winning:**
  - Either side also wins by taking the other's city.
  - Early end: if the attacker has no military units left (its starting army and any levies), the defender wins at once. The defender losing its army does not end the battle.
- Territorial victory and the normal conquest rules are off in a battle.
- **Retreat:**
  - Retreat counts as a loss.
  - A retreating attacker's survivors go back to the province they came from.
  - A retreating defender's survivors withdraw to a neighbouring province of theirs with room, or are lost.
- The battle's population limit is raised for both sides so that the whole starting army fits, at most 60 units each.
- **After a battle:**
  - Only units that started the battle can return; units trained during it are levies and disband.
  - The survivors of each starting kind return, up to the number that started.
  - Forts are the fort buildings still standing in the battle, whoever won.
- **Setup:**
  - Each side is in its power's current age, with every research track starting at that age's level.
  - The AI side plays at the campaign difficulty.
  - Starting stockpiles are a modest amount by age, the same for both sides.
- **Goal text:** "Take Ostrava within 40:00" / "Hold Ostrava for 30:00".
- Determinism: the battle comes only from the province seed and the campaign state, and it saves and replays like any match.
- Original names and look. Never run Prettier with defaults (single quotes, 160 columns). No commits unless the user asks; the user commits.

## Review Focus

1. **A starting unit bribed by an enemy spy.** It changes owner during the battle. It must count as lost for its old side and must not join the briber's campaign army. Pinned in Task 4.
2. **A battle saved and loaded partway through.** The clock, goal, starting-unit list, extra population and retreat state all survive, and it ends the same way as without the save. Pinned in Task 1 (round-trip) and Task 2 (same end).
3. **A normal match.** It plays tick-for-tick as before, AI included. Pinned in Task 1 by a hash recorded before any change.
4. **A 60-unit army at a low age.** Every starting unit is placed, and both sides can still train levies under the normal limit on top. Pinned in Task 1.
5. **The attacker's starting army is gone but levies remain.** The battle goes on, and if those levies take the city the attacker wins and the province is taken with an empty garrison. Pinned in Task 2 (no early end) and Task 4 (empty garrison).

---

### Task 1: Battle set-up in the sim

**Files:**
- Create: `src/sim/battle.ts` (types, `createBattle`, `battleStock`, layout helpers).
- Modify:
  - `src/sim/world.ts`: `WorldSetup.battle?`, `World.battle`, `makeWorld` sets `battle: null`, `createWorld` hands off to `createBattle`;
  - `src/sim/buildings/production.ts` (`popLimit`);
  - `src/sim/save.ts` (`SavedWorld.battle?`, serialise and deserialise, `?? null` for old saves).
- Test: `tests/battle-setup.test.ts`.

**Interfaces:**
- Produces in `src/sim/battle.ts`:
  ```ts
  export type BattleGoal = 'conquest' | 'defence';
  export type BattleArmy = Partial<Record<MilitaryRole, number>>;
  export interface BattleSide { age: Age; army: BattleArmy }
  export interface BattleSetup {
    goal: BattleGoal;
    attacker: PlayerId;            // 0 or 1; the defender is the other
    place: string;                 // the province's name, for the goal text
    limit: number;                 // seconds: 2400 conquest, 1800 defence
    ground: 'coastal' | 'inland';
    level: 1 | 2 | 3;
    forts: number;                 // 0..3
    good: RareGood | null;
    sides: [BattleSide, BattleSide]; // indexed by player id
  }
  export interface BattleState {
    goal: BattleGoal; attacker: PlayerId; defender: PlayerId; place: string; limit: number;
    city: EntityId;                // the defender's city
    camp: EntityId;                // the attacker's camp city
    veterans: { id: EntityId; owner: PlayerId; kind: MilitaryRole }[]; // the starting armies, ascending id
    extraPop: [number, number];    // added to each player's population limit
    retreated: PlayerId;           // -1 until someone retreats
  }
  export const BATTLE_LIMIT: Record<BattleGoal, number> = { conquest: 2400, defence: 1800 };
  export function battleStock(age: Age): Record<ResourceKind, number>;
  export function createBattle(world: World, gen: GeneratedMap, b: BattleSetup): void;
  ```
- `WorldSetup` gains `battle?: BattleSetup`, and `World` gains `battle: BattleState | null`.
- A battle world has exactly 2 players. Player 0 is the human's side, because the controller's `localPlayer` is 0.

- [ ] **Step 1: Pin normal matches before touching anything.** Create `tests/battle-setup.test.ts`, then run it and record the hash.
  - Add the test `'a normal match plays exactly as before'`:
    - a `Session` of `{ seed: 7, players: [{ name: 'A', nation: 'traders', ai: 'normal' }, { name: 'B', nation: 'legion', ai: 'hard' }] }`;
    - `s.run(6000)`;
    - `expect(hashWorld(s.world)).toBe('')`.
  - Run it once. Put the received value into the assertion in place of `''` and run again. Expected: PASS on the unchanged code. Ledger the value.

- [ ] **Step 2: Write the failing set-up tests.** They use a helper `battle(over: Partial<BattleSetup>)` that returns a `WorldSetup`:
  - seed 11, players `[{ name: 'Us', nation: 'traders' }, { name: 'Them', nation: 'legion', ai: 'normal' }]`;
  - `battle` defaults: `{ goal: 'conquest', attacker: 0, place: 'Ostrava', limit: 2400, ground: 'coastal', level: 1, forts: 0, good: null, sides: [{ age: 2, army: { light: 10, ranged: 5 } }, { age: 2, army: { heavy: 6, ranged: 4 } }] }`.

  The tests:
  - `'each side stands at its own start: the defender's city and economy, the attacker's camp, both armies'`:
    - The defender (player 1) has a complete `city` within 3 tiles of `starts[1]`, at least 2 `farm`, 1 `woodcutter` and 1 `mine`, and 4 citizens.
    - The attacker (player 0) has a city within 3 tiles of `starts[0]` and 3 citizens.
    - The military counts by kind equal the two armies exactly.
    - No player has a scout, and no other city exists.
    - `world.battle` matches `{ attacker: 0, defender: 1, place: 'Ostrava', limit: 2400, retreated: -1 }`.
    - `veterans.length === 25`.
  - `'ages and research start at each side's age; units at that tier; stockpiles from battleStock'`:
    - Sides at ages 2 and 5: `players[i].age` is 2 or 5, and every track is at that level.
    - Every starting military unit has `tier === age`.
    - `stored` equals `battleStock(age)` for each player.
    - `battleStock(0).metal === 0`, `battleStock(4).oil === 0` and `battleStock(5).oil > 0`.
  - `'a capital is a Large city with more economy; forts stand between the city and the attacker'`:
    - level 3 and forts 3: the defender's city has `tier === 1`.
    - It has a `library` and 8 citizens.
    - Exactly 3 complete `fort` buildings, each nearer `starts[0]` than the city centre is.
  - `'the province's rare good: one site near the defender's city, with the defender's trading camp on it'`:
    - With `good: 'horses'`, `world.sites` has length 1 and good `'horses'`.
    - A complete defender `tradingCamp` with `good === 'horses'` stands on it.
    - With `good: null`, `world.sites` is `[]`.
  - `'inland ground has no water; coastal ground has the sea'`:
    - `ground: 'inland'` gives no `T_WATER` tile.
    - The same seed with `'coastal'` gives some.
  - `'a 60-unit army fits: every unit placed, and the normal limit is still free for levies'` (Review Focus 4):
    - The attacker's army is `{ light: 60 }` at age 0. 60 light units are placed.
    - `extraPop[0] === 60 + 3`, and `popLimit(world, 0) === POP_BASE + POP_PER_MILITARY * 0 + 63`.
  - `'a battle world saves and loads with its battle state'` (Review Focus 2):
    - `loadGame(saveGame(session)).world.battle` deep-equals the original.
    - The hash matches after both run 200 more ticks.
    - A match save from before battles (no `battle` field) loads with `battle === null`.

- [ ] **Step 3: Run.** Command: `node scripts/vitest.mjs run tests/battle-setup.test.ts`. Expected: the new tests FAIL (no `battle` on the setup), and the hash test PASSES.

- [ ] **Step 4: Implement.** `createWorld` with `setup.battle` does the following, in order:
  1. **Map:** `matchMap(seed, 'continent', 2)`. For `'inland'`, turn every `T_WATER` tile to `T_GRASS` before `makeWorld`, keeping the map's symmetry.
  2. **Players:** `makePlayer` for each. For each side, set `age`; set every track to `age`; call `applyUnitTiers`; set `stored = battleStock(age)`.
  3. **Sites:** none from `placeSites`.
  4. **Defender** at `starts[defender]`:
     - a complete city;
     - `tier = 1` (via `promoteToLarge`) at level 3;
     - farms 2/3/4, 1 woodcutter and 1 mine at levels 1/2/3, plus a library at level 3;
     - citizens 4/6/8.
     - Each building goes on the nearest free spot that `checkPlacement` accepts for the defender, searched outward from the city up to 16 tiles. A building is skipped if its `minAge` is above the age or no spot is found.
     - `forts` complete `fort` buildings, 5 to 9 tiles from the city on the side facing `starts[attacker]`.
     - The rare good: a 2×2 site 6 to 14 tiles from the city on open land, added to `world.sites`, with a complete defender `tradingCamp` (`good` set) on it.
     - The garrison stands in a ring 3 to 7 tiles round the city, on passable tiles.
  5. **Attacker** at `starts[attacker]`:
     - a complete city and 3 citizens;
     - its army in ranks 4 to 8 tiles in front of the camp, towards the defender.
  6. Military units spawn at `trainTier`. Record `veterans` (ascending id) and `extraPop` (starting units per player, citizens included).
  7. `Borders.recompute`.

  `battleStock(age)`:
  - food and timber are 300 + 100·age;
  - metal is 200 + 75·age from age 1, else 0;
  - knowledge is 150 + 50·age from age 1, else 0;
  - oil is 200 from age 5, else 0.

  `popLimit` adds `world.battle?.extraPop[player] ?? 0` after the existing formula.

- [ ] **Step 5: Run** the battle set-up tests plus the save, map, sites and AI tests. Command: `node scripts/vitest.mjs run tests/battle-setup.test.ts tests/save.test.ts tests/map.test.ts tests/sites.test.ts tests/ai.test.ts`. Expected: all PASS, the recorded hash included.

- [ ] **Step 6: No commit** (the user commits). Ledger the task.

### Task 2: Battle end rules and Retreat

**Files:**
- Modify:
  - `src/sim/world.ts`: `Victory.reason` gains `'taken' | 'held' | 'routed' | 'retreat'`;
  - `src/sim/victory.ts`: `updateVictory` hands off to `updateBattle` when `world.battle`;
  - `src/sim/battle.ts`: `updateBattle`;
  - `src/sim/commands.ts`: a `retreat` command; `advanceAge` refused in a battle.
- Test: `tests/battle-end.test.ts`.

**Interfaces:**
- Consumes Task 1's `BattleState` and its test helper. Copy `battle()` into this test file, or move it to `tests/helpers.ts`.
- Produces `export function updateBattle(world: World): void` and `Command` `{ kind: 'retreat' }`.
- Refusals:
  - `'Retreat is only for campaign battles'`;
  - `'The battle is over'`;
  - `'Ages are researched on the campaign map'`.
- On the battle's end, `world.victory.winner` is the winning player and `reason` is one of the four above. `updateBattle` sets nothing else.

- [ ] **Step 1: Write the failing tests.** Each builds a battle world, changes it directly, then runs one `Session.step()`:
  - `'the attacker wins by taking the defender's city'`: `captureCity(world, city, attacker)` gives winner = attacker and reason `'taken'`.
  - `'the defender wins by taking the attacker's camp'`: winner = defender, reason `'taken'`.
  - `'an attacker with no military units left loses at once; a defender without an army fights on'`:
    - With every attacker military unit removed: winner = defender, reason `'routed'`.
    - In a fresh world with every defender military unit removed: `winner === -1`.
  - `'an attacker whose starting army is gone but has levies fights on'` (Review Focus 5): remove the attacker's veterans, then `spawnUnit` one attacker `light`. `winner === -1`.
  - `'when time runs out the defender holds, in both goals'`:
    - Conquest with `limit: 2400`: set `world.tick` to `2400 * TICK_RATE - 1`; one step gives winner = defender, reason `'held'`.
    - The same for defence with `limit: 1800`.
    - One tick earlier there is no winner.
  - `'Retreat counts as a loss for the side that retreats'`:
    - `s.issue(0, { kind: 'retreat' })` is ok. After one step, winner = 1, reason `'retreat'` and `battle.retreated === 0`.
    - In a normal match it is refused with `'Retreat is only for campaign battles'`.
    - After the battle is over it is refused with `'The battle is over'`.
  - `'no territorial win and no elimination rules in a battle'`: set `world.players[0].territory = world.landTiles` and remove every defender citizen, then step 4000 ticks (`sandbox` off). Both armies are out of contact. `winner` stays -1, and no player is `eliminated`.
  - `'a battle saved partway ends the same way'` (Review Focus 2):
    - Run 600 ticks, then save and load.
    - Capture the city in both copies, and step both.
    - Their `victory` objects are equal.
  - `'ages cannot be advanced in a battle'`: `advanceAge` is refused with `'Ages are researched on the campaign map'`.

- [ ] **Step 2: Run.** Command: `node scripts/vitest.mjs run tests/battle-end.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement `updateBattle`.** Checks run in this order, and the first that holds decides:
  1. The defender's `city` is no longer the defender's: the attacker wins, `'taken'`.
  2. The `camp` is no longer the attacker's: the defender wins, `'taken'`.
  3. No living attacker unit with `isMilitary`: the defender wins, `'routed'`.
  4. `world.tick * DT >= limit` (with the existing `1e-9` tolerance): the defender wins, `'held'`.

  A retreat is applied in the command handler: `winner` = the other player, `reason = 'retreat'`, and `retreated` = the player who retreated.

  In a battle, `updateVictory` returns after `updateBattle`, so neither elimination nor territory runs.

- [ ] **Step 4: Run** the battle-end and victory tests. Command: `node scripts/vitest.mjs run tests/battle-end.test.ts tests/victory.test.ts tests/battle-setup.test.ts`. Expected: PASS.

- [ ] **Step 5: No commit.** Ledger the task.

### Task 3: The battle AI plays for the goal

**Files:**
- Modify: `src/sim/ai/brain.ts`.
  - In `runAi`, when `world.battle`, skip `expand` and `research`, and call `battleArmy(ctx)` in place of `commandArmy(ctx)`.
  - Every other step stays, so the AI still gathers and trains levies.
- Test: `tests/battle-ai.test.ts`.

**Interfaces:**
- Consumes `world.battle` (Task 1). Produces nothing new outside the brain.
- Constants, in `brain.ts` beside the others:
  - `BATTLE_RALLY_SECONDS = 120`: the most time an attacker waits for its army to gather;
  - `BATTLE_GUARD = 12`: how far from its city a defender's army stays, in tiles;
  - `BATTLE_REACT = 18`: how close an enemy must come to the city to be fought.

- [ ] **Step 1: Write the failing tests.** Each uses a battle world (the Task 1 helper) and runs a `Session`.
  - `'an attacking AI gathers its army and drives at the city, and takes an undefended one'`:
    - Player 1 is the AI attacker (`attacker: 1`), and player 0, the human defender, has an empty army and issues nothing.
    - After 150 s (3000 ticks), the attacker's veterans' mean distance to the defender's city is under half their starting mean.
    - Within 12 minutes (14,400 ticks), `victory` is `{ winner: 1, reason: 'taken' }`.
  - `'a defending AI keeps its army by its city and fights what comes close'`:
    - Player 1 is the AI defender, and player 0, the attacker, has a `light` army that stays at its camp.
    - After 120 s, every defender military unit is within `BATTLE_GUARD + 2` tiles of its city.
    - Then move the attacker's army to 10 tiles from the city with a `move` command. Within 30 s, at least half the defender's military have an `attackMove` or `attack` order, or a `target`.
  - `'outside a battle the AI is unchanged'`: covered by Task 1's recorded hash. Run it here.

- [ ] **Step 2: Run.** Command: `node scripts/vitest.mjs run tests/battle-ai.test.ts`. Expected: FAIL. Today's AI waits for an edge and expands, rather than marching or guarding.

- [ ] **Step 3: Implement `battleArmy(ctx)`.** Units go through `ctx.try`, like everything else the AI does.
  - **Attacking** (`ctx.id === battle.attacker`):
    1. Until marching (a flag in `AiState`, saved with it), gather every military unit at a rally point 6 tiles from the camp towards the city.
    2. March when every living veteran of its side is within 8 tiles of the rally point, or `BATTLE_RALLY_SECONDS` have passed.
    3. Then `attackMove` all military, with supply wagons and generals, to the city's centre. Each decision re-sends idle units and new levies there.
    4. It never falls back.
  - **Defending:**
    - If enemy military are within `BATTLE_REACT` of the city centre, `attackMove` every military unit to their centroid.
    - Otherwise, `move` every military unit farther than `BATTLE_GUARD` back to 3 tiles in front of the city, on the attacker's side.

- [ ] **Step 4: Run** the battle AI tests plus the existing AI and match tests. Command: `node scripts/vitest.mjs run tests/battle-ai.test.ts tests/battle-setup.test.ts tests/ai.test.ts tests/ffa.test.ts`. Expected: PASS, the recorded hash included.

- [ ] **Step 5: No commit.** Ledger the task.

### Task 4: From a pending battle to a world, and back to a result

**Files:**
- Create: `src/campaign/fought.ts`.
- Modify: `src/campaign/battle.ts`. `applyBattleResult` now checks its input; this was Plan 1's deferred minor, which belongs at this seam.
- Test: `tests/campaign-fought.test.ts`.

**Interfaces:**
- Consumes:
  - Plan 1: `Campaign`, `PendingBattle`, `BattleResult`, `Army`, `applyBattleResult`, `launchAttack` via `applyCampaignCommand`;
  - Tasks 1 and 2: `BattleSetup`, `BattleState`, `BATTLE_LIMIT`, `world.victory`.
- Produces in `src/campaign/fought.ts`:
  - `battleSetup(c: Campaign, b: PendingBattle): WorldSetup`. It throws `Error('Only a battle with the player can be fought')` when neither side is human.
  - `battleResult(c: Campaign, b: PendingBattle, world: World): BattleResult`. It throws `Error('The battle is not over')` while `world.victory.winner < 0`.
- `applyBattleResult(c, b, r)` now:
  - throws `Error('That battle is not the one waiting')` unless `b` deep-equals `c.pending`;
  - clamps each side's survivors, kind by kind, to what started (`b.army`, and the target's garrison);
  - clamps `fortsLeft` to 0..`MAX_FORTS`.

- [ ] **Step 1: Write the failing tests.** Use a campaign with `allAi: false`, and a pending battle made by the player attacking a neighbour. Lower the defender's garrison so that the attack is not an overpower.
  - `'a battle is set up from the campaign'`:
    - `seed === to.seed`.
    - `players[0]` is the human power (no `ai`), and `players[1]` is the AI power with its `ai` difficulty. Nations come from the powers.
    - `battle` matches:
      - `{ goal: 'conquest', attacker: 0, place: to.name, limit: 2400, level: to.level, forts: to.forts, good: to.good }`;
      - `ground` is `'coastal'` if `to.coastal`;
      - `sides[0] = { age: human age, army: b.army }` and `sides[1] = { age: AI age, army: to.garrison }`.
    - An AI attack on the player gives `goal: 'defence'`, `attacker: 1` and `limit: 1800`.
    - AI against AI throws.
  - `'the survivors are the starting units still standing; levies disband'`:
    - Build the world with `new Session(battleSetup(c, b))`.
    - Remove 3 attacker veterans, and spawn 5 attacker `light` levies.
    - Capture the city and step.
    - `attackerSurvivors` equals the army minus the 3 removed, of their kinds, and `winner === 'attacker'`.
  - `'a starting unit bribed by the enemy is lost to its side and joins nobody'` (Review Focus 1):
    - Set one attacker veteran's `owner = 1`, then end the battle by `routed`.
    - Neither survivor army counts it.
  - `'forts left are the fort buildings still standing'`:
    - With 2 campaign forts, remove one fort building and step to an end.
    - `fortsLeft === 1`.
  - `'a retreating defender's survivors are marked to withdraw; a retreating attacker's go home'`:
    - Defender retreat gives `winner: 'attacker'` and `retreat: 'defender'`.
    - Attacker retreat gives `winner: 'defender'`, with no `retreat`.
  - `'a fought battle's result changes the map like an auto-resolve'`:
    - Apply the result through `applyBattleResult`. On a win the province changes hands, holding the survivors.
    - With the levies-only win (Review Focus 5), the province is taken with garrison `{}`.
  - `'applyBattleResult refuses a battle that is not waiting, and clamps what it is given'`:
    - A different `PendingBattle` throws.
    - Survivors larger than the army that started are cut to it.
    - `fortsLeft: 9` gives 3.

- [ ] **Step 2: Run.** Command: `node scripts/vitest.mjs run tests/campaign-fought.test.ts`. Expected: FAIL (module missing).

- [ ] **Step 3: Implement `fought.ts` and the checks in `applyBattleResult`.**
  - The human is the power with `ai === null`, and the battle's player 0 is the human's side.
  - The battle's `seed` is the province's `seed`.
  - Survivors are the veterans whose entity is still a living unit owned by the veteran's `owner`, counted by `kind`.
  - Forts are the complete `fort` buildings standing in the world, whoever owns them, capped at `MAX_FORTS`.

- [ ] **Step 4: Run.** Command: `node scripts/vitest.mjs run tests/campaign-`. Expected: PASS, Plan 1's campaign tests included.

- [ ] **Step 5: No commit.** Ledger the task.

### Task 5: The clock in the HUD, Retreat in the menu, and a dev entry

**Files:**
- Modify:
  - `src/game/snapshot.ts`: `hudBattle`, and `Snapshot.battle`;
  - `src/ui/VictoryUi.tsx`: `BattleClock`, and battle texts in `GameOver`;
  - `src/ui/GameMenu.tsx`: a Retreat button in a battle;
  - `src/ui/App.tsx`: render `BattleClock`, and the `?battle=` dev entry;
  - `src/game/scenarios.ts`: `devBattle`.
- Test: `tests/battle-hud.test.ts`.

**Interfaces:**
- Produces in `src/game/snapshot.ts`:
  ```ts
  export interface HudBattle { goal: string; timeLeft: number; youAttack: boolean; over: boolean }
  export function hudBattle(world: World, local: number): HudBattle | null; // null outside a battle
  ```
  - `goal` is `` `Take ${place} within ${clock(limit)}` `` for the attacker, and `` `Hold ${place} for ${clock(limit)}` `` for the defender. `clock` is m:ss, so 2400 gives `40:00`.
  - `HudVictory.reason` widens to Task 2's reasons. `HudVictory` gains `place: string` (`''` outside a battle).
- `devBattle(seed: number, defend: boolean): WorldSetup` is in `src/game/scenarios.ts`. It builds:
  - a campaign `{ seed, nation: 'traders', rivals: 4, difficulty: 'normal', startAge: 0 }`;
  - the first player border province (lowest id) and its lowest-id foreign neighbour;
  - the player attacking it with every movable unit (or, with `defend`, that neighbour's owner attacking the player);
  - `battleSetup` of that pending battle.
- `GameOver` texts in a battle. Each pair is your win / your loss:
  - taken: "You took {place}." / "{place} has fallen.";
  - held: "You held {place} until the clock ran out." / "Time ran out before {place} fell.";
  - routed: "The attacking army is beaten." / "Your army is beaten.";
  - retreat: "The enemy has retreated." / "You retreated. It counts as a loss."

  The button reads "Back to the start" in a battle (Plan 3 replaces it with returning to the campaign).

- [ ] **Step 1: Write the failing tests:**
  - `'the battle clock shows the goal and the time left'`:
    - A conquest battle world gives `hudBattle(world, 0)` matching `{ goal: 'Take Ostrava within 40:00', youAttack: true, over: false }`.
    - `timeLeft` is 2400 at tick 0 and 2340 after 1200 ticks.
    - For the defender (local 1) it gives `'Hold Ostrava for 40:00'`.
    - A normal match gives `null`.
  - `'the game-over card tells how a battle ended'`: render `GameOver` with `renderToStaticMarkup`:
    - a held win for the defender contains "You held Ostrava until the clock ran out.";
    - a retreat loss contains "You retreated.".
  - `'devBattle builds a playable battle setup'`:
    - `devBattle(3, false).battle?.attacker === 0` and `devBattle(3, true).battle?.attacker === 1`.
    - `createWorld` of each has exactly 2 cities.

- [ ] **Step 2: Run.** Command: `node scripts/vitest.mjs run tests/battle-hud.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - `BattleClock` sits where `TerritoryCountdown` does. It shows `clock(timeLeft)` and the goal, in the countdown's style, and is hidden once over.
  - The GameMenu's Retreat button shows only in a battle. It asks once ("Retreat? It counts as a loss.") with Retreat and Keep fighting, then issues `{ kind: 'retreat' }` for the local player.
  - In `App`, `?battle=<seed>` starts `devBattle(seed, false)`, and adding `&defend` starts `devBattle(seed, true)`. Like `?demo=`, it skips the start screen.

- [ ] **Step 4: Run all gates:**
  - `npx tsc --noEmit -p .`
  - `npx tsc --noEmit -p tsconfig.sim.json`
  - `npm run lint`
  - `node scripts/vitest.mjs run`
  - `npm run build`

  Expected: all clean, and every test passes.

- [ ] **Step 5: Check by eye.**
  - `npm run dev`, then open `/?battle=3`: the clock and goal show, the city and forts stand, both armies are placed, and the AI defends. Retreat ends the battle with the retreat text.
  - Then open `/?battle=3&defend`: the AI masses and drives at your city.
  - Ledger what was seen.

- [ ] **Step 6: No commit.** Ledger the task.
