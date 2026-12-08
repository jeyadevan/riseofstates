# World Campaign, Plan 1: campaign rules Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The whole World Campaign played as rules, with no screen yet. This covers the generated world of provinces, powers, Treasury, armies, turns with one attack each, overpower, auto-resolve, AI powers, victory and defeat, and campaign saves. AI-only campaigns must play to a winner.

**Architecture:** A new DOM-free module `src/campaign/` holds the campaign as plain data (`Campaign`). Commands are validated and applied like the sim's. It has its own seeded RNG stored in the state. Battles are represented by `PendingBattle` and `BattleResult`, so Plan 2 can plug fought battles into the same path that auto-resolve uses.

**Tech Stack:** TypeScript strict, Vitest. The module reuses `src/sim/rng.ts`, `src/sim/types.ts` and `src/sim/config.ts`.

**Spec:** `docs/superpowers/specs/2026-12-08-world-campaign-core-design.md`

**This is plan 1 of 3.**
- Plan 2, fought battles: battle set-up from a `PendingBattle`, the battle AI's goal mode, the clock and early end, and turning the battle back into a `BattleResult`.
- Plan 3, screens and saves: the start-screen entry, the campaign screen, the battle prompt and result screens, and the storage slot.

Plans 2 and 3 are written once this plan's code exists.

## Global Constraints

- Deterministic:
  - every random draw comes from `campaign.rng` (a `Rng` from `src/sim/rng.ts`), never `Math.random`;
  - iterate powers and provinces by ascending id;
  - the same `CampaignSetup` and the same command sequence always give the same `Campaign`.
- `src/campaign/` is DOM-free. Add `"src/campaign"` to `include` in `tsconfig.sim.json`, so any browser global is a type error there.
- Original names only: provinces and powers get generated syllable names. Nothing from the reference game, and no real countries.
- Values from the spec:
  - rivals 4 to 6;
  - about 6 provinces per power;
  - levels 1 (ordinary), 2 (rare site) and 3 (capital);
  - forts 0 to 3;
  - garrison cap 40 (60 in a capital);
  - overpower at attacker strength ≥ 3× defender strength, forts included;
  - one attack per turn;
  - starting ages Ancient (0), Medieval (2) or Industrial (5).
- Nation perks: Traders +15% Treasury income; Builders' forts cost a third less; Legion gets +10% auto-resolve strength and units cost a tenth less.
- Campaign units are the land military kinds only: `light`, `heavy`, `ranged`, `cavalry`, `siege`. A kind can be recruited from its `UNIT_DEFS[kind].minAge`.
- Every number lives in `src/campaign/config.ts`, so Task 4's balance runs can tune them in one place.
- No commits. The user commits and pushes themselves. Work on a new branch `feature/campaign-core` cut from `main`.
- Formatting: project style (single quotes, 160 columns). Never run Prettier with defaults.
- Gates: `npx tsc --noEmit -p .`, `npx tsc --noEmit -p tsconfig.sim.json`, `npm run lint`, `node scripts/vitest.mjs run`.

## Review Focus

1. **An island province.** It must be reachable: every province joins every other through land borders and sea lanes, so no power is stranded. Pinned in Task 1.
2. **Survivors into a full province.**
   - A won attack fills the conquered province up to its cap.
   - A retreating defender's survivors fill a neighbour up to its cap.
   - Units beyond the cap are lost, and the cap is never exceeded.

   Pinned in Task 3.
3. **The player's capital falling during the AI powers' turns.** The campaign ends as lost, and `advance` stops at once with no further AI turns. Pinned in Task 3.
4. **A save made while a battle is pending.** It loads with the same pending battle and the same RNG state, so resolving it gives the same result as without the save. Pinned in Task 5.
5. **Spending what you don't have, or using units that can't act.**
   - Spending more Treasury than you hold is refused, and Treasury never goes negative.
   - Attacking or moving with units recruited or moved this turn, an empty army, or more units than stand there is refused.

   Pinned in Task 2.

---

### Task 1: World generation and campaign state

