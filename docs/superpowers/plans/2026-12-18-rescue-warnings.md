# Rescue Warnings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On easy and normal, a rival's attack on the player (or on an ally province next to the player) is announced a turn ahead, and the player may answer it with a rescue battle they fight themselves.

**Architecture:** A rival records a *muster* (a committed attack) instead of attacking, and carries it out on its next turn. The player's new `relief` command opens a pending battle of kind `rescue` whose cargo is the player's own soldiers (`help: 'relief'`). The sim's rescue battle gains a third cargo, `'relief'`, won when half the column's soldiers reach the city.

**Tech Stack:** TypeScript (strict), React, Vitest (`node scripts/vitest.mjs run`).

**Spec:** `docs/superpowers/specs/2026-12-18-rescue-warnings-design.md`

## Global Constraints

- Hard is untouched: `campaignSetupFrom` sets `warnings: true` for easy and normal only; `tests/campaign-balance.test.ts` "hard plays out exactly as before" must stay green unchanged.
- Musters happen only for an AI attacker whose target is the player's province, or an ally's province bordering a province of the player's. Attacks between rivals stay immediate (all-AI runs unchanged).
- A relief rescue offers **Fight** only, never Auto-resolve, in the UI.
- One relief a turn (`rescuedRound`). A relief does not use the turn's attack (`me.attacked`), and does not reset `skips`.
- Save `VERSION` 16; older saves load with `musters: []`, `rescuedRound: -1`.
- Edit `src`/`tests` with LF endings; never run Prettier.
- Win share: `RELIEF_SHARE = 0.5` (need = ceil(0.5 × column soldiers), at least 1). Vanguard: `AMBUSH_SHARE` (0.4) of the mustered army per kind, rounded up, at least one unit. Ally reward: `RELIEF_REWARD = 15` Treasury per soldier that arrives (my call, tunable).
- Easy and normal balance tests stay green (`tests/campaign-balance.test.ts`); if musters push them out, tune musters (e.g. only some attacks warned), not the targets, and record the ruling.

## Review Focus

1. A muster whose target changes hands before it is due (another rival takes it) must be called off, not turned on the new owner. Test in Task 1.
2. A relief from a province that is lost while the battle is waiting: the column's survivors are lost, not added to an enemy's garrison. Test in Task 2.
3. A relief rescue reloaded mid-battle (save with `battle`) must load: `loadCampaignFile` accepts a pending rescue with `help: 'relief'`. Test in Task 2.
4. The rival's mustered army moved away or killed before its turn: the attack goes ahead with what is left, or is called off if nothing is. Test in Task 1.
5. A player who makes peace with the rival, or plays a truce card, after the warning: the muster is called off with the reason. Test in Task 1.

---

### Task 1: Musters

**Files:**
- Create: `src/campaign/muster.ts`
- Modify: `src/campaign/types.ts` (`CampaignSetup.warnings?: true`; `Muster`; `Campaign.musters`, `Campaign.rescuedRound`; event kind `'muster'`), `src/campaign/generate.ts` (initial `musters: []`, `rescuedRound: -1`), `src/campaign/save.ts` (VERSION 16, upgrade), `src/campaign/rules.ts` (command `muster`), `src/campaign/ai.ts` (step 5), `src/ui/CampaignStart.tsx` (`setup.warnings = true`), `tests/campaign-save.test.ts` and any test pinning version 15
- Test: `tests/campaign-warnings.test.ts`

**Interfaces:**
- Produces: `interface Muster { attacker: number; from: number; to: number; defender: number; army: Army; round: number }` (`defender`: the owner of `to` when mustered).
- Produces in `muster.ts`: `warns(c: Campaign, attacker: number, to: number): boolean`; `musterOn(c: Campaign, to: number): Muster | undefined` (the first, by attacker id); `dueMuster(c: Campaign, attacker: number): Muster | undefined`; `callOffReason(c: Campaign, m: Muster): string | null` (null: it can go ahead); `dropMuster(c: Campaign, m: Muster): void`.
- Produces command `{ kind: 'muster'; from: number; to: number; army: Army }`: valid exactly when `attack` would be and `warns(c, power, to)`; applying it pushes the muster, sets `me.attacked = true`, counts the raid (`countRaid`) and logs kind `'muster'`, text `${att} is massing troops at ${from} to attack ${to} next turn.` (power: attacker, province: `to`).

