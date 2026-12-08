# World Campaign: alliances and help requests. Implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the player make and break alliances on the world map. Let them ask an ally for supplies or troops, and have the convoy ambushed on the way and settled by auto-resolve. Also add the payoff: stores, generals and arriving soldiers. The campaign ends in a final war.

**Architecture:**
- **Campaign rules stay plain data and commands, like Plans 1–3.**
  - New campaign fields hold the alliances, the trust and cooldown counters, one convoy on the road, province stores, and a `general` unit kind.
  - New commands: `propose`, `breakAlliance`, `askHelp`.
  - `src/campaign/diplomacy.ts` answers alliance questions.
  - `src/campaign/convoy.ts` sends, cancels and delivers convoys and sets up ambushes.
- **An ambush is a `PendingBattle` of kind `rescue`.** The existing auto-resolve, `applyBattleResult` and flow settle it.
- **The screens** get a diplomacy section, a help form, ally and convoy marks, a rescue prompt, and a rescue result.

**Tech Stack:** TypeScript strict, Vitest (node environment, `renderToStaticMarkup` for components), React HUD, Canvas 2D.

**Spec:** `docs/superpowers/specs/2026-12-08-world-campaign-rescue-design.md`.
- **This plan covers:** "Alliances", "Asking for help", "Auto-resolving a rescue", "The payoff" (auto-resolve parts), "Screens" and "Saving".
- **Plan B covers:** the fought rescue battle ("The rescue battle"), the **Fight** button on the rescue prompt, and generals and supply wagons inside fought conquest and defence battles.

## Global Constraints

- **Only the player has allies,** at most **2** at once (`MAX_ALLIES`). Everyone starts at war.
- **Proposals:**
  - one proposal per turn;
  - a power that refused is not asked again for **3** turns (`REFUSAL_TURNS`);
  - after you break an alliance, no power accepts one for **10** turns (`DISTRUST_TURNS`).
  - The AI never breaks an alliance.
- **The AI accepts** only if both hold:
  - you are not its strongest neighbour by total army strength;
  - it borders a power other than you whose total army is stronger than its own.
- **Allies may not attack each other.** The rules refuse it, and the AI never picks an ally as a target.
- **The final war.** At the start of any turn, if every living power is the player or an ally, and at least two powers live, every alliance ends. The log says: "The last alliances end. The final war begins."
- **Help requests:**
  - only from a border province (one with an enemy neighbour);
  - they don't use the turn's attack;
  - each ally helps at most once every **3** turns (`HELP_TURNS`);
  - only **one convoy on the road** at a time.
- **What an ally sends:**
  - **Supplies:** **6** wagons (`CONVOY_WAGONS`).
  - **Troops:** a general and up to **6** soldiers (`CONVOY_TROOPS`).
    - The soldiers come from the ally's largest garrison by count.
    - They are only kinds the player's age can field, and they join as the player's units.
    - The ally refuses if sending them would leave that garrison under **a quarter** of its cap (`ALLY_KEEP = 0.25`).
- **The convoy arrives at the start of the player's next turn.**
  - The final-war check comes first.
  - It is cancelled if the province is lost, the ally is gone, or the alliance has ended. When cancelled, nothing arrives, the ally gets its soldiers back, and the escort is free.
- **The ambush.** The enemy neighbour with the strongest garrison ambushes with **40%** of that garrison (`AMBUSH_SHARE`), rounded up by kind.
  - With no enemy neighbour holding troops, the convoy arrives safely.
- **The escort** stays in its province's garrison (it defends), but cannot move or attack while the convoy is on the road.
- **The rescue win share** is 60% (`RESCUE_SHARE`). The prompt says "Bring ⌈60% × wagons⌉ of N wagons to X within 20:00" or "Bring the general to X within 20:00".
- **Auto-resolving a rescue:**
  - The odds use the ambush army against your escort plus the convoy's troops, with no forts and no capital bonus.
  - On a win, the convoy arrives whole. On a loss, nothing arrives and the general dies.
- **Stores** are counted in wagons, at most **12** (`MAX_STORES`).
  - The next attack launched from the province spends them, win or lose, for **+3%** attack strength per wagon (`STORES_BONUS`).
  - Stores are lost if the province falls.
- **The general** is a campaign unit kind (`general`). It cannot be recruited, moves and fights like any unit, and counts towards the cap.
  - An army or garrison with at least one general has **+10%** strength (`GENERAL_BONUS = 1.1`). A second general adds nothing.
- **Saves:**
  - The file format goes to **version 3**.
  - Versions 1 and 2 load, with no allies, convoy, stores or generals.
  - `Campaign.version` stays `1`.
- **Determinism.** No new random draws except the existing auto-resolve's. AI-only campaigns (`allAi`) play exactly as before, and `aiRefusals()` stays 0.
- **Code conventions:**
  - Never run Prettier with defaults (single quotes, 160 columns).
  - The files are CRLF.
  - No commits unless the user asks.
  - Work on branch `feature/campaign-alliances`.
- **Gates:**
  - `npx tsc --noEmit -p .`
  - `npx tsc --noEmit -p tsconfig.sim.json`
  - `npm run lint`
  - `node scripts/vitest.mjs run`
  - `npm run build`

## Review Focus

1. **The player breaks an alliance while that ally's convoy is on the road.** The convoy is cancelled at once, the ally's soldiers go back, and the escort can move again in the same turn.
2. **The escort province is attacked and loses units before the convoy arrives.** The ambush takes only the escort units still there, and none are created from nothing.
3. **Rescue troops or escort survivors come home to a full province.** The garrison never goes past its cap. What doesn't fit is lost, and that never throws.
4. **A version 2 save taken with a conquest battle waiting (and a fought battle inside).** It still loads and resolves, and the new fields come in with their defaults.
5. **An allied AI's turn.** It never attacks the player, never counts the player's border as a threat, and issues no refused command (`aiRefusals()` stays 0) in a campaign where the player has allies.