**Files:**
- Create: `src/campaign/types.ts`. All campaign types.
- Create: `src/campaign/config.ts`. All campaign numbers. Values not yet used in this task are added by the tasks that use them.
- Create: `src/campaign/names.ts`. Syllable name generator.
- Create: `src/campaign/generate.ts`. The world raster, provinces, adjacency, sea lanes, powers, start garrisons and goods.
- Modify: `tsconfig.sim.json`. Add `"src/campaign"` to `include`.
- Test: `tests/campaign-world.test.ts`.

**Interfaces:**
- Produces, in `src/campaign/types.ts`:
  ```ts
  export type CampaignUnit = 'light' | 'heavy' | 'ranged' | 'cavalry' | 'siege';
  export const CAMPAIGN_UNITS: readonly CampaignUnit[] = ['light', 'heavy', 'ranged', 'cavalry', 'siege'];
  export type Army = Partial<Record<CampaignUnit, number>>;
  export interface Province {
    id: number; name: string; owner: number; level: 1 | 2 | 3; good: RareGood | null; forts: number;
    garrison: Army; fresh: Army; // fresh ⊆ garrison: recruited or moved in this turn, cannot move or attack
    land: number[]; sea: number[]; // neighbour ids, ascending
    coastal: boolean; seed: number; cx: number; cy: number; // centre in raster cells, for drawing and distances
  }
  export interface Power {
    id: number; name: string; nation: NationKind; ai: AiDifficulty | null; capital: number;
    age: Age; treasury: number; alive: boolean; attacked: boolean; // attacked: this turn's attack is used
  }
  export interface CampaignSetup {
    seed: number; nation: NationKind; rivals: 4 | 5 | 6; difficulty: AiDifficulty; startAge: 0 | 2 | 5;
    /** Tests: the player's power is played by the AI too. */ allAi?: boolean;
  }
  export interface Campaign {
    version: 1; setup: CampaignSetup; rng: Rng; round: number; turn: number; // turn: id of the power taking its turn
    powers: Power[]; provinces: Province[];
    grid: { w: number; h: number; cells: number[] }; // province id per raster cell, -1 for sea
    pending: PendingBattle | null; outcome: 'playing' | 'won' | 'lost'; winner: number; // winner -1 until decided
    log: CampaignEvent[]; // events since the player's last turn began (the turn report)
  }
  export interface PendingBattle { from: number; to: number; attacker: number; defender: number; army: Army; kind: 'conquest' | 'defence' }
  export interface BattleResult { winner: 'attacker' | 'defender'; attackerSurvivors: Army; defenderSurvivors: Army; fortsLeft: number; retreat?: 'attacker' | 'defender' }
  export interface CampaignEvent { round: number; power: number; kind: 'attack' | 'surrender' | 'captured' | 'held' | 'eliminated' | 'age'; province: number; text: string }
  ```
- Produces, in `src/campaign/generate.ts`: `newCampaign(setup: CampaignSetup): Campaign`. The first turn starts with `START_TREASURY` and banks no income; income is banked from each later turn's start. Power 0 is the player (`ai: null` unless `allAi`, in which case it is `setup.difficulty`). The rivals are powers 1 to `rivals`, all at `setup.difficulty`.
- Produces, in `src/campaign/names.ts`: `provinceName(rng: Rng): string` and `powerName(rng: Rng): string`. Both are unique within a campaign; the generator retries on a clash.
- Produces, in `src/campaign/config.ts`, the values this task uses:
  - `WORLD_W = 160`, `WORLD_H = 100`;
  - `PROVINCES_PER_POWER = 6`;
  - `GARRISON_CAP = 40`, `CAPITAL_CAP = 60`;
  - `START_TREASURY = 100`;
  - `START_GARRISON` (an `Army` for an ordinary province) and `START_CAPITAL_GARRISON`. Kinds not open at the start age are left out.