- [ ] **Step 1: Write the failing tests** in `tests/campaign-warnings.test.ts`, on a `campaignSetupFrom('traders', 5, 'normal', 0, seed)` campaign past `firstRaid`, with a rival province made to border a player province and given a garrison that the AI's odds rule will send:
  - `'a rival musters against the player instead of attacking, and attacks on its next turn'`: after the rival's `aiTurn`, `c.pending` is null, `c.musters` has `{ attacker, from, to, defender: 0 }`, the log has a `'muster'` event with the text above; after the round comes back to the rival, its `aiTurn` leaves `c.pending` `{ kind: 'defence', from, to, attacker }` and `c.musters` empty.
  - `'hard, and attacks between rivals, are never warned'`: `warns` false for a hard setup, for a rival target, and when `setup.warnings` is absent; a hard campaign's rival attacks at once.
  - `'an ally province next to the player is warned; one far from the player is not'`.
  - `'a muster is called off when its target changes hands, the peace or a truce comes, its province is lost, or its army is gone'`: each case sets `callOffReason` non-null, the rival's next `aiTurn` logs `${att} called off its attack on ${to}: <reason>.` and launches no attack on it.
  - `'a muster goes ahead with what is left of its army'`: half the garrison removed from `from` → the attack's army is cut to what is movable there.
  - `'saves keep musters; a version 15 save loads with none'`.