Each line has a test in the task that owns it: Task 5 (1), Task 6 (2, 3), Task 1 (4), Task 3 (5).

---

### Task 1: Data, defaults and save version 3

**Files:**
- Modify: `src/campaign/types.ts`, `src/campaign/config.ts`, `src/campaign/generate.ts`, `src/campaign/save.ts`, `src/campaign/rules.ts` (recruit check), `src/campaign/ai.ts` (recruit kinds), `src/campaign/fought.ts` (rescue guard and generals sitting out), `src/campaign/view.ts` (recruit rows)
- Test: `tests/campaign-save.test.ts`, `tests/campaign-rules.test.ts`

**Interfaces:**
- **Produces, types (`types.ts`):**
  - `CampaignUnit` gains `'general'`. `CAMPAIGN_UNITS` ends with `'general'`.
  - `RECRUITABLE: readonly CampaignUnit[] = ['light', 'heavy', 'ranged', 'cavalry', 'siege']`.
  - `Province.stores: number` (wagons, 0 to 12).
  - `Power.refusedUntil: number`: the round from which it may be asked again; 0 at start.
  - `Power.helpFrom: number`: the round from which it may help again; 0 at start.
  - `Campaign.allies: number[]`, ascending.
  - `Campaign.distrustUntil: number`: no alliance is accepted while `round < distrustUntil`; 0 at start.
  - `Campaign.proposedRound: number`: the round of the player's last proposal; -1 at start.
  - `Campaign.convoy: Convoy | null`.
  - `Convoy`:
    ```ts
    export type Help = 'supplies' | 'troops';
    export interface Convoy { ally: number; source: number; province: number; help: Help; wagons: number; troops: Army; escort: Army; arrives: number }
    ```
    `source` is -1 for supplies. `troops` holds the general and the soldiers.
  - `RescueCargo`: `{ ally: number; help: Help; wagons: number; troops: Army; escort: Army }`.
  - `PendingBattle.kind` gains `'rescue'`, plus two optional fields:
    - `rescue?: RescueCargo`, on rescues only;
    - `stores?: number`, the wagons an attack carries (present only when > 0).
  - `BattleResult.arrived?: { wagons: number; troops: Army }`, on rescues only.
  - `CampaignEvent.kind` gains `'alliance' | 'finalWar' | 'convoy'`.
- **Produces, config (`config.ts`):**
  - `MAX_ALLIES = 2`, `REFUSAL_TURNS = 3`, `DISTRUST_TURNS = 10`, `HELP_TURNS = 3`
  - `CONVOY_WAGONS = 6`, `CONVOY_TROOPS = 6`, `ALLY_KEEP = 0.25`, `AMBUSH_SHARE = 0.4`
  - `RESCUE_SHARE = 0.6`, `MAX_STORES = 12`, `STORES_BONUS = 0.03`, `GENERAL_BONUS = 1.1`
- **Produces, save (`save.ts`):** `VERSION = 3`. `loadCampaignFile` upgrades a version 1–2 campaign in place with the defaults above. It does that through `upgradeCampaign(c: Campaign): void`, which is not exported.

- [ ] **Step 1: Write the failing tests**

In `tests/campaign-save.test.ts`:
- Change the "newer version" test to set `newer.version = 4`.
- Add these tests:

```ts
it('a new campaign starts with no allies, convoy, stores or cooldowns', () => {
  const c = newCampaign(setup(5));
  expect(c.allies).toEqual([]);
  expect(c.convoy).toBeNull();
  expect(c.distrustUntil).toBe(0);
  expect(c.proposedRound).toBe(-1);
  expect(c.provinces.every((p) => p.stores === 0)).toBe(true);
  expect(c.powers.every((p) => p.refusedUntil === 0 && p.helpFrom === 0)).toBe(true);
});

it('a version 2 save with a battle in progress loads with the new fields at their defaults', () => {
  const { c } = pendingCampaign('attack');
  const s = new Session(battleSetup(c, c.pending!));
  s.run(120);
  const old = JSON.parse(JSON.stringify(c)) as Record<string, unknown>;
  for (const k of ['allies', 'distrustUntil', 'proposedRound', 'convoy']) delete old[k];
  for (const p of old.provinces as Record<string, unknown>[]) delete p.stores;
  for (const p of old.powers as Record<string, unknown>[]) {
    delete p.refusedUntil;
    delete p.helpFrom;
  }
  const back = loadCampaignFile(JSON.stringify({ format: 'rise-of-states-campaign', version: 2, campaign: old, battle: saveGame(s) }));
  expect(JSON.stringify(back.campaign)).toBe(JSON.stringify(c));
  expect(back.battle).not.toBeNull();
  resolvePending(back.campaign);
  expect(back.campaign.pending).toBeNull();
});
```

In `tests/campaign-rules.test.ts`, add:

```ts
it('a general cannot be recruited', () => {
  const c = newCampaign({ seed: 9, nation: 'traders', rivals: 4, difficulty: 'normal', startAge: 2 });
  const r = validateCampaignCommand(c, 0, { kind: 'recruit', province: c.powers[0]!.capital, unit: 'general', count: 1 });
  expect(r).toEqual({ ok: false, reason: 'Not a unit you can recruit' });
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `node scripts/vitest.mjs run tests/campaign-save.test.ts tests/campaign-rules.test.ts`
Expected: FAIL. TypeScript errors about the missing fields and `'general'`; the new-campaign defaults are undefined.

- [ ] **Step 3: Implement the types, config, defaults and upgrade**

- **Types and config:** as in Interfaces.
- **`generate.ts`:** initialises the new fields.
- **`rules.ts` recruit check:** use `RECRUITABLE`, keeping the existing refusal text.
- **`ai.ts` step 3:** `kinds = RECRUITABLE.filter(...)`.
- **`view.ts` recruit rows:** loop over `RECRUITABLE`.
- **`fought.ts`:**
  - `battleSetup` throws `'A rescue is not fought yet'` for `kind === 'rescue'`.
  - Until Plan B, generals sit out fought battles:
    - `battleSetup` passes both armies without `general`.
    - `battleResult` adds each side's generals back to its survivors: `b.army.general` for the attacker, `to.garrison.general` for the defender.

    Settling then sends them home, into the taken province, or back with a retreating defender, like any survivors.

- [ ] **Step 4: Run the tests and the campaign suite**

Run: `node scripts/vitest.mjs run tests/campaign-save.test.ts tests/campaign-rules.test.ts tests/campaign-ai.test.ts tests/campaign-fought.test.ts`
Expected: PASS. The recorded AI campaigns are unchanged.

---

### Task 2: Proposing and breaking alliances

**Files:**
- Create: `src/campaign/diplomacy.ts`
- Modify: `src/campaign/rules.ts`, `src/campaign/flow.ts` (re-export `humanPower` from diplomacy)
- Test: `tests/campaign-alliance.test.ts`, plus a helper in `tests/helpers.ts`

**Interfaces:**
- **Consumes:** Task 1's fields and constants; `armyStrength` from `battle.ts`.
- **Produces, in `diplomacy.ts`:**
  - `humanPower(c: Campaign): number`: moved here from `flow.ts`, which re-exports it.
  - `allied(c: Campaign, a: number, b: number): boolean`: true when one of the two is the player and the other is in `c.allies`.
  - `powerStrength(c: Campaign, power: number): number`: the sum of `armyStrength` over the power's garrisons.
  - `allianceAnswer(c: Campaign, power: number): { ok: true } | { ok: false; reason: string }`. Its reasons:
    - `` `${name} sees you as its greatest threat.` ``: you are a neighbour, and your strength is ≥ every other neighbour's.
    - `` `${name} fears no one enough to need allies.` ``: no neighbour other than you is stronger than it.

    A power's neighbours are the owners of provinces next to its own, over land or sea, other than itself.
- **Produces, in `rules.ts`:**
  - `CampaignCommand` gains `{ kind: 'propose'; power: number }` and `{ kind: 'breakAlliance'; power: number }`.
  - **`propose` validation, in order.** Each check has its exact text:
    - `'Not a power you can ally with'`: the power is not a living AI power.
    - `` `${name} is already your ally` ``
    - `` `You already have ${MAX_ALLIES} allies` ``
    - `'You have already proposed an alliance this turn'`: `proposedRound === round`.
    - `` `No power will ally with you for ${n} more ${turn|turns}: you broke an alliance` ``: while `round < distrustUntil`.
    - `` `${name} refused you lately: ask again in ${n} ${turn|turns}` ``: while `round < refusedUntil`.
  - **`propose` applied:**
    - Sets `proposedRound`.
    - If accepted: adds the power to `allies` (kept sorted) and logs `alliance` with `` `${name} agreed to an alliance with you.` ``.
    - If refused: sets `refusedUntil = round + REFUSAL_TURNS` and logs `alliance` with `` `${name} refused an alliance. ${reason}` ``.
  - **`breakAlliance`:**
    - Validation: `'Not your ally'`.
    - Applied: removes the ally, sets `distrustUntil = round + DISTRUST_TURNS`, and logs `alliance` with `` `You broke your alliance with ${name}.` ``.
    - Convoy cancellation is added in Task 5.
  - **`attack` validation:** adds `` `You are allied with ${name}` `` when `allied(c, power, to.owner)`.
- **Produces, test helper in `tests/helpers.ts`:** `allyCampaign(): { c: Campaign; p: number; enemy: number; ally: number }`.
  - It uses seed 3, Traders, 4 rivals, Ancient.
  - `p`: a non-capital province of power 0 with a land neighbour owned by an AI power `enemy`.
  - `ally`: the lowest-id living AI power other than `enemy`.
  - Sets `c.allies = [ally]`, and `p`'s garrison to `{ light: 10, ranged: 6 }` with `fresh = {}`.

- [ ] **Step 1: Write the failing tests in `tests/campaign-alliance.test.ts`**

```ts
it('a power accepts when a stronger neighbour threatens it and you are not its greatest threat', () => {
  const c = newCampaign(setup);
  const t = /* a power that borders power 0 and one other power */;
  // make a third neighbour of t much stronger than t; weaken the player's garrisons below that neighbour's
  expect(allianceAnswer(c, t)).toEqual({ ok: true });
  expect(applyCampaignCommand(c, 0, { kind: 'propose', power: t })).toEqual({ ok: true });
  expect(c.allies).toEqual([t]);
  expect(c.log.at(-1)!.text).toBe(`${c.powers[t]!.name} agreed to an alliance with you.`);
});

it('a power that sees you as its greatest threat refuses, and is not asked again for 3 turns', () => {
  // make the player's garrisons far stronger than anyone's
  applyCampaignCommand(c, 0, { kind: 'propose', power: t });
  expect(c.allies).toEqual([]);
  expect(c.log.at(-1)!.text).toBe(`${name} refused an alliance. ${name} sees you as its greatest threat.`);
  expect(c.powers[t]!.refusedUntil).toBe(c.round + 3);
  c.proposedRound = -1;
  expect(validateCampaignCommand(c, 0, { kind: 'propose', power: t })).toEqual({ ok: false, reason: `${name} refused you lately: ask again in 3 turns` });
});