- [ ] **Step 1: Write the failing tests** in `tests/campaign-world.test.ts`. Use a helper `setup(seed, rivals = 5)` that returns `{ seed, nation: 'traders', rivals, difficulty: 'normal', startAge: 0 }`.
  - `'makes about six provinces per power, all owned, each power one contiguous block round its capital'`:
    - For seeds 1 to 10 and rivals 4, 5 and 6: `provinces.length` is between `6 * powers - 3` and `6 * powers + 3`.
    - Every `owner` is between 0 and `rivals`.
    - Each power owns 4 to 9 provinces, including its capital, whose level is 3.
    - Each power's provinces are connected through `land`/`sea` links that stay inside that power.
  - `'joins every province to every other by land or sea'`: a BFS from province 0 over `land ∪ sea` reaches all provinces, for seeds 1 to 20 (Review Focus 1).
  - `'keeps neighbour lists symmetric, sorted and free of self-links'`.
  - `'grid cells name existing provinces, and each province owns at least 12 cells'`.
  - `'places rare goods on about a quarter of provinces, never on a capital, later-age goods further from capitals'`:
    - The share of provinces with a good is between 0.15 and 0.35.
    - A province has `level === 2` exactly when it has a good.
    - Over seeds 1 to 10, the mean distance from goods of `RARE_GOODS[g].age >= 4` to the nearest capital, measured in centres, is greater than the same mean for goods of age 1.
  - `'starts every power with treasury 100, the start age, a fort in its capital and garrisons'`:
    - capitals have `forts === 1`; other provinces have 0;
    - every garrison equals `START_GARRISON` (or `START_CAPITAL_GARRISON` for a capital);
    - every `fresh` is `{}`;
    - `round === 1`, `turn === 0`, `outcome === 'playing'`, `winner === -1`, `pending === null`.
  - `'leaves out units the start age cannot train'`: with `startAge: 0`, no garrison holds `heavy`, `cavalry` or `siege`.
  - `'is deterministic and names are unique'`:
    - `JSON.stringify(newCampaign(s))` is equal across two calls.
    - Province names are all distinct, and so are power names.
    - Seeds 1 and 2 differ.

- [ ] **Step 2: Run** `node scripts/vitest.mjs run tests/campaign-world.test.ts`. Expected: FAIL, because `newCampaign` cannot be resolved.

- [ ] **Step 3: Implement** the types, names, config and `newCampaign`. The approach is fixed; the details are yours:
  - **Land:** a fractal value-noise land mask on the `WORLD_W × WORLD_H` raster, with an elliptical falloff that gives one continent. Add 2 to 4 islands as noise blobs off its coast, each at least 60 cells. Discard land specks under 40 cells.
  - **Province seeds:** draw `PROVINCES_PER_POWER × powers` seeds on land by rejection sampling with a minimum spacing, giving each island at least one seed. Assign cells by multi-source BFS over land, so regions are contiguous.
  - **Neighbours:** `land` links come from 4-neighbour cell contacts.
    - Sea lanes link each island to its nearest coastal province on another landmass, measured in centres.
    - Then add up to 3 more lanes between coastal provinces under 25 cells apart that are not already linked.
    - `coastal` is true when a province touches a sea cell.
  - **Powers:**
    - Choose capitals by farthest-point sampling on graph distance (BFS hops over `land ∪ sea`), the first chosen at random.
    - Grow territories round-robin by BFS from the capitals, each power taking its nearest unowned neighbour in turn, until all provinces are owned.
  - **Rare goods:** about 1 province in 4, never a capital. Draw a good from those whose age rank matches the province's distance rank from the nearest capital.
  - **Seeds:** `seed` per province is `nextU32(rng)`.
  - **Rivals' nations:** drawn with `pick` from the three.

- [ ] **Step 4: Run** the test file. Expected: PASS. Then run `npx tsc --noEmit -p tsconfig.sim.json`. Expected: no errors.

- [ ] **Step 5: No commit** (Global Constraints).

### Task 2: Turn rules and commands

**Files:**
- Create: `src/campaign/rules.ts`.
- Modify: `src/campaign/config.ts`.
- Test: `tests/campaign-rules.test.ts`.

