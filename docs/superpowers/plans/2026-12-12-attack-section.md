# Attack Section Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** An enemy province's panel offers the attack directly. You choose one of your neighbouring provinces and its units, then attack.

**Architecture:**
- `provinceView` gains `attack`: your neighbouring provinces with ready units, or `why` none can attack now.
- `ProvincePanel` renders an Attack section from it.
- `CampaignScreen` holds the chosen province (`attackFrom`) and issues the existing `attack` command.

**Spec:** `docs/superpowers/specs/2026-12-12-attack-section-design.md`

## Global Constraints

- No change to the campaign rules. Only `view.ts` and the UI change.
- `src` and `tests` use LF line endings. Never run Prettier with defaults.
- Gates: tsc for both projects, lint, the full vitest suite, and the build.

## Review Focus

1. **This turn's attack is already used, or a battle is waiting:** the section shows the reason, and no button works. Pinned in Task 1.
2. **An ally's province or a peace partner's:** no attack is offered. Pinned in Task 1.
3. **A neighbour whose units all moved or are new this turn:** it is not listed. Pinned in Task 1.
4. **The selection changes to another province:** the chosen units and the chosen "from" province reset. Checked in the browser in Task 2.
5. **Sea links:** a province reached only by sea counts as a neighbour, the same as `neighbourMarks` and `orderFor`. Pinned in Task 1.

---

### Task 1: The view data

**Files:**
- Modify: `src/campaign/view.ts` (`ProvinceView.attack`, built in `provinceView`)
- Test: `tests/campaign-view.test.ts`

**Interfaces:**
- Produces: `ProvinceView.attack: { from: { id: number; name: string; units: UnitRow[] }[]; why: string | null } | null`. It is null on your own province.
  - `from` lists your provinces linked to it by land or sea that have any ready unit. The units are the ready rows, built as in the own-garrison rows (`ready` = count − fresh − on duty).
  - `why` is null when an attack can be made. Otherwise it is:
    - `"None of your provinces borders it"`;
    - `"No units are ready next to it"`;
    - or the refusal from `validateCampaignCommand(c, power, { kind: 'attack', from: from[0].id, to: id, army: { [k]: 1 } })` for the first ready kind (for example "This turn's attack is used", or an ally or peace refusal).

- [ ] **Step 1:** Write the tests in `tests/campaign-view.test.ts`, describe 'the attack section':
  - `an enemy province next to yours offers its neighbours with ready units`: `from` is non-empty and `why` is null. The first entry's units have `ready > 0`.
  - `your own province has none`: `attack` is null.
  - `the reason when the turn's attack is used`: set `c.powers[0].attacked = true`. `why` equals the validator's refusal and is non-null.
  - `an ally's province is not attacked`: make its owner an ally (`c.allies = [owner]`). `why` is non-null.
  - `units that moved this turn are not ready`: set `fresh` equal to `garrison` on every neighbour. `why` is `'No units are ready next to it'`.
  - `a province with no border of yours`: `why` is `'None of your provinces borders it'`.
- [ ] **Step 2:** Run `node scripts/vitest.mjs run tests/campaign-view.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the view data.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit: "Campaign view: what an enemy province can be attacked from".

### Task 2: The panel and the screen

**Files:**
- Modify: `src/ui/CampaignPanels.tsx`
  - `ProvincePanel` gets the new props `attackFrom: number`, `setAttackFrom: (id: number) => void` and `onAttack: (from: number) => void`.
  - The Attack section:
    - a heading "Attack";
    - `why` as `recruit-why` text when set;
    - otherwise one `cmd` button per `from` province (`aria-pressed` on the chosen one);
    - steppers for the chosen province's units, using `pick` and `setPick`;
    - a `primary` button "Attack {view.name}", disabled when `armySize(pick) === 0`.
  - The own-province hint gets the spec's added clause.
- Modify: `src/ui/CampaignScreen.tsx`
  - an `attackFrom` state, reset (with `pick`) whenever `selected` changes;
  - `onAttack={(from) => { const army = pick; setPick({}); order({ kind: 'attack', from, to: view.id, army }); }}`;
  - the chosen province falls back to the first in `view.attack.from` when it is not among them.
- Modify: `tests/campaign-ui.test.ts` (the existing `ProvincePanel` renders get the new props) and add:
  - `an enemy province's panel offers the attack`: the render contains `Attack`, the "from" province name, and a disabled `Attack {name}` button with no units picked, then an enabled one with `pick` set.
  - `the attack section says why not`: with `attacked = true`, the reason text shows.

- [ ] **Step 1:** Write the UI tests. Run them. Expected: FAIL.
- [ ] **Step 2:** Implement the panel and the screen.
- [ ] **Step 3:** Run the UI tests, then every gate. Expected: all green.
- [ ] **Step 4:** In the browser (a temporary vite on a free port; the headless CDP script `scratchpad/cdp/attack.mjs`, adapted): start a campaign, click an enemy province bordering yours, choose units in its Attack section, and press Attack. Expected: the battle prompt "Attack on {name}". Then select another province. Expected: the picks are reset.
- [ ] **Step 5:** Commit: "Campaign: attack from an enemy province's panel".