it('a power with no stronger neighbour than itself refuses', () => { /* reason: `${name} fears no one enough to need allies.` */ });

it('one proposal per turn, at most two allies, never yourself or a fallen power', () => { /* each refusal text from Interfaces */ });

it('breaking an alliance ends it, and no power accepts another for 10 turns', () => {
  const { c, ally } = allyCampaign();
  expect(applyCampaignCommand(c, 0, { kind: 'breakAlliance', power: ally })).toEqual({ ok: true });
  expect(c.allies).toEqual([]);
  expect(c.distrustUntil).toBe(c.round + 10);
  const other = c.powers.find((p) => p.alive && p.ai && p.id !== ally)!.id;
  expect(validateCampaignCommand(c, 0, { kind: 'propose', power: other })).toEqual({ ok: false, reason: 'No power will ally with you for 10 more turns: you broke an alliance' });
});

it('allies cannot attack each other', () => {
  // a province of power 0 next to one of `ally`'s (find one, or hand one to the ally)
  expect(validateCampaignCommand(c, 0, { kind: 'attack', from, to, army: { light: 1 } })).toEqual({ ok: false, reason: `You are allied with ${allyName}` });
});
```

Set up each case by editing the garrisons on the generated map. The comments mark set-up that is left to the implementer; the assertions are fixed.

- [ ] **Step 2: Run and watch them fail**

Run: `node scripts/vitest.mjs run tests/campaign-alliance.test.ts`
Expected: FAIL. `allianceAnswer` is not exported, and `propose` is not a command.

- [ ] **Step 3: Implement `diplomacy.ts` and the commands as in Interfaces**

- [ ] **Step 4: Run them, and the campaign suites**

Run: `node scripts/vitest.mjs run tests/campaign-alliance.test.ts tests/campaign-rules.test.ts tests/campaign-flow.test.ts`
Expected: PASS.

---

### Task 3: Allies in the AI's turn, the final war, a fallen ally

**Files:**
- Modify: `src/campaign/ai.ts`, `src/campaign/rules.ts` (`startTurn`), `src/campaign/battle.ts` (`eliminate`), `src/campaign/diplomacy.ts`
- Test: `tests/campaign-alliance.test.ts`

**Interfaces:**
- **Consumes:** `allied` (Task 2).
- **Produces:**
  - `checkFinalWar(c: Campaign): void` in `diplomacy.ts`. It is called first in `startTurn`.
    - When `allies.length > 0` and every living power is the player or an ally, with at least two alive: it empties `allies` and logs `finalWar` with `'The last alliances end. The final war begins.'`.
    - The log entry's power is the player, and its province is the player's capital.
  - **`ai.ts`:**
    - `isBorder` and `threat` treat a neighbour province owned by an ally of the power as friendly.
    - The attack search skips any target owned by an ally of the power.
  - **`eliminate`:** removes the fallen power from `c.allies`.

- [ ] **Step 1: Write the failing tests**

```ts
it('an allied AI never attacks the player, and issues no refused command', () => {
  const { c, ally } = allyCampaign();
  const before = aiRefusals();
  for (let i = 0; i < 400 && c.outcome === 'playing' && c.round < 30; i++) {
    if (c.pending) {
      expect(c.pending.attacker === ally && c.pending.defender === 0).toBe(false);
      resolvePending(c);
    } else if (c.turn === 0) applyCampaignCommand(c, 0, { kind: 'endTurn' });
    else advance(c);
  }
  expect(aiRefusals()).toBe(before);
});

it('an ally does not count your border as a threat when it fortifies', () => {
  // an ally province whose only foreign neighbour is the player's: isBorder is false for it
  // (export `isBorder` from ai.ts for the test)
});

it('when only you and your allies remain, the alliances end and the final war is logged', () => {
  const { c, ally } = allyCampaign();
  for (const p of c.powers) if (p.id !== 0 && p.id !== ally) p.alive = false;
  applyCampaignCommand(c, 0, { kind: 'endTurn' });
  expect(c.allies).toEqual([]);
  expect(c.log.some((e) => e.kind === 'finalWar' && e.text === 'The last alliances end. The final war begins.')).toBe(true);
});

it('a fallen ally leaves the alliance', () => {
  // hand the ally's capital to an enemy through a settled battle (pendingCampaign style); expect c.allies not to contain it
});
```

- [ ] **Step 2: Run and watch them fail**

Run: `node scripts/vitest.mjs run tests/campaign-alliance.test.ts`
Expected: FAIL. The ally attacks or is refused, and there is no final war.

- [ ] **Step 3: Implement as in Interfaces**

- [ ] **Step 4: Run them and the AI suite**

Run: `node scripts/vitest.mjs run tests/campaign-alliance.test.ts tests/campaign-ai.test.ts`
Expected: PASS. AI-only results are unchanged.

---

### Task 4: Generals and stores in auto-resolve

**Files:**
- Modify: `src/campaign/battle.ts`
- Test: `tests/campaign-battle.test.ts`

**Interfaces:**
- **Consumes:** `GENERAL_BONUS`, `STORES_BONUS`, `Province.stores`, `PendingBattle.stores`.
- **Produces, in `battle.ts`:**
  - `armyStrength` multiplies by `GENERAL_BONUS` when `(army.general ?? 0) > 0`. The general's own `unitStrength` counts like any unit's.
  - `attackStrength(c: Campaign, b: PendingBattle): number` = `armyStrength(c, b.attacker, b.army) * (1 + STORES_BONUS * (b.stores ?? 0))`. It is used by `odds`, `autoResolve` and the overpower check.
  - **`launchAttack`:** moves the `from` province's stores into the pending battle (`b.stores`, only when > 0) and sets them to 0. This happens before the overpower check.
  - **`settle`:** sets the captured province's `stores` to 0.

- [ ] **Step 1: Write the failing tests**

```ts
it('a general adds a tenth to his army, and a second adds nothing', () => {
  const c = newCampaign(setup);
  const base = armyStrength(c, 0, { light: 10 });
  const one = armyStrength(c, 0, { light: 10, general: 1 });
  const two = armyStrength(c, 0, { light: 10, general: 2 });
  expect(one).toBeCloseTo((base + unitStrength('general', c.powers[0]!.age)) * 1.1);
  expect(two).toBeCloseTo((base + 2 * unitStrength('general', c.powers[0]!.age)) * 1.1);
});