**Interfaces:**
- Consumes the Task 1 types and `newCampaign`.
- Produces, in `src/campaign/rules.ts`:
  ```ts
  export type CampaignCommand =
    | { kind: 'recruit'; province: number; unit: CampaignUnit; count: number }
    | { kind: 'fortify'; province: number }
    | { kind: 'research' }
    | { kind: 'move'; from: number; to: number; army: Army }
    | { kind: 'attack'; from: number; to: number; army: Army }
    | { kind: 'endTurn' };
  export type CommandResult = { ok: true } | { ok: false; reason: string };
  export function validateCampaignCommand(c: Campaign, power: number, cmd: CampaignCommand): CommandResult;
  export function applyCampaignCommand(c: Campaign, power: number, cmd: CampaignCommand): CommandResult; // validates, then applies
  export function income(c: Campaign, power: number): number;
  export function unitCost(c: Campaign, power: number, unit: CampaignUnit): number;
  export function fortCost(c: Campaign, power: number, province: number): number;
  export function ageCost(c: Campaign, power: number): number | null; // null at LAST_AGE
  export function capOf(p: Province): number; // GARRISON_CAP or CAPITAL_CAP
  export function armySize(a: Army): number;
  export function startTurn(c: Campaign, power: number): void; // banks income, clears fresh and attacked
  ```
  `attack` apply is completed in Task 3. In this task it validates, then calls `launchAttack(c, power, cmd)` from `src/campaign/battle.ts`; until Task 3, write that as a stub that throws.
- Produces, in `config.ts`:
  - `INCOME = { 1: 20, 2: 35, 3: 60 }` per turn, multiplied by `1 + INCOME_PER_AGE * age` with `INCOME_PER_AGE = 0.1`;
  - `UNIT_PRICE = { light: 10, ranged: 12, heavy: 14, cavalry: 18, siege: 24 }`, multiplied by `1 + UNIT_PRICE_PER_AGE * age` with `UNIT_PRICE_PER_AGE = 0.15`;
  - `FORT_PRICE = 60`, multiplied by `forts + 1`;
  - `AGE_PRICE_BASE = 300`, `AGE_PRICE_PER_AGE = 150`;
  - `DIFFICULTY_INCOME = { easy: 0.8, normal: 1, hard: 1.2 }`, for AI powers only;
  - `TRADERS_INCOME = 1.15`, `BUILDERS_FORT = 2 / 3`, `LEGION_UNIT = 0.9`.

  All costs are rounded to whole numbers. A level-2 province pays level-1 income until the owner's age reaches `RARE_GOODS[good].age`.

- [ ] **Step 1: Write the failing tests** in `tests/campaign-rules.test.ts`:
  - `'income counts provinces by level, age, nation and difficulty'`:
    - On a hand-set campaign, check `income` exactly for each case:
      - a Traders player holding 1 capital and 2 ordinary provinces at age 0 gets `Math.round((60 + 40) * 1.15)`;
      - an unopened rare province pays 20; at the good's age it pays 35;
      - a Hard AI is multiplied by 1.2.
  - `'recruit pays the price and adds fresh units, refused past the cap, the treasury or the age'`:
    - Recruiting 3 `light` costs `3 * unitCost` and adds them to both `garrison` and `fresh`.
    - `heavy` at age 0 is refused with `'Hoplites need the Classical Age'`. This text is built from `UNIT_DEFS.heavy.names[minAge]` plus an `s`, and `AGE_NAMES[minAge]`.
    - Going past the cap is refused with `` `${province.name} can hold no more than 40 units` ``.
    - Recruiting more than you can pay for is refused with `'Not enough Treasury'`, and Treasury is unchanged (Review Focus 5).
  - `'fortify costs 60, 120, 180 and stops at 3; Builders pay two thirds'`.
  - `'research raises the age at once and costs 300 + 150 per age; Legion units cost a tenth less'`.
  - `'move shifts units between own neighbours; moved units are fresh and cannot move again'` (Review Focus 5):
    - moving units into an enemy province is refused with `'You can only move into your own provinces'`;
    - moving to a non-neighbour is refused with `'Not a neighbouring province'`;
    - moving fresh units is refused with `'Those units have already moved this turn'`;
    - moving more units than stand there is refused with `'Not that many units there'`;
    - an empty army is refused with `'Choose some units'`;
    - going past the target's cap is refused.
  - `'attack is refused on your own province, a non-neighbour, a second time in a turn, with fresh or no units'`: each case gets its own reason string. Use `'You have already attacked this turn'` for the second attack.
  - `'only the power whose turn it is may act'`: for any command from another power, the reason is `'Not your turn'`.
  - `'endTurn passes to the next living power and starts its turn; a new round begins after the last'`:
    - `turn` advances past dead powers;
    - `round` increments when play wraps to power 0;
    - `startTurn` banks income and clears `fresh` and `attacked` for the power whose turn begins.

