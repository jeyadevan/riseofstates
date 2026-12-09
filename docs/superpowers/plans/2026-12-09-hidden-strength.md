# Hidden Enemy Strength Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enemy garrisons on the World Campaign map are hidden: neighbours show a troop band and forts, a 40-gold "Spy on it" look and the player's battles leave dated reports.

**Architecture:** The fog lives in one place, `provinceView` (`src/campaign/view.ts`): the panel reads only the view, the AI and the battle prompt read `Campaign` directly and are untouched. The player's reports are stored on the province (`Province.seen`), written by a new `look` command and by `settleBattle`, and cleared wherever a province changes owner.

**Tech Stack:** TypeScript strict, React 19 (static markup in tests), Vitest via `node scripts/vitest.mjs run`.

**Spec:** `docs/superpowers/specs/2026-12-09-world-campaign-hidden-strength-design.md`

## Global Constraints

- `LOOK_PRICE = 40`; `STRENGTH_BANDS` edges `[0, 5, 10, 20, 30, 45, 60]`: no troops, 1 to 5, 6 to 10, 11 to 20, 21 to 30, 31 to 45, 46 to 60.
- Enemy province = owned by a power that is not the player and not the player's ally. Own and allied provinces show everything, as today.
- Neighbour = an enemy province joined by land or by a sea lane to any province of the player's.
- A look: at once, no attack used, never caught, draws nothing from `c.rng`.
- The battle prompt is unchanged (real armies, real odds). The AI is untouched.
- Save format version 5; older saves load with `seen: null` everywhere.
- Every refusal in words the player reads. `src`/`tests` files are LF. Never run Prettier with defaults.
- Gates: `npx tsc --noEmit -p .`, `npx tsc --noEmit -p tsconfig.sim.json`, `npm run lint`, `node scripts/vitest.mjs run` (the recorded hash `e4bd53c1` holds), `npm run build`.
- No commits: the user commits. Ledger each task instead.

## Review Focus

1. **A leak through the view:** a border or far enemy province must give `garrison: []` and no count anywhere in the rendered panel. Pinned in Task 3 and Task 4.
2. **A report on a province that became an ally's** (alliance, not conquest): the view shows the ally's full garrison and no report. Pinned in Task 3.
3. **A power eliminated with its capital:** every province handed to the captor loses its report. Pinned in Task 1.
4. **Looking twice:** a second look the same turn, or a look the turn a battle report was made, is refused; next turn it is allowed. Pinned in Task 2.
5. **Sea neighbours:** a province joined only by a sea lane is a neighbour (band shown, look allowed). Pinned in Task 3.

---

### Task 1: Reports in the data, the save and owner changes

**Files:**
- Modify: `src/campaign/types.ts` (Province), `src/campaign/config.ts`, `src/campaign/generate.ts:409`, `src/campaign/save.ts`, `src/campaign/battle.ts:267,307,391`
- Test: `tests/campaign-fog.test.ts` (new); update `tests/campaign-spy.test.ts:191-206`, `tests/campaign-save.test.ts:76-77,95-98`

**Interfaces:**
- Produces: `export interface Report { round: number; garrison: Army; forts: number }` and `Province.seen: Report | null` (last key of a province) in `types.ts`; `LOOK_PRICE = 40` and `STRENGTH_BANDS: readonly number[] = [0, 5, 10, 20, 30, 45, 60]` in `config.ts`; save `VERSION = 5`.

- [ ] **Step 1: Write the failing tests** in `tests/campaign-fog.test.ts`, `describe('reports in the data')`:
  - `a new campaign has no reports, seen the last key`: every province has `seen === null` and `Object.keys(q).at(-1) === 'seen'`.
  - `a version 4 save loads with no reports`: `saveCampaign` gives `version 5`; delete every `seen`, set `version = 4`, load: every `seen === null`.
  - `a report is cleared when its province changes hands`: give an enemy province `seen = { round: 1, garrison: { light: 2 }, forts: 0 }`, settle a won conquest of it by the player (`pendingCampaign`-style or `applyBattleResult` with `winner: 'attacker'`): `seen === null`. Same for a won spy mission (`kind: 'spy'`).
  - `an eliminated power's provinces lose their reports`: give every province of a rival a report, win a conquest of its capital: all its former provinces have `seen === null`.
  Update the existing tests: `alertUntil the last key` → assert `seen` is the last key (rename the test); the v3 test expects `version` 5; `newer.version = 6`; the version 2 test also deletes `p.seen`.