it('an attack spends its province stores: +3% strength per wagon', () => {
  const { c, p, q } = /* border pair as pendingCampaign builds it, before the attack */;
  c.provinces[p]!.stores = 6;
  applyCampaignCommand(c, 0, { kind: 'attack', from: p, to: q, army: { heavy: 8, ranged: 4 } });
  expect(c.pending!.stores).toBe(6);
  expect(c.provinces[p]!.stores).toBe(0);
  expect(attackStrength(c, c.pending!)).toBeCloseTo(armyStrength(c, 0, c.pending!.army) * 1.18);
});

it('a province that falls loses its stores', () => { /* defender province with stores 4, attacker wins: stores 0 */ });
```

- [ ] **Step 2: Run and watch them fail**

Run: `node scripts/vitest.mjs run tests/campaign-battle.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement as in Interfaces**

- [ ] **Step 4: Run them and the campaign suites**

Run: `node scripts/vitest.mjs run tests/campaign-battle.test.ts tests/campaign-ai.test.ts tests/campaign-flow.test.ts`
Expected: PASS.

---

### Task 5: Asking for help

**Files:**
- Create: `src/campaign/convoy.ts`
- Modify: `src/campaign/rules.ts`
- Test: `tests/campaign-convoy.test.ts`

**Interfaces:**
- **Consumes:** `allied`, `humanPower` (Task 2); `allyCampaign` (test helper).
- **Produces, in `convoy.ts`:**
  - `isEnemyBorder(c: Campaign, province: number): boolean`: true when a neighbour, over land or sea, belongs to a power that is neither the owner nor allied with it.
  - `troopOffer(c: Campaign, ally: number, to: number): { source: number; soldiers: Army } | null`.
    - The source is the ally's province with the largest garrison by count (lowest id on ties).
    - The soldiers are its units of the kinds in `RECRUITABLE` with `minAge <= ` the player's age, trimmed to `CONVOY_TROOPS` in `RECRUITABLE` order.
    - It returns null when no soldiers can come, or when `armySize(garrison) - armySize(soldiers) < capOf(source) * ALLY_KEEP`.
  - `onDuty(c: Campaign, province: number): Army`: the convoy's escort, if the convoy is bound for that province, clamped to its garrison; otherwise `{}`.
  - `cancelConvoy(c: Campaign): void`.
    - It returns the soldiers (not the general) to `source` when the ally still owns it, trimmed to room.
    - It logs `convoy` with `` `${ally}'s convoy to ${province} turned back.` ``.
    - It sets `c.convoy = null`.
- **Produces, in `rules.ts`:**
  - `CampaignCommand` gains `{ kind: 'askHelp'; province: number; ally: number; help: Help; escort: Army }`.
  - **Validation, in order:**
    - `'Not your province'`
    - `'Not your ally'`
    - `'A convoy is already on the road'`
    - `'Only a province with an enemy next door can ask for help'`
    - `` `${name} can help again in ${n} ${turn|turns}` ``: while `round < helpFrom`.
    - The escort check: whole counts, none negative, an empty escort allowed. It reuses the texts `'Not that many units there'` and `'Those units have already moved this turn'`, counting fresh units and units on duty as not ready.
    - `` `${name} cannot spare troops` ``: troops with `troopOffer` null.
  - **Applied:**
    - Takes the soldiers out of the source garrison (`clampFresh`).
    - Sets `c.convoy`:
      - `wagons` is `CONVOY_WAGONS` for supplies, otherwise 0;
      - `troops` is `{ ...soldiers, general: 1 }` for troops, otherwise `{}`;
      - `arrives` is `round + 1`;
      - `escort` is a copy of the escort.
    - Sets `ally.helpFrom = round + HELP_TURNS`.
    - Logs `convoy` with `` `${ally} sent ${'6 supply wagons' | `a general and ${n} soldiers`} towards ${province}.` ``.
  - **`move` and `attack`:** their leaving check counts `onDuty` units as not ready (the same refusal text).
  - **`breakAlliance`:** calls `cancelConvoy` when the convoy is that ally's.

- [ ] **Step 1: Write the failing tests in `tests/campaign-convoy.test.ts`**