- [ ] **Step 2: Run** `node scripts/vitest.mjs run tests/campaign-rules.test.ts`. Expected: FAIL, because `rules.ts` is missing.

- [ ] **Step 3: Implement** `rules.ts`, adding the config values to `config.ts`.

- [ ] **Step 4: Run** the campaign tests. Expected: PASS.

- [ ] **Step 5: No commit.**

### Task 3: Attacks, overpower, auto-resolve and results

**Files:**
- Create: `src/campaign/battle.ts`.
- Modify: `src/campaign/config.ts`.
- Modify: `src/campaign/rules.ts`, to replace the stub call.
- Test: `tests/campaign-battle.test.ts`.

**Interfaces:**
- Consumes the Task 2 rules.
- Produces, in `src/campaign/battle.ts`:
  ```ts
  export function unitStrength(unit: CampaignUnit, age: Age): number;   // sqrt(hp × damage / period) × tierScale(age), from UNIT_DEFS
  export function armyStrength(c: Campaign, power: number, army: Army): number; // × LEGION_STRENGTH (1.1) for Legion
  export function defenceStrength(c: Campaign, province: number, army?: Army): number; // garrison (or army) × (1 + FORT_BONUS × forts) × (level 3 ? CAPITAL_BONUS : 1)
  export function odds(c: Campaign, attack: PendingBattle): number; // attacker's chance to win an auto-resolve, 0..1
  export function launchAttack(c: Campaign, power: number, cmd: { from: number; to: number; army: Army }): void;
  export function autoResolve(c: Campaign, b: PendingBattle): BattleResult; // draws from c.rng
  export function applyBattleResult(c: Campaign, b: PendingBattle, r: BattleResult): void;
  export function resolvePending(c: Campaign): void; // auto-resolves c.pending and applies it
  ```
- Produces, in `config.ts`:
  - `OVERPOWER = 3`;
  - `FORT_BONUS = 0.25`;
  - `CAPITAL_BONUS = 1.2`;
  - `LEGION_STRENGTH = 1.1`;
  - `LUCK = 0.2`, a ±20% strength swing;
  - `SHARPNESS = 2.5`, the exponent `k` in `odds = A^k / (A^k + D^k)`.
- **`launchAttack` rules:**
  1. Remove the army from `from` and set `attacked`.
  2. Build `b: PendingBattle`. Its kind is `'defence'` when the defender is the human player (`ai === null`), otherwise `'conquest'`.
  3. If `armyStrength >= OVERPOWER × defenceStrength`, the province surrenders:
     - the result is `{ winner: 'attacker', attackerSurvivors: army, defenderSurvivors: {}, fortsLeft: max(0, forts − 1) }`;
     - apply it, and log a `'surrender'` event.
  4. Otherwise, if either side is the human player (and `allAi` is off), set `c.pending = b` and stop.
  5. Otherwise call `resolvePending`.
- **`autoResolve`:**
  - Each side's strength is multiplied by `1 + LUCK × (2 × nextFloat − 1)`.
  - The winner is the stronger side after luck.
  - The loser's survivors are 0 if it is the defender. If it is the attacker, they are `round(count × max(0, 1 − 1.3 × D/A))`, which is 0 for an even fight.
  - The winner loses `round(count × min(0.9, 0.6 × (L/W)))` of each kind, where `L/W` is the loser's strength over the winner's. A closer fight costs more.
  - `fortsLeft` is `forts − 1`, not below 0, if the attacker wins; otherwise it is `forts`.