- [ ] **Step 2: Run** `node scripts/vitest.mjs run tests/campaign-warnings.test.ts`. Expected: FAIL (no `muster.ts`).
- [ ] **Step 3: Implement** the types, `muster.ts`, the `muster` command (validate and apply in `rules.ts`), the setup switch, save version 16 (upgrade block for `version < 16`), and in `aiTurn` step 5: first a due muster (go ahead with `attack` cut to `movable(from)`, or drop it with the logged reason); otherwise the picked attack becomes `muster` when `warns`. Call-off reasons, in this order: `'its province was lost'` (`from` not the attacker's), `'${to} changed hands'` (owner ≠ `defender`), `'${defender} is no longer your ally'`, then the `attack` validation's own refusal (peace, truce, pact), then `'it has no army left'`.
- [ ] **Step 4: Run** the new tests and `tests/campaign-save.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `World Campaign: rivals muster a turn before attacking the player (easy and normal)`.

### Task 2: The relief command and its settlement

**Files:**
- Modify: `src/campaign/types.ts` (`RescueCargo.help: Help | 'relief'`, `RescueCargo.source?: number`), `src/campaign/config.ts` (`RELIEF_SHARE`, `RELIEF_REWARD`), `src/campaign/rules.ts` (command `relief`), `src/campaign/battle.ts` (`settleRelief`, auto-resolve of a relief), `src/campaign/flow.ts` (`playerOrder` treats `relief` like `attack`; `settleRescueReport` headline for relief)
- Test: `tests/campaign-warnings.test.ts`

**Interfaces:**
- Consumes: `Muster`, `musterOn`, `dropMuster` (Task 1).
- Produces command `{ kind: 'relief'; to: number; from: number; army: Army }`. Refusals, in order: `'Only you can send relief'` (AI power), `'No warning of attack here'` (no `musterOn(to)`), `'You have already sent relief this turn'`, `'A battle is waiting to be fought'`, `'Not your province or an ally\'s'`, `'Not your province'` (`from`), `'Not a neighbouring province'`, then `checkLeaving` on `from`.
- Produces: applying it sets `rescuedRound = round`, takes the column from `from`, takes the vanguard from the muster's `from` garrison (cut to what is there), and sets `c.pending = { from: m.from, to, attacker: m.attacker, defender: me, army: vanguard, kind: 'rescue', rescue: { ally: owner of to, help: 'relief', wagons: 0, troops: column, escort: {}, source: from } }`.
- Produces `reliefNeed(column: Army): number` in `src/campaign/battle.ts` = `Math.max(1, Math.ceil(RELIEF_SHARE * soldiers))`.

- [ ] **Step 1: Write the failing tests:**
  - `'relief opens a rescue against the vanguard, once a turn, and is not an attack'`: the pending battle as above, vanguard `{ light: ceil(0.4 × n) }` taken from the rival's `from`; `me.attacked` still false; a second relief refused with `'You have already sent relief this turn'`; relief where no muster refused with `'No warning of attack here'`.
  - `'a won relief: soldiers join the province, the muster is broken'`: `applyBattleResult` with `winner: 'defender'`, `arrived.troops` 3 of 4 → garrison +3, the 4th survivor back to `source`, `c.musters` empty, log `Your relief reached ${to}. ${att}'s attack is broken.`
  - `'a won relief for an ally: soldiers join the ally and it pays'`: ally garrison +arrived, treasury + `RELIEF_REWARD × arrived`.
  - `'a lost relief: survivors go home, the attack comes weaker'`: muster army less the vanguard's losses; column survivors back to `source`; log `${att} turned back your relief column near ${to}.`
  - `'the column\'s survivors are lost if their province fell meanwhile'` (Review Focus 2).
  - `'a waiting relief saves and loads with its battle'` (Review Focus 3).
  - `'auto-resolve settles a relief (simulations only)'`: `resolvePending` leaves no pending and a consistent map.
- [ ] **Step 2: Run** them. Expected: FAIL (unknown command `relief`).
- [ ] **Step 3: Implement** as in Interfaces; `applyBattleResult` routes `help === 'relief'` to `settleRelief` (caps: arrived ≤ column, survivors ≤ column − arrived, attacker survivors ≤ vanguard).
- [ ] **Step 4: Run** the file and the other campaign tests. Expected: PASS.
- [ ] **Step 5: Commit** `World Campaign: relief: answer a warning with a rescue`.

### Task 3: The relief battle

**Files:**
- Modify: `src/sim/battle.ts` (`RescueSetup.cargo` / `RescueState.cargo` add `'relief'`; `updateRescue` counts soldiers), `src/campaign/fought.ts` (`rescueSetup`: relief cargo, `need: reliefNeed(column)`; `battleResult` reports arrived soldiers), the HUD goal text in `src/game/snapshot.ts` if it names the cargo
- Test: `tests/battle-rescue.test.ts`

**Interfaces:**
- Consumes: `reliefNeed` (Task 2).
- Produces: a relief battle's goal line `Bring ${need} of ${n} soldiers into ${place} within 20:00`.

- [ ] **Step 1: Write the failing tests** in `tests/battle-rescue.test.ts`: `'a relief column wins when half its soldiers enter the city'` (walk `need` soldiers in → `victory.reason 'rescued'`, defender wins, `battleResult(...).arrived.troops` counts them); `'a relief column loses once too few are left'` (kill all but need − 1 → `'ambushed'`); `'the relief goal names the soldiers'` (HUD goal line above).
- [ ] **Step 2: Run** `node scripts/vitest.mjs run tests/battle-rescue.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** it with the sim typecheck `npx tsc --noEmit -p tsconfig.sim.json`. Expected: PASS, clean.
- [ ] **Step 5: Commit** `Rescue battle: a relief column of soldiers`.

### Task 4: On screen

**Files:**
- Modify: `src/campaign/view.ts` (`ProvinceView.threat: string | null`, `ProvinceView.relief: { from: { id; name; units: UnitRow[]; stores: number }[]; why: string | null } | null`, `mapBadges` kind `'threat'`), `src/ui/CampaignMap.tsx` (draw the threat badge), `src/ui/CampaignPanels.tsx` (generalise `AttackSection` into a section used by both Attack and Rescue; `BattlePrompt` hides Auto-resolve and the odds for a relief; `BattleResultCard` relief lines), `src/ui/CampaignScreen.tsx` (`onRelief`), and every test that renders `ProvincePanel` (new prop `onRelief`)
- Test: `tests/campaign-ui.test.ts`, `tests/campaign-view.test.ts`

**Interfaces:**
- Consumes: `musterOn`, command `relief`, `reliefNeed`.
- Produces: `ProvincePanel` prop `onRelief: (from: number) => void`; `clearsPick` clears after an accepted `relief`.

- [ ] **Step 1: Write the failing tests:** threat line `${att} attacks from ${from} next turn with ${band} troops.` (band from `strengthBand`); Rescue section title `Rescue`, button `Start the rescue`, note `Fight it yourself: bring ${need} of the soldiers you send into ${to} within 20:00. Win, and ${att}'s attack is broken.`; its refusal shown when one applies; `mapBadges` has `{ province: to, kind: 'threat' }`; the relief prompt has `>Fight<` and no `Auto-resolve`; `clearsPick({ kind: 'relief', ... }, true)` is true.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the full suite, both typechecks and lint. Expected: all PASS.
- [ ] **Step 5: Commit** `World Campaign: warnings and the Rescue section on screen`.

### Task 5: Balance and a real run

**Files:**
- Modify: `tests/campaign-balance.test.ts` (policy `'rescuer'`: `ai-like` that answers each warning with the strongest neighbouring relief, auto-resolved), possibly `src/campaign/config.ts`
- Test: `tests/campaign-balance.test.ts`

- [ ] **Step 1:** Run the balance file. Expected: hard pinned green; easy and normal targets green. If a target breaks, tune and ledger a ruling.
- [ ] **Step 2:** Add `'normal: answering warnings helps, not wildly'`: `rescuer` wins at least as many of 48 as `ai-like`, and not all 48.
- [ ] **Step 3:** Browser: a normal campaign, End Turn until a warning; the report line, the map mark, the Rescue section, Start the rescue, the prompt with Fight only, the battle with the column on the road. No console errors.
- [ ] **Step 4:** Full gates: both typechecks, lint, suite, build.
- [ ] **Step 5: Commit** `World Campaign: warnings balance check`.