```ts
it('asking for supplies sets a convoy on the road for next turn, without using the attack', () => {
  const { c, p, ally } = allyCampaign();
  expect(applyCampaignCommand(c, 0, { kind: 'askHelp', province: p, ally, help: 'supplies', escort: { light: 4 } })).toEqual({ ok: true });
  expect(c.convoy).toEqual({ ally, source: -1, province: p, help: 'supplies', wagons: 6, troops: {}, escort: { light: 4 }, arrives: c.round + 1 });
  expect(c.powers[0]!.attacked).toBe(false);
  expect(c.powers[ally]!.helpFrom).toBe(c.round + 3);
});

it('troops come from the ally\'s largest garrison, only kinds your age fields, with a general', () => {
  // ally's largest garrison { light: 20, cavalry: 10 } while the player is Ancient (cavalry needs Classical)
  // expect convoy.troops toEqual { light: 6, general: 1 } and the source garrison to lose 6 light
});

it('an ally that would be left under a quarter of its cap cannot spare troops', () => { /* reason `${name} cannot spare troops` */ });

it('help is refused away from the border, for a non-ally, with a convoy on the road, and within the cooldown', () => { /* each text from Interfaces */ });

it('the escort cannot move or attack while the convoy is on the road', () => {
  // escort { light: 4 } of 10: moving 7 light is refused 'Those units have already moved this turn'; moving 6 is allowed
});

it('breaking the alliance cancels the convoy: the soldiers go back and the escort is free', () => {
  // troops request, then breakAlliance: c.convoy null, source garrison restored, all 10 light may move, log ends with "... turned back."
});
```

- [ ] **Step 2: Run and watch them fail**

Run: `node scripts/vitest.mjs run tests/campaign-convoy.test.ts`
Expected: FAIL. `askHelp` is not a command.

- [ ] **Step 3: Implement as in Interfaces**

- [ ] **Step 4: Run them, plus the rules and alliance suites**

Run: `node scripts/vitest.mjs run tests/campaign-convoy.test.ts tests/campaign-alliance.test.ts tests/campaign-rules.test.ts`
Expected: PASS.

---

### Task 6: Arrival, ambush and the auto-resolved rescue

**Files:**
- Modify: `src/campaign/convoy.ts`, `src/campaign/battle.ts`, `src/campaign/rules.ts` (`endTurn`)
- Test: `tests/campaign-convoy.test.ts`

**Interfaces:**
- **Consumes:** Task 5's convoy; Task 4's `armyStrength`.
- **Produces, in `convoy.ts`:** `convoyArrives(c: Campaign): void`. `rules.endTurn` calls it after `startTurn` when the new turn is the player's. It does nothing unless `c.convoy` exists and `c.round >= c.convoy.arrives`.
  1. It cancels the convoy (`cancelConvoy`) if the province isn't the player's, the ally isn't alive, or the ally isn't allied.
  2. The ambusher is the enemy neighbour province (not the player's, not an ally's) with a non-empty garrison and the highest `armyStrength` under its owner, lowest id on ties.
     - **With no ambusher:** `deliver(c, province, troops, wagons)` runs, and the log gets `convoy` with `` `${ally}'s supplies reached ${province}.` `` or `` `${ally}'s general and soldiers reached ${province}.` ``.
  3. **Otherwise:**
     - The ambush army is `ceil(n × AMBUSH_SHARE)` of each kind, taken out of the ambusher's garrison (`clampFresh`).
     - The escort is `onDuty`, taken out of the province's garrison (`clampFresh`).
     - It sets `c.pending = { from: ambusher, to: province, attacker: ambusher's owner, defender: player, army, kind: 'rescue', rescue: { ally, help, wagons, troops, escort } }`.
     - It logs `convoy` with `` `${enemy} ambushed ${ally}'s convoy near ${province}.` ``.
     - It sets `c.convoy = null`.
- **Produces, in `battle.ts`:**
  - `rescueSide(b: PendingBattle): Army`: the escort plus the troops.
  - `odds` for a rescue: `d = armyStrength(c, b.defender, rescueSide(b))`, with no forts and no capital bonus.
  - `deliver(c: Campaign, province: number, troops: Army, wagons: number): void`.
    - The troops join the garrison, trimmed to room (not fresh).
    - `stores = min(MAX_STORES, stores + wagons)`.
  - **`autoResolve` for a rescue.** It makes the same three draws in the same order.
    - **The ambusher wins:**
      - the ambusher loses `min(0.9, WINNER_LOSS·d/a)`;
      - the escort loses `min(1, 1.3·d/a)`;
      - `arrived = { wagons: 0, troops: {} }`.
    - **You win:**
      - the ambusher loses `min(1, 1.3·a/d)`;
      - the escort loses `min(0.9, WINNER_LOSS·a/d·thatShare)`;
      - `arrived` is the whole cargo.
    - `fortsLeft` is the province's forts.
  - **`applyBattleResult` for a rescue** clamps:
    - the ambush survivors to `b.army`;
    - the escort survivors to `rescue.escort`;
    - `arrived.troops` to `rescue.troops`;
    - `arrived.wagons` to `[0, rescue.wagons]`.

    Then `settleRescue`:
    - the ambush survivors go back to `b.from` if its owner is still the attacker, trimmed to room;
    - the escort survivors go back to `b.to`, trimmed to room;
    - `deliver(c, b.to, arrived.troops, winner === 'defender' ? arrived.wagons : 0)`;
    - it logs `convoy` with `` `${ally}'s convoy reached ${province}: ${n} of ${N} wagons.` ``, `` `${ally}'s general and soldiers reached ${province}.` `` or `` `${enemy} destroyed ${ally}'s convoy near ${province}.` ``.

- [ ] **Step 1: Write the failing tests**