- **`applyBattleResult`:**
  - Clear `c.pending`.
  - **If the attacker won:**
    - The province changes owner.
    - Its garrison becomes the attacker's survivors, capped at `capOf`, with any excess lost. All of them are fresh.
    - `forts = fortsLeft`, and a `'captured'` event is logged.
  - **If the attacker lost:**
    - Its survivors return to `from`, capped, if the attacker still owns it; otherwise they are lost.
    - The defender's garrison becomes its survivors.
    - `forts = fortsLeft`, and a `'held'` event is logged.
  - **`retreat === 'defender'`:** the defender's survivors go to its neighbouring province (land, then sea, lowest id first) with the most room, up to that room; the rest are lost.
  - **A captured capital:**
    - The power is no longer `alive`.
    - All its provinces pass to the captor, keeping their forts, with garrison and fresh cleared.
    - An `'eliminated'` event is logged.
    - If the eliminated power is the human, `outcome = 'lost'`.
    - If only one power is left alive, `winner` is that power, and `outcome` is `'won'` if it is the human. In an `allAi` campaign, `outcome` is `'won'` for any last power.

- [ ] **Step 1: Write the failing tests** in `tests/campaign-battle.test.ts`. Use a hand-set two-province fixture helper that sets owners, garrisons, ages and forts directly.
  - `'unit strength grows with age; forts and capitals make defence stronger'`.
  - `'an attack three times stronger takes the province without a battle, at the cost of one fort'`: the attacker's whole army arrives fresh, and the log has `'surrender'`.
  - `'an attack involving the player waits as a pending battle; one between AI powers resolves at once'`.
  - `'auto-resolve: the stronger side usually wins, a close fight costs more, and the same RNG state gives the same result'`:
    - Over 200 draws, a 2:1 attacker wins more than 80% of the time and a 1:2 attacker less than 20%.
    - The winner's losses are larger at 1.2:1 than at 2.5:1.
    - Two clones of the campaign give equal results.
  - `'a won attack fills the province to its cap; the rest are lost'` (Review Focus 2).
  - `'a lost attack returns survivors home; forts left are what the result says'`.
  - `'a retreating defender falls back to the neighbour with most room, losing what does not fit'` (Review Focus 2).
  - `'taking a capital eliminates the power and annexes its land with garrisons disbanded'`.
  - `'the last power standing wins; the player losing their capital ends the campaign as lost'` (Review Focus 3, the state part).