- [ ] **Step 2: Run** `node scripts/vitest.mjs run tests/campaign-fog.test.ts tests/campaign-spy.test.ts tests/campaign-save.test.ts`. Expected: the new tests FAIL (`seen` undefined, version 4).
- [ ] **Step 3: Implement.** Add the type and constants; `seen: null` after `alertUntil` in `generate.ts`; `VERSION = 5`, `upgradeCampaign` runs for `version < 5` and sets `p.seen ??= null` (update its doc comment: version 5 adds the player's reports); set `seen = null` beside each `owner =` in `battle.ts` (`settle`, `settleSpy`, `eliminate`).
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: No commit.** Ledger the task.

### Task 2: The look command and battle reports

**Files:**
- Modify: `src/campaign/rules.ts` (command union, validate, apply), `src/campaign/flow.ts:90-133` (`settleBattle`)
- Test: `tests/campaign-fog.test.ts`

**Interfaces:**
- Consumes: `Report`, `Province.seen`, `LOOK_PRICE` (Task 1).
- Produces: `CampaignCommand` `{ kind: 'look'; to: number }`.

- [ ] **Step 1: Write the failing tests**, `describe('spying on a province')`:
  - `a look costs 40, uses no attack and reports the garrison now`: player treasury 100, look at a neighbouring rival province with `garrison { light: 3, ranged: 2 }`, `forts 1` → `{ ok: true }`, treasury 60, `attacked` false, `seen` equals `{ round: c.round, garrison: { light: 3, ranged: 2 }, forts: 1 }`, and the report is a copy (changing `garrison` after leaves `seen` alone). `c.rng` is unchanged.
  - `a look is refused, with the reason`: each in turn, via `validateCampaignCommand`:
    - your own province → `"You can only spy on another power's province"`;
    - an ally's → `You are allied with ${name}`;
    - not a neighbour → `'Not a neighbouring province'`;
    - on alert (`alertUntil = c.round + 2`) → `${name} is on alert for 2 more turns`;
    - looked at this turn → `You have already spied on ${name} this turn`;
    - treasury 39 → `'You need 40 in the treasury'`;
    - an AI power issuing it → `'Only you send spies'`.
  - `a capital may be spied on`: a neighbouring rival capital → `{ ok: true }`.
  - `next turn the same province may be spied on again`: look, then `c.round++` → valid.
  - `a battle the enemy province survives leaves a report of what is left`: `pendingCampaign('attack')`, `settleBattle` with `winner: 'defender'`, `defenderSurvivors { light: 2 }`, `fortsLeft 1` → `seen` equals `{ round: c.round, garrison: { light: 2 }, forts: 1 }`, and a look at it this turn is refused as already spied on. A caught spy mission does the same. A won conquest leaves `seen === null` (it is yours).
- [ ] **Step 2: Run** `node scripts/vitest.mjs run tests/campaign-fog.test.ts`. Expected: the new tests FAIL (unknown command kind).
- [ ] **Step 3: Implement.** Validate in this order: AI, other's province, ally, neighbour (reuse `spyFrom(...) < 0`), alert, `to.seen?.round === c.round`, treasury. Apply: `me.treasury -= LOOK_PRICE`, write the report with a copied garrison; no log line. In `settleBattle` (the non-rescue path, after `applyBattleResult`): if `to.owner !== human && !allied(c, human, to.owner)`, `to.seen = { round: c.round, garrison: { ...to.garrison }, forts: to.forts }`. Rescues make no report (the province fought over is the player's).
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: No commit.** Ledger the task.

### Task 3: The fog in the view

**Files:**
- Modify: `src/campaign/view.ts` (`ProvinceView`, `provinceView`, `mapBadges`)
- Test: `tests/campaign-fog.test.ts`; update `tests/campaign-view.test.ts` where it reads an enemy garrison or `forts`

**Interfaces:**
- Consumes: Tasks 1 and 2.
- Produces:
  - `export function strengthBand(n: number): string`, returning `'No troops'`, `'1 to 5 troops'`, `'6 to 10 troops'`, `'11 to 20 troops'`, `'21 to 30 troops'`, `'31 to 45 troops'` or `'46 to 60 troops'` (anything over 45 is the last band).
  - `ProvinceView` gains:
    - `sight: 'full' | 'border' | 'far'`;
    - `band: string | null` (border only);
    - `forts: number | null` (null when far);
    - `report: { round: number; ago: number; units: UnitRow[]; forts: number } | null` (enemy provinces only);
    - `look: { price: number; ok: boolean; reason: string } | null` (enemy provinces only).
  - `garrison` is `[]` unless `sight === 'full'`.
  - `mapBadges` kinds gain `'seen'`: every enemy province with a report.