```ts
it('with no enemy troops next door the convoy arrives safely: wagons become stores', () => {
  // supplies request; empty every enemy neighbour's garrison; c.round = convoy.arrives; convoyArrives(c)
  // expect pending null, stores 6, log "…'s supplies reached …."
});

it('the strongest enemy neighbour ambushes with 40% of its garrison, rounded up by kind', () => {
  // enemy neighbour garrison { light: 9, ranged: 5 }: pending.army { light: 4, ranged: 2 }, that garrison now { light: 5, ranged: 3 }
  // pending.kind 'rescue', pending.rescue.escort equals the escort, the province garrison lost the escort
});

it('an escort cut down before arrival takes only what is left', () => {
  // escort { light: 4 }; then set the province garrison to { light: 2 }: pending.rescue.escort toEqual { light: 2 }
});

it('a convoy to a fallen province, or from a former ally, turns back', () => { /* owner changed → cancelled, log "turned back." */ });

it('auto-resolve uses the odds shown; a win delivers the whole convoy, a loss delivers nothing', () => {
  // run autoResolve on cloned campaigns until both outcomes are seen (or force via the rng state)
  // win: stores += 6 (troops: general joins the garrison); loss: stores unchanged, no general
});

it('rescue odds: the ambush against escort and troops, with no forts', () => {
  // province forts 3: odds equal a^2.5/(a^2.5+d^2.5) with d = armyStrength(c, 0, escort+troops)
});

it('survivors coming home never overfill the province', () => {
  // province already at cap minus 1; settle a won troops rescue: garrison size === cap
});

it('the convoy arrives at the start of the player\'s next turn, after the final-war check', () => {
  // supplies request; end the turn and advance(c) until it is the player's turn or a battle waits: the convoy is gone (pending rescue or delivered)
});
```

- [ ] **Step 2: Run and watch them fail**

Run: `node scripts/vitest.mjs run tests/campaign-convoy.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement as in Interfaces**

- [ ] **Step 4: Run the whole campaign set**

Run: `node scripts/vitest.mjs run tests/campaign-`
Expected: PASS.

---

### Task 7: The flow: report before the ambush, the rescue report, order notices

**Files:**
- Modify: `src/campaign/flow.ts`
- Test: `tests/campaign-flow.test.ts`

**Interfaces:**
- **Consumes:** Task 6's rescue pending and result.
- **Produces:**
  - **`proceed`:**
    - With a rescue waiting after AI turns (`wasAi`, `c.log.length > 0`), it returns `{ kind: 'report', events }` first.
    - The report's events put any `finalWar` event first (stable order otherwise). This also applies when no battle waits.
    - Closing the report goes to `currentStage(c)`, which gives the rescue prompt.
  - `BattleReport.rescue?: { help: Help; wagons: number; arrived: number; stores: number }`.
  - **`settleBattle` on a rescue:**
    - `attacker` is the ambusher; `defender` is the player's power name.
    - `youAttacked` is false; `youWon` is `winner === 'defender'`.
    - `sides`: `[ambush: b.army → attackerSurvivors, you: rescueSide → defenderSurvivors + arrived.troops]`.
    - `headline`:
      - a won supply rescue: `` `${arrived} of ${wagons} wagons reached ${place}.` ``;
      - a won troop rescue: `` `The general reached ${place}.` ``;
      - a loss: `` `The convoy to ${place} was lost.` ``.
  - **`playerOrder`:** for `propose`, `breakAlliance` and `askHelp`, it returns `{ stage: { kind: 'turn', notice } }`, where `notice` is the log lines the order added, joined with spaces.

- [ ] **Step 1: Write the failing tests**

```ts
it('an ambush waits behind the turn report, then prompts', () => {
  // allyCampaign + supplies request + an enemy neighbour with troops; endPlayerTurn(c)
  // expect stage.kind 'report' with an event "… ambushed …"; then currentStage(c).kind === 'prompt' and its battle.kind === 'rescue'
});

it('the final war opens the turn report', () => { /* events[0].kind === 'finalWar' */ });

it('an auto-resolved rescue reports wagons and the province stores', () => {
  // autoBattle on a supplies ambush: report.rescue toEqual { help: 'supplies', wagons: 6, arrived: 6 | 0, stores }, headline one of the two texts
});

it('a proposal comes back as a notice with the answer', () => {
  // playerOrder(c, { kind: 'propose', power }) → { stage: { kind: 'turn', notice: '<name> refused an alliance. …' } }
});
```

- [ ] **Step 2: Run and watch them fail**

Run: `node scripts/vitest.mjs run tests/campaign-flow.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement as in Interfaces**

- [ ] **Step 4: Run them**

Run: `node scripts/vitest.mjs run tests/campaign-flow.test.ts`
Expected: PASS.

---

### Task 8: What the screens show (view)

**Files:**
- Modify: `src/campaign/view.ts`
- Test: `tests/campaign-view.test.ts`

**Interfaces:**
- **Consumes:** `allied`, `onDuty`, `isEnemyBorder`, `validateCampaignCommand`.
- **Produces:**
  - **`ProvinceView` gains:**
    - `relation: 'yours' | 'ally' | 'war'`.
    - `stores: number`.
    - `diplomacy: { action: 'propose' | 'break'; power: number; why: string | null } | null`. It is set on another living AI power's province; `why` is the validation refusal.
    - `help: { allies: { id: number; name: string; why: string | null }[]; why: string | null; convoy: string | null } | null`. It is set on your provinces.
      - Each ally's `why` comes from validating `askHelp` with that ally, `supplies` and an empty escort.
      - `help.why` is `'You have no allies'` when there are none; otherwise it is the validation refusal common to all, or null.
      - `convoy`: `` `${ally}'s convoy arrives next turn.` `` when a convoy is bound here.
  - **`UnitRow`:** `ready` also excludes units on duty. It gains `duty: number`.
  - **`TopBar`** gains `allies: { id: number; name: string }[]`.
  - **`neighbourMarks`** gives no mark to an ally's province.
  - `mapBadges(c: Campaign, power: number): { province: number; kind: 'ally' | 'convoy' }[]`: every province of an ally, plus the convoy's province.