- [ ] **Step 2: Run** `node scripts/vitest.mjs run tests/campaign-battle.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** `battle.ts`, and wire `applyCampaignCommand('attack')` to `launchAttack`.

- [ ] **Step 4: Run** `node scripts/vitest.mjs run tests/campaign-` to run all campaign tests. Expected: PASS.

- [ ] **Step 5: No commit.**

### Task 4: AI powers, advancing play, and balance

**Files:**
- Create: `src/campaign/ai.ts`.
- Create: `src/campaign/play.ts`.
- Modify: `src/campaign/config.ts`, for tuning.
- Test: `tests/campaign-ai.test.ts`.

**Interfaces:**
- Consumes everything above.
- Produces, in `src/campaign/ai.ts`: `aiTurn(c: Campaign, power: number): void`. It issues only commands that validate (through `applyCampaignCommand`), and always ends with `endTurn` unless `c.pending` was set by its attack.
- Produces, in `src/campaign/play.ts`:
  - `advance(c: Campaign): void`. It runs AI turns until it is the human's turn (`powers[c.turn].ai === null`), a battle is pending, or `outcome !== 'playing'`. When `allAi` is on, it plays every turn until the campaign ends or `maxRounds` is reached.
  - `playUntil(c: Campaign, maxRounds: number): void`, a test helper with the same loop and a round limit.
  - When the human's turn begins, `c.log` is cleared at that moment, so the log holds exactly the report since their last turn.
  - `advance` after `resolvePending` continues from where the attack interrupted. That means the AI power's turn ends: `endTurn` is applied for it.
- **AI rules** (spec "The AI powers"). Thresholds go in `config.ts`:
  - `AI_ATTACK_ODDS = { easy: 0.75, normal: 0.6, hard: 0.5 }`;
  - `AI_RESERVE = 0.3`, the share of Treasury kept back before recruiting.

  In order:
  1. Research the next age if `treasury − ageCost ≥ AI_RESERVE × treasury`.
  2. Fortify the capital to 2 forts, then the most threatened border province to 1 fort. The threat is the largest neighbouring enemy strength over its own.
  3. Recruit into the capital and the most threatened border provinces, the strongest affordable kind mixed with cheaper ones, while staying above the reserve.
  4. Move non-fresh units from provinces with no enemy neighbour one step towards the nearest border province, by BFS.
  5. Attack the enemy neighbour with the best `odds` if it is at least `AI_ATTACK_ODDS[difficulty]`, using all non-fresh units of the source province except a quarter left behind. An attack from a capital keeps half.
  6. `endTurn`.

- [ ] **Step 1: Write the failing tests** in `tests/campaign-ai.test.ts`:
  - `'AI-only campaigns end with one power standing within 60 to 150 rounds'`:
    - For seeds 1 to 6 with rivals 5, and seed 7 with rivals 6 and `startAge: 2`, call `playUntil(c, 200)`.
    - Expect `winner >= 0`, `outcome === 'won'`, and `60 <= round <= 150`.
  - `'AI powers never issue a refused command'`: wrap `applyCampaignCommand` through an exported counter (`aiRefusals(): number` in `ai.ts`), and after the runs above expect it to be 0.
  - `'AI powers advance through the ages and fortify'`: by round 40 of seed 1, the median age is 2 or more, and at least half of the living powers' capitals have 2 or more forts.
  - `'advance stops at the human's turn, and at a battle that involves the human'`:
    - Start a normal campaign and play power 0's turn with `endTurn`.
    - `advance` stops either with `turn === 0` and `round === 2`, or with `pending` set and `pending.defender === 0`.
  - `'the player losing their capital during AI turns ends the campaign at once'` (Review Focus 3):
    - Set power 0's capital to 1 garrison unit, and give its neighbour huge armies that are not fresh.
    - Run `advance`, auto-resolving any pending battle with `resolvePending`, and then `advance` again until it stops.
    - Expect `outcome === 'lost'`. After that, `advance` changes nothing: `JSON.stringify` is equal before and after.
  - `'a full AI campaign of 150 rounds runs in under 2 seconds'`.

- [ ] **Step 2: Run** `node scripts/vitest.mjs run tests/campaign-ai.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** `ai.ts` and `play.ts`. Then tune `config.ts` until the balance tests pass. Record each changed number and why in the ledger. Tune in this order: attack odds, income, prices, `SHARPNESS`.

- [ ] **Step 4: Run** all campaign tests. Expected: PASS. Then run the full gates (Global Constraints). Expected: all clean.

- [ ] **Step 5: No commit.**

### Task 5: Campaign saves

**Files:**
- Create: `src/campaign/save.ts`.
- Test: `tests/campaign-save.test.ts`.

**Interfaces:**
- Consumes `Campaign`.
- Produces, in `src/campaign/save.ts`:
  - `saveCampaign(c: Campaign): string`, which writes JSON `{ format: 'rise-of-states-campaign', version: 1, campaign }`;
  - `loadCampaign(text: string): Campaign`, which throws `Error('Not a campaign save')` when `format` is wrong and `Error('This campaign was saved by a newer version')` when `version > 1`.

  The in-battle save, a campaign together with a battle session, is Plan 3. It wraps this format.

- [ ] **Step 1: Write the failing tests** in `tests/campaign-save.test.ts`:
  - `'round-trips a campaign exactly'`: compare `JSON.stringify` before and after, at round 1 and after 20 AI-only rounds.
  - `'a campaign continued from a save plays out exactly as one never saved'`:
    - Play A for 30 rounds, save it, load it as B, and play both for another 30.
    - Expect `JSON.stringify(A) === JSON.stringify(B)`.
  - `'a save with a battle pending loads with it, and resolving it gives the same result'` (Review Focus 4).
  - `'refuses text that is not a campaign save, or from a newer version'`: a match save from `saveGame` must also be refused with `'Not a campaign save'`.

- [ ] **Step 2: Run** `node scripts/vitest.mjs run tests/campaign-save.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** `save.ts`.

- [ ] **Step 4: Run** the full gates. Expected: all clean, and every campaign test passes.

- [ ] **Step 5: No commit.**