- [ ] **Step 1: Write the failing tests**, `describe('what the player sees')`:
  - `strengthBand`: 0 → `'No troops'`, 1 and 5 → `'1 to 5 troops'`, 6 → `'6 to 10 troops'`, 20 → `'11 to 20 troops'`, 21 → `'21 to 30 troops'`, 45 → `'31 to 45 troops'`, 46 and 60 → `'46 to 60 troops'`.
  - `a neighbouring enemy province shows a band and its forts, not its units`: `sight 'border'`, `garrison []`, `band` is `strengthBand(armySize(garrison))`, `forts` exact, `look.ok` true.
  - `a far enemy province shows nothing`: `sight 'far'`, `garrison []`, `band null`, `forts null`, and `look` refused with `'Not a neighbouring province'`.
  - `every province joined to yours by land or sea is a border`: for every enemy province, `sight === 'border'` exactly when some province of the player has it in `land` or `sea`. Assert at least one such province is joined only by `sea` in the chosen seed, or make one (move a `land` link into `sea` on both sides).
  - `your own and your ally's provinces show everything, and no report`: give an ally's province a `seen`; `sight 'full'`, full `garrison`, `report null`, `look null`.
  - `a report shows its units, forts and age`: report from round 2, `c.round = 5` → `report` `{ round: 2, ago: 3, forts, units }` with rows like the garrison's (`count` from the report). It is shown on a far province too.
  - `the map marks enemy provinces with a report`: `mapBadges` contains `{ province, kind: 'seen' }` for each, and none for an ally's province with a stale `seen`.
  Update `tests/campaign-view.test.ts` so that tests about another power's province expect the fog.
- [ ] **Step 2: Run** `node scripts/vitest.mjs run tests/campaign-fog.test.ts tests/campaign-view.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** in `view.ts`. The refusal for `look` is the rules' own (`validateCampaignCommand(c, power, { kind: 'look', to: id })`).
- [ ] **Step 4: Run** the same command, then `npx tsc --noEmit -p .` (the panel may need a guard for `forts` null; that change is Task 4's, so a temporary `?? 0` is not allowed: do Task 4 Step 3's forts line now if the typecheck fails). Expected: PASS, no type errors.
- [ ] **Step 5: No commit.** Ledger the task.

### Task 4: The panel, the two spy buttons and the map badge

**Files:**
- Modify: `src/ui/CampaignPanels.tsx` (`ProvincePanel`), `src/ui/CampaignScreen.tsx:148`, `src/render/campaignMap.ts` (badges, near line 172–197)
- Test: `tests/campaign-ui.test.ts`

**Interfaces:**
- Consumes: `ProvinceView` (Task 3), the `look` command (Task 2).
- Produces: `ProvincePanel` prop `onLook: () => void`.

- [ ] **Step 1: Write the failing tests**, `describe('hidden strength on screen')`, rendering `ProvincePanel` with `onLook: none` (add `onLook: none` to every existing `ProvincePanel` render):
  - `a neighbouring enemy province shows the band, its forts and both spy buttons`: the markup contains `${band} (kinds unknown)` (or `No troops` for the empty band), the forts line, `Spy on it (40)`, `Send a spy to overthrow (120)`, and no unit name of the garrison's kinds.
  - `a far enemy province shows troops and forts unknown`: contains `Troops unknown: too far to see` and `Forts unknown`; `Spy on it (40)` is disabled with `Not a neighbouring province`.
  - `a report reads as seen on its turn`: `As seen on turn 2 (3 turns ago)`, `(1 turn ago)` for one, `(this turn)` for none; its unit rows with counts; its forts as `No forts then` or `2 forts then`.
  - `Spy on it is issued from the panel`: through `CampaignScreen` as the existing spy test does, clicking it issues `{ kind: 'look', to }` and the panel then shows the report (follow the pattern of `tests/campaign-spy.test.ts:85-93`).
  Update `an enemy province offers Send a spy` (`tests/campaign-ui.test.ts:194`) for the new label.
- [ ] **Step 2: Run** `node scripts/vitest.mjs run tests/campaign-ui.test.ts tests/campaign-spy.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** In `ProvincePanel`, by `view.sight`:
  - `full`: as today;
  - `border`: the band line in place of the unit list;
  - `far`: `Troops unknown: too far to see` and `Forts unknown` in place of the forts line.
  - Then the report block, if there is one.
  - Then the look button with its reason and the hint `Shows its garrison now. Does not use your attack.`, then the renamed mission button.
  Wire `onLook={() => order({ kind: 'look', to: view.id })}` in `CampaignScreen`. Draw the `seen` badge in `campaignMap.ts`, matched to the ally and convoy badges (a small eye or glass mark, in the power-neutral badge colour).
- [ ] **Step 4: Run** the same command, then all gates (Global Constraints). Expected: all PASS, hash held, build ok.
- [ ] **Step 5: Look at it.** In the running dev server (port 5317), start a World Campaign and check:
  - a border province's band;
  - a far province's "unknown";
  - Spy on it, giving a dated report and a map badge;
  - the attack prompt still showing the real army.
  Ledger what was seen.
- [ ] **Step 6: No commit.** Ledger the task.