- [ ] **Step 1: Write the failing tests**

```ts
it('another power\'s province offers an alliance, or to break one, with the reason it cannot', () => { /* propose → why null; after proposing → why 'You have already proposed an alliance this turn'; ally → action 'break' */ });
it('your border province offers help from each ally; an inland one says why not', () => { /* help.allies[0].why null at p; inland: 'Only a province with an enemy next door can ask for help' */ });
it('the escort shows as on duty and not ready', () => { /* duty 4, ready 6 of 10 */ });
it('the top bar lists your allies and the map marks their provinces and the convoy', () => { /* topBar(c,0).allies; mapBadges includes each ally province 'ally' and p 'convoy' */ });
it('an ally\'s province is not an attack target', () => { /* neighbourMarks has no entry for it */ });
```

- [ ] **Step 2: Run and watch them fail**

Run: `node scripts/vitest.mjs run tests/campaign-view.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement as in Interfaces**

- [ ] **Step 4: Run them**

Run: `node scripts/vitest.mjs run tests/campaign-view.test.ts`
Expected: PASS.

---

### Task 9: The screens

**Files:**
- Modify: `src/ui/CampaignPanels.tsx`, `src/ui/CampaignScreen.tsx`, `src/render/campaignMap.ts`, `src/ui/CampaignMap.tsx`, `src/ui/styles.css`
- Test: `tests/campaign-ui.test.ts`

**Interfaces:**
- **Consumes:** Task 8's views; Task 7's flow.
- **Produces:**
  - **`ProvincePanel`** gets new props `onPropose: () => void`, `onBreak: () => void` and `onAskHelp: (ally: number, help: Help) => void`. It shows:
    - **Relation.** The owner line ends with ", your ally" on an ally's province.
    - **Diplomacy.** A **Propose an alliance** or **Break the alliance** button, disabled with `why` shown. Break has the note "No power will ally with you for 10 turns."
    - **Stores:** "Stores: N supply wagons" when > 0.
    - **Garrison rows:** "(N on convoy duty)".
    - **On your province, an "Ask an ally for help" section:**
      - a radio per ally, each disabled with its `why`;
      - a radio for **Supplies** (6 supply wagons) or **Troops** (a general and up to 6 soldiers);
      - the line "Escort: the units chosen above (N)."
      - a **Send for help** button;
      - `help.why` or `help.convoy` when set.
  - **`CampaignTopBar`** shows "Allies:" followed by each ally's name with its colour dot, when there are any.
  - **`BattlePrompt`** on a rescue shows:
    - the title `` `Ambush near ${to.name}` ``;
    - the sub-line, either "Bring 4 of 6 wagons to X within 20:00." (with need = ⌈0.6 × wagons⌉) or "Bring the general to X within 20:00.";
    - the sides "Ambushing, X Age" (ambush army) and "Escorting, X Age" (`rescueSide`);
    - the odds line;
    - **only Auto-resolve** (autofocused). Plan B adds Fight.
  - **`BattleResultCard`** on a rescue:
    - labels the second column "Sent" on both sides;
    - adds the line "Stores in X: N supply wagons." for supply rescues.
  - **`TurnReport`:** `onClose` in `CampaignScreen` calls `setStage(currentStage(c))`.
  - **`CampaignScreen`:**
    - wires the three new orders; `askHelp` sends the current `pick` as the escort, then clears `pick`;
    - calls `reach` after `askHelp` and `breakAlliance` too, so the save happens.
  - **`drawCampaignMap`** takes `badges` from `mapBadges`:
    - an ally's province gets a distinct dashed outline in its own colour;
    - the convoy's province gets a small wagon mark at its centre.

    How they look is the builder's choice, checked by eye.

- [ ] **Step 1: Write the failing tests in `tests/campaign-ui.test.ts`**

```ts
it('the province panel offers an alliance, and help with ally, kind and escort', () => {
  // render ProvincePanel for an AI province: contains 'Propose an alliance'
  // for p in allyCampaign: contains 'Ask an ally for help', the ally's name, 'Supplies', 'Troops', 'Escort: the units chosen above (0).', 'Send for help'
});
it('the top bar names your allies', () => { /* 'Allies:' and the ally's name */ });
it('the rescue prompt states the goal and offers only auto-resolve', () => {
  // contains 'Ambush near ', 'Bring 4 of 6 wagons to ', 'Escorting', 'Auto-resolve'; does not contain '>Fight<'
});
it('the rescue result shows the stores', () => { /* 'Stores in ' */ });
```

- [ ] **Step 2: Run and watch them fail**

Run: `node scripts/vitest.mjs run tests/campaign-ui.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement as in Interfaces**

- [ ] **Step 4: Run all the gates**

Run each gate from Global Constraints.
Expected: all pass, with no lint warnings.

- [ ] **Step 5: Check by eye in the running game**

Use the user's dev server (`http://localhost:5317/?campaign=3`) and the DevTools driver. Steps:
1. Select an AI province and propose an alliance. Read the notice.
2. If refused, try others until one accepts, or set it up with a test seed that accepts.
3. Ask the ally for supplies with an escort.
4. End the turn. The report should come first, then the ambush prompt with its goal line.
5. Auto-resolve and read the result.

Take screenshots of the panel, the map with the ally outline and the wagon mark, the prompt and the result. Look at each one.
Expected: everything reads clearly, nothing overlaps, and nothing wraps word by word.
