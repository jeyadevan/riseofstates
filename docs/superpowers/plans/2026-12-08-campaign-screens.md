# World Campaign: screens and saves. Implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the World Campaign playable from the start screen. That means a new or continued campaign, the campaign screen with its map, panels and turn report, the battle prompt, a fought or auto-resolved battle with its result screen, victory and defeat screens, and saves (a slot, autosave, file download, and a save taken during a battle).

**Architecture:**
- Everything that decides something stays DOM-free and tested like Plans 1 and 2:
  - `src/campaign/flow.ts` moves the campaign between the player's decisions and says which screen comes next (a `Stage`). It also turns a settled battle into a `BattleReport`.
  - `src/campaign/view.ts` turns the campaign into what the panels show.
  - `src/ui/campaignMapView.ts` holds the map's pan and zoom maths.
- React components only draw what those give them and send the player's choices back.
- A fought battle is the existing `GameView` with a few campaign hooks: its end returns to the campaign, and its save stores the campaign together with the battle.

**Tech Stack:** TypeScript strict, Vitest (node environment, `renderToStaticMarkup` for components), React HUD, Canvas 2D.

**Spec:** `docs/superpowers/specs/2026-12-08-world-campaign-core-design.md`. This plan covers "Starting a campaign", "The campaign screen", "Saving", the battle prompt from "Attacks and battles", and the result screen from "After a battle". Plans 1 (rules) and 2 (fought battles) are done and merged.

## Global Constraints

- **The start screen** gets a **World Campaign** entry beside the normal match.
  - It offers **New campaign** and, when a campaign is saved, **Continue**, with a line describing the save (turn, age, provinces held).
  - A new campaign asks for:
    - **Nation:** Traders, Builders or Legion, with its power shown.
    - **Rivals:** 4, 5 or 6 (default 5).
    - **Difficulty:** Easy, Normal or Hard.
    - **Starting age:** Ancient, Medieval or Industrial (default Ancient), which is `startAge` 0, 2 or 5.
    - **World seed:** a random number by default, which the player can edit.
- **Nation powers on the campaign map** (show them with the nation choice):
  - Traders: +15% Treasury income.
  - Builders: forts cost a third less.
  - Legion: +10% strength in auto-resolve, and units cost a tenth less.
- **The battle prompt** shows both armies, ages, forts and the odds, with two buttons: **Fight** and **Auto-resolve**. Attacks between AI powers never prompt.
- **The result screen** shows the outcome, the losses on both sides, and any province or power that changed hands. Then the campaign continues.
- **The campaign screen** is a full screen in the game's HUD style.
  - **The map** fills most of it:
    - provinces drawn as regions in their owner's colour;
    - capitals marked;
    - each province's garrison size and fort count;
    - rare goods in their game colour (`GOOD_COLOR`);
    - sea lanes as dotted lines.
    It pans and zooms, and its look is our own.
  - **The side panel** shows the selected province: name, owner, level, rare good, forts, the garrison by unit kind, and the actions Recruit, Fortify, Move and Attack.
  - **The top bar** shows the turn number, Treasury with this turn's income, your age, a Research button with the next age's cost, and End Turn.
  - **Moving and attacking:** select a province, choose units with steppers, then click a highlighted neighbour. Neighbours you can attack are marked, and once the turn's one attack is launched it shows as used.
  - **The turn report** opens after the AI powers' turns. **Victory and defeat screens** close the campaign.
- **Saving:**
  - A separate campaign slot in the browser's storage, apart from the match save. It also downloads as a file.
  - Autosave at the start of each of the player's turns and after every battle result.
  - Saving during a battle stores the campaign together with the battle in progress, and Continue resumes that battle.
- The campaign module stays DOM-free and deterministic. The player's power is power 0, and it is player 0 in a fought battle.
- **Copy:** sentence case, plain verbs. No all-caps labels, no middle-dot separators, no "→" in buttons. Original names and look.
- Never run Prettier with defaults (single quotes, 160 columns). The files are CRLF. No commits unless the user asks.

## My calls (rulings made while planning; the spec leaves them open)

1. **More autosaves:** the game also autosaves when a battle prompt opens. Quitting at the prompt, or in an unsaved battle, comes back to that prompt.
2. **A finished campaign** clears the campaign slot when its victory or defeat screen opens.
3. **The pause menu in a campaign battle:** **Save game** and **Download save file** store the campaign with the battle. Load and Open file are hidden, because those load matches.
4. **The save format** goes to version 2, with an optional `battle` field holding the match save text. Version 1 saves still load.
5. **Power colours:** the first four are the battle palette (`PLAYER_COLORS`, so you are blue), then purple `#8a5bd0`, teal `#2f9e9e` and orange `#d9782f`. A fought battle keeps the sim's own two colours.
6. **The player's overpowering attack** takes the province with no prompt. The map screen shows the log line ("Ostrava surrendered to …") as a notice.
7. **"Turn N"** on screen is the campaign's `round`, because the player has one turn per round.
8. **Dev entry `?campaign=<seed>`** opens a new campaign straight away, like `?battle=`, for screenshots and testing.

## Review Focus

1. **A save made at a battle prompt or in the middle of a battle.** It loads to the same prompt or the same battle, and the battle's result applies to the same pending attack. Pinned in Task 3.
2. **A defence battle that interrupts an AI power's turn.** After the result, that power's turn ends, the remaining AI powers play, and only then does the turn report open. Pinned in Task 1.
3. **Your capital falls, in a fought or auto-resolved battle.** The result screen shows first, then the defeat screen, and the save slot is cleared. Pinned in Task 1 (the stages) and Task 6 (the slot).
4. **Storage full or switched off.** A failed save says so and offers the file download, and the campaign keeps running. Pinned in Task 3.
5. **A small window (1024×640) and a large one (2560×1440).** The map fits on open, zoom has limits, and the side panel never covers the whole map. Pinned in Task 4 (fit and limits) and Task 6 (by eye).

---

### Task 1: Campaign flow and battle reports

**Files:**
- Create: `src/campaign/flow.ts`
- Modify: `src/campaign/battle.ts`. `applyBattleResult` returns the clamped `BattleResult` it applied.
- Modify: `tests/helpers.ts`. Add `pendingCampaign(kind: 'attack' | 'defence', over?: { capital?: boolean })`.
- Test: `tests/campaign-flow.test.ts`

**Interfaces:**
- Consumes:
  - `advance`
  - `autoResolve`
  - `applyBattleResult`
  - `odds`
  - `launchAttack`
  - `applyCampaignCommand`
  - `battleResult(c, b, world)` (Plan 2)
- Produces:

```ts
export type Stage =
  | { kind: 'turn'; notice: string | null }
  | { kind: 'report'; events: CampaignEvent[] }
  | { kind: 'prompt'; battle: PendingBattle; odds: number } // odds: the attacker's chance, as odds(c, battle)
  | { kind: 'result'; report: BattleReport }
  | { kind: 'over'; outcome: 'won' | 'lost' };

export interface BattleReport {
  province: string;
  attacker: string; // power names
  defender: string;
  youAttacked: boolean;
  youWon: boolean;
  fought: boolean;
  headline: string;
  /** [attacker, defender]: the army each brought (the defender's whole garrison) and what is left of it. */
  sides: { power: number; age: Age; before: Army; after: Army }[];
  /** The log lines the battle added: captured or held, and eliminated. */
  changes: string[];
}

export function humanPower(c: Campaign): number; // index of the power with ai === null, -1 if none
export function proceed(c: Campaign): Stage;
export function endPlayerTurn(c: Campaign): Stage;
export function playerOrder(c: Campaign, cmd: CampaignCommand): { stage: Stage } | { refused: string };
export function settleBattle(c: Campaign, r: BattleResult, fought: boolean): BattleReport; // settles c.pending
export function autoBattle(c: Campaign): Stage; // { kind: 'result' }
export function foughtBattle(c: Campaign, world: World): Stage; // { kind: 'result' }, via battleResult
```

`proceed` follows these rules:

```
wasAi = c.turn !== humanPower(c)
advance(c)
outcome not 'playing'          -> over
c.pending                      -> prompt
wasAi and c.log is not empty   -> report (a copy of c.log)
otherwise                      -> turn (notice null)
```

`playerOrder` applies the command for the human power. On refusal it returns `{ refused: reason }`. After an `attack`, it returns `proceed(c)`, which is the prompt, or `over` if the attack won the war. If the attack was overpowering, it returns `turn` with the new log line as its notice. After `endTurn` it returns `endPlayerTurn(c)`. After any other command it returns `turn`, with `notice: null`.

The headlines:

| | You won | You lost |
|---|---|---|
| **You attacked** | `You took ${province} from ${defender}.` | `${defender} held ${province}.` |
| **You defended** | `You held ${province} against ${attacker}.` | `${attacker} took ${province}.` |

- [ ] **Step 1: Write `pendingCampaign` in `tests/helpers.ts`.**
  - Start from `newCampaign({ seed: 3, nation: 'traders', rivals: 4, difficulty: 'normal', startAge: 0 })`.
  - Pick the lowest-id player province `p` that has a land neighbour `q` owned by an AI power. Neither may be a capital, unless `over.capital` asks for the player's capital as the target.
  - Give both garrisons `{ heavy: 10, ranged: 6 }`, with no fresh units and no forts.
  - `'attack'`: `applyCampaignCommand(c, 0, { kind: 'attack', from: p, to: q, army: { heavy: 8, ranged: 4 } })`.
  - `'defence'`: set `c.turn = q.owner`, then `launchAttack(c, q.owner, { from: q, to: p, army: … })` with the same army.
  - Return `{ c, p, q }`, with `c.pending` set.

- [ ] **Step 2: Write the failing tests in `tests/campaign-flow.test.ts`.**
  - `'a battle with the player waits at a prompt with the odds the auto-resolve uses'`: for both kinds, `proceed(c)` is `{ kind: 'prompt', battle: c.pending, odds: odds(c, c.pending) }`.
  - `'auto-resolve settles the battle and reports both sides'`:
    - `autoBattle(c)` is a `'result'`, and `c.pending` is null.
    - `sides[0].before` equals the attacking army and `sides[1].before` the defender's garrison before the battle.
    - Every `after[k] <= before[k]`.
    - `fought` is false.
    - `headline` is one of the four above.
  - `'the result headline reads from the player's side'`: for the four combinations, `settleBattle` with a hand-made result (`winner`, survivors `{ heavy: 2 }`, `fortsLeft: 0`) gives the exact headline. For example, attack and win gives `You took ${q.name} from ${power(q).name}.`
  - `'survivors beyond the army sent are clamped in the report'`: a result with `attackerSurvivors: { heavy: 99 }` reports `after.heavy === 8`.
  - `'after a battle in your own turn it stays your turn, with no turn report'`:
    - Attack, then `autoBattle`, then `proceed(c)` gives `{ kind: 'turn' }`.
    - `c.turn === 0`, and `c.powers[0].attacked` is true.
  - `'after a defence battle the AI turns go on, and the turn report closes them'`:
    - Defence, then `autoBattle`, then `proceed(c)` gives a `'report'`.
    - `c.turn === 0`, and the report's events contain the battle's held or captured line.
  - `'a fought battle reports through the same path'`:
    - `new Session(battleSetup(c, c.pending))`, `issue(0, { kind: 'retreat' })`, `step()`.
    - `foughtBattle(c, s.world)` is a `'result'` with `fought: true` and `youWon: false`.
  - `'an overpowering attack takes the province at once and says so'`:
    - Empty `q`'s garrison, then `playerOrder(c, attack)` gives `{ stage: { kind: 'turn', notice } }`.
    - The notice contains `'surrendered'`, and `c.provinces[q].owner === 0`.
  - `'a refused order says why'`: with Treasury 0, recruiting gives `{ refused: 'Not enough Treasury' }`.
  - `'losing your capital shows the result, then the defeat'`:
    - Use defence on the player's capital.
    - `settleBattle` with the attacker winning gives a report whose `changes` include the elimination line.
    - Then `proceed(c)` gives `{ kind: 'over', outcome: 'lost' }`.

- [ ] **Step 3: Run them and see them fail.**
  - Run: `node scripts/vitest.mjs run tests/campaign-flow.test.ts`.
  - Expected: FAIL, because `src/campaign/flow.ts` does not exist.

- [ ] **Step 4: Implement `flow.ts`, and have `applyBattleResult` return the clamped result.**
  - `settleBattle` copies the defender's garrison and forts first, and notes `c.log.length` before applying.
  - `changes` are the log texts added after that point.

- [ ] **Step 5: Run the file, then the whole suite.**
  - Expected: PASS. The campaign tests from Plans 1 and 2 stay green.

### Task 2: The campaign view model

**Files:**
- Create: `src/campaign/view.ts`
- Test: `tests/campaign-view.test.ts`

**Interfaces:**
- Consumes:
  - `income`
  - `unitCost`
  - `fortCost`
  - `ageCost`
  - `validateCampaignCommand`
  - `capOf`
  - `armySize`
  - `UNIT_DEFS`
  - `AGE_NAMES`
  - `RARE_GOODS`
- Produces:

```ts
export interface TopBar { turn: number; treasury: number; income: number; ageName: string; nextAge: { name: string; cost: number; ok: boolean } | null; attackUsed: boolean }
export interface UnitRow { kind: CampaignUnit; name: string; count: number; ready: number } // ready: may move or attack this turn
export interface RecruitRow { kind: CampaignUnit; name: string; cost: number; most: number; why: string | null } // why: the refusal when most < 1
export interface ProvinceView {
  id: number; name: string; owner: string; ownerId: number; mine: boolean;
  level: 'Capital' | 'Rare site' | 'Province';
  good: string | null; // "Spice", or "Spice (pays from the Classical Age)" while its age is not open to the owner
  forts: number; garrison: UnitRow[];
  recruit: RecruitRow[]; // your provinces only; kinds your age allows
  fortify: { cost: number; why: string | null } | null; // null on others' provinces
}
export type Mark = 'move' | 'attack';
export function topBar(c: Campaign, power: number): TopBar;
export function provinceView(c: Campaign, power: number, id: number): ProvinceView;
export function neighbourMarks(c: Campaign, power: number, from: number): Map<number, Mark>; // {} unless `from` is yours
export function orderFor(c: Campaign, power: number, from: number, to: number, army: Army): CampaignCommand | null;
export function saveLine(c: Campaign): string; // "Turn 12, Medieval Age, 8 provinces"
export function provinceAt(c: Campaign, x: number, y: number): number; // grid cell; -1 for sea or outside
```

- [ ] **Step 1: Write the failing tests.**
  - `'the top bar shows the turn, Treasury, income and the next age'`:
    - On a new campaign, power 0 shows `turn: 1`, `income: income(c, 0)` and `ageName: 'Ancient'`.
    - `nextAge` is `{ name: 'Classical', cost: ageCost(c, 0), ok: treasury >= cost }`.
  - `'your capital lists its garrison by the age's names, and what you can recruit'`:
    - `level` is `'Capital'`, and the rows use `UNIT_DEFS[k].names[age]`.
    - `ready = count - fresh`.
    - Recruit rows cover only kinds with `minAge <= age`, and `most = min(floor(treasury / cost), cap - size)`.
    - With Treasury 0, every row has `most: 0` and `why: 'Not enough Treasury'`.
    - `fortify.cost` is `fortCost(c, 0, capital)`.
  - `'another power's province shows no actions'`: `recruit` is empty and `fortify` is null.
  - `'neighbours are marked to move into or attack, and the attack is gone once used'`:
    - Own neighbours are `'move'` and foreign ones `'attack'`.
    - After `powers[0].attacked = true`, no neighbour is `'attack'`.
  - `'orders are a move into your own land and an attack on another's'`: `orderFor` gives the matching command kinds, and `null` when `to` is not a neighbour.
  - `'the save line names the turn, age and provinces held'`: `'Turn 1, Ancient Age, 6 provinces'`. Count the provinces from the campaign rather than writing the number in.
  - `'a grid cell maps to its province'`: a province's centre cell gives its id, and a sea cell (`cells[i] === -1`) gives -1.

- [ ] **Step 2: Run them and see them fail.** Run `node scripts/vitest.mjs run tests/campaign-view.test.ts`. Expected: FAIL, because the module is missing.
- [ ] **Step 3: Implement `view.ts`.** Each `why` is `validateCampaignCommand`'s reason for one unit, or for the fort.
- [ ] **Step 4: Run the file.** Expected: PASS.

### Task 3: Campaign saves with a battle, and the storage slot

**Files:**
- Modify: `src/campaign/save.ts`
  - `VERSION = 2`.
  - `saveCampaign(c: Campaign, battle?: string): string`.
  - `loadCampaignFile(text: string): { campaign: Campaign; battle: string | null }`.
  - `loadCampaign(text)` returns `loadCampaignFile(text).campaign`.
- Modify: `src/ui/storage.ts`. Add the campaign slot.
- Test: `tests/campaign-save.test.ts` (extend), `tests/campaign-storage.test.ts`

**Interfaces:**
- Produces, in `storage.ts`:
  - The keys `'rise-of-states/campaign'` and `'rise-of-states/campaign-meta'`.
  - `export interface CampaignMeta { line: string; savedAt: string }`
  - `writeCampaignSave(text: string, line: string): void`. It throws the match slot's message, `'The browser has no room to store this save. Download it as a file instead.'`.
  - `readCampaignSave(): string | null`
  - `readCampaignMeta(): CampaignMeta | null`
  - `clearCampaignSave(): void`
  - `campaignFileName(c: Campaign): string`, which gives `rise-of-states-campaign-turn-${round}.json`.

- [ ] **Step 1: Write the failing tests.**
  - In `campaign-save.test.ts`:
    - `'a save made in a battle loads the campaign and the same battle'`:
      - Take `pendingCampaign('attack')` and build a `Session(battleSetup(c, c.pending))`. Run it 300 ticks.
      - `t = saveCampaign(c, saveGame(s))`.
      - `loadCampaignFile(t)` gives the same campaign JSON and a `battle` whose `hashWorld(loadGame(battle).world)` equals `hashWorld(s.world)`.
    - `'a version 1 save still loads, with no battle'`: hand-write `{ format, version: 1, campaign }` and load it.
    - `'a battle with no battle waiting is refused'`: a version 2 file with `battle` set and `campaign.pending` null throws `'This campaign save is damaged'`.
    - Update the "newer version" test from `2` to `3`.
  - In `campaign-storage.test.ts`, put a Map-backed `localStorage` stub on `globalThis` and remove it after each test:
    - `'the campaign slot is apart from the match slot'`: `writeCampaignSave` leaves `readSave()` null, and `readCampaignMeta().line` reads back.
    - `'clearing the campaign slot removes the save and its line'`.
    - `'a full browser storage says what to do instead'`: the stub's `setItem` throws, and the call throws the message above.
    - `'with no storage at all the slot reads as empty'`: with the stub removed, the readers return null.
- [ ] **Step 2: Run them and see them fail.** Run `node scripts/vitest.mjs run tests/campaign-save.test.ts tests/campaign-storage.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement both files.** Keep the match-slot functions unchanged.
- [ ] **Step 4: Run them.** Expected: PASS.

### Task 4: The campaign map, drawn and navigable

**Files:**
- Modify: `src/render/colors.ts`. Add `powerColor(i: number): PlayerPalette`, which gives `PLAYER_COLORS` and then the three of My call 5. Give the new entries `dark`, `light`, `tint` and `line` in the same style.
- Create: `src/ui/campaignMapView.ts` (pure)
- Create: `src/render/campaignMap.ts`
- Create: `src/ui/CampaignMap.tsx`
- Test: `tests/campaign-map.test.ts`

**Interfaces:**

```ts
// campaignMapView.ts: zoom is screen pixels per grid cell
export interface MapView { x: number; y: number; zoom: number } // the grid cell at the screen's top-left
export const MAX_ZOOM = 24;
export function fitView(gridW: number, gridH: number, w: number, h: number): MapView; // whole world centred, 4% margin
export function screenToCell(v: MapView, sx: number, sy: number): { x: number; y: number };
export function zoomAt(v: MapView, sx: number, sy: number, factor: number, fit: MapView): MapView; // keeps (sx, sy) on the same cell; zoom within [fit.zoom * 0.8, MAX_ZOOM]
export function panBy(v: MapView, dx: number, dy: number): MapView;

// campaignMap.ts
export function drawCampaignMap(ctx: CanvasRenderingContext2D, c: Campaign, v: MapView, w: number, h: number, marks: { selected: number; targets: Map<number, Mark> }): void;
```

- [ ] **Step 1: Write the failing tests.**
  - `'the whole world fits the window, centred'`: for 1024×640 and 2560×1440, the four grid corners map inside the screen, and the margins are equal within 1 px.
  - `'a screen point and its cell match'`: `screenToCell` inverts the drawing transform at several points.
  - `'zooming keeps the cell under the pointer'`: after `zoomAt`, `screenToCell` at the same point gives the same cell, within 1e-9.
  - `'zoom stops at its limits'`: zooming in 50 times caps at `MAX_ZOOM`, and zooming out 50 times stops at `fit.zoom * 0.8`.
  - `'every power has its own colour'`: `powerColor(0..6)` gives 7 distinct fills, the first four equal to `PLAYER_COLORS`.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement the maths and the colours, then the drawing.**
  - The drawing:
    - The sea is the HUD's deep ink colour.
    - Land cells take their owner's `powerColor(...).fill`. Province edges are thin dark lines, and edges between powers are thicker in the owner's `dark`.
    - Sea lanes are dotted parchment lines between province centres.
    - At each centre goes a label: the name (when zoom ≥ 5), the garrison size, one pip per fort, a star on capitals, and a dot in `GOOD_COLOR[good]` for rare goods.
    - The selected province gets a `SELECT_COLOR` outline. `'move'` targets get a light outline, and `'attack'` targets a red dashed outline.
  - Build the land and border image once per campaign change, into an offscreen canvas at one pixel per cell, and scale it with smoothing off. Draw the labels and marks on top each frame.
  - `CampaignMap.tsx`:
    - The canvas fills its box, and the map fits once on open (`fitView`).
    - Drag pans, the wheel zooms at the pointer, and a press that moves under 4 px counts as a click.
    - `onPick(provinceAt(...))`.
- [ ] **Step 4: Run them.** Expected: PASS. The drawing is checked by eye in Task 6.

### Task 5: The campaign screen's panels and dialogs

**Files:**
- Create: `src/ui/CampaignPanels.tsx`, which holds the components below.
- Modify: `src/ui/styles.css`, using the existing HUD tokens (`--parchment`, `--brass`, `--ink-line`, `--serif`).
- Test: `tests/campaign-ui.test.ts`

**Interfaces** (props are the Task 1 and Task 2 types):

```tsx
export function CampaignTopBar(p: { bar: TopBar; onResearch: () => void; onEndTurn: () => void; onMenu: () => void });
export function ProvincePanel(p: { view: ProvinceView; pick: Army; setPick: (a: Army) => void; onRecruit: (k: CampaignUnit, n: number) => void; onFortify: () => void });
export function BattlePrompt(p: { c: Campaign; battle: PendingBattle; odds: number; onFight: () => void; onAuto: () => void });
export function BattleResultCard(p: { report: BattleReport; onContinue: () => void });
export function TurnReport(p: { c: Campaign; events: CampaignEvent[]; onClose: () => void });
export function CampaignOver(p: { outcome: 'won' | 'lost'; onNew: () => void; onQuit: () => void });
```

- [ ] **Step 1: Write the failing tests** (`renderToStaticMarkup` on a `pendingCampaign` fixture).
  - `'the top bar shows the turn, Treasury with income, age, research cost and End Turn'`. The text includes `Turn 1`, the Treasury, `+${income}`, `Ancient Age`, `Research`, the next age's cost and `End Turn`.
  - `'the province panel offers recruits at their cost and says why one is out of reach'`:
    - Each recruit row shows its cost.
    - With Treasury 0, every recruit button is `disabled`, and `Not enough Treasury` is shown.
    - The unit steppers show `ready` counts, and the hint is `Choose units, then click a neighbour: one of yours to move there, a marked one to attack.`
  - `'the battle prompt shows both armies, ages, forts and your odds'`. It shows:
    - both power names;
    - the unit names for each side's age, with their counts;
    - the forts;
    - `Your chance by auto-resolve: ${Math.round(100 * yours)}%`, where `yours` is `odds` when you attack and `1 - odds` when you defend;
    - two buttons, `Fight` and `Auto-resolve`.
  - `'the result card shows the headline, each side's losses and what changed hands'`. It shows the headline, a row per kind with the numbers sent and lost, each `changes` line, and a `Continue` button.
  - `'the turn report lists what each power did'`. It shows every event's text, and a `Your turn` button.
  - `'victory and defeat close the campaign'`:
    - `won` reads `Every rival power has fallen. The world is yours.`
    - `lost` reads `Your capital has fallen. The campaign is lost.`
    - Both offer `New campaign` and `Back to the start`.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement the components and their styles.**
  - Dialogs reuse the `menu-backdrop` and `menu-card` patterns, with `role="dialog"` and `aria-modal`.
  - Steppers are `−` and `+` buttons around a count, clamped to `0..ready`.
  - Each recruit row has its own count stepper (`1..most`) and a Recruit button, which calls `onRecruit(kind, count)`.
- [ ] **Step 4: Run them.** Expected: PASS.

### Task 6: Wiring: start screen, campaign screen, battles and autosave

**Files:**
- Create: `src/ui/CampaignStart.tsx`
  - The campaign form, Continue and Open a campaign file, with a world preview drawn by `drawCampaignMap` on `newCampaign(setup)` (memoised on the setup).
  - `export function campaignSetupFrom(nation, rivals, difficulty, startAge, seed): CampaignSetup`.
- Create: `src/ui/CampaignScreen.tsx`
  - It owns the campaign and its `Stage`, the selection and the unit pick, and the battle in progress.
  - Its menu has Save, Download save file and Quit to the start screen.
- Modify: `src/ui/StartScreen.tsx`. Add two tabs, `Match` and `World Campaign` (`role="tablist"`). The match tab is unchanged.
- Modify: `src/ui/App.tsx`
  - Add the screen `{ kind: 'campaign'; c: Campaign; battle: string | null; id: number }`.
  - Add `?campaign=<seed>` (My call 8).
- Modify: `src/ui/VictoryUi.tsx`. `GameOver` gets an optional `label` (default as today).
- Modify: `src/ui/GameMenu.tsx`. Add an optional `campaign?: { save: (battle: string) => void; download: (battle: string) => void }`. When it is set, Save and Download use it, and Load and Open file are hidden (My call 3).
- Modify: `GameView` in `App.tsx`. Add an optional `campaign?: { onDone: (world: World) => void; save; download }`, passed through to `GameOver` (label `Back to the campaign`, calls `onDone(game.world)`) and to `GameMenu`.
- Test: `tests/campaign-start.test.ts`

**Interfaces:**
- Consumes everything from Tasks 1 to 5, plus `battleSetup` (Plan 2).
- Stage handling in `CampaignScreen`:

| Stage | What shows |
|---|---|
| `turn` | Map, panel and top bar; the notice, if any, as a message line. Clicking a neighbour marked by `neighbourMarks` with a non-empty pick sends `orderFor(...)` through `playerOrder`, then clears the pick. Any other click selects that province. Research and End Turn go through `playerOrder` too, and a refusal shows as the notice. |
| `report` | `TurnReport`. Closing it gives `{ kind: 'turn', notice: null }`. |
| `prompt` | `BattlePrompt`. Fight sets the battle to `new Session(battleSetup(c, battle))` and shows `GameView`. Auto-resolve calls `autoBattle(c)`. |
| `result` | `BattleResultCard`. Continue calls `proceed(c)`. |
| `over` | `CampaignOver`. |

- Autosave: whenever the stage becomes `turn`, `report`, `prompt` or `result`, call `writeCampaignSave(saveCampaign(c), saveLine(c))`. On `over`, call `clearCampaignSave()`. A failed save shows its message as the notice.
- A battle's `onDone(world)` calls `foughtBattle(c, world)` and leaves the battle.
- Continue from a save with `battle` resumes the battle at once, with `loadGame(battle)` as the `GameView` start.

- [ ] **Step 1: Write the failing tests.**
  - `'the campaign form offers the spec's choices and defaults'`. `renderToStaticMarkup(CampaignStart)` with no save shows:
    - the three nations, each with its campaign power line;
    - rivals 4, 5 and 6, with 5 checked;
    - Easy, Normal and Hard;
    - Ancient, Medieval and Industrial, with Ancient checked;
    - a seed input;
    - a `Start the campaign` button;
    - and no `Continue`.
  - `'a saved campaign can be continued, with its line'`: with `meta` passed as a prop, it shows `Continue the campaign` and the meta's line.
  - `'the campaign setup comes from the form'`: `campaignSetupFrom('legion', 6, 'hard', 2, 77)` equals `{ seed: 77, nation: 'legion', rivals: 6, difficulty: 'hard', startAge: 2 }`.
  - `'a campaign battle's end card returns to the campaign'`: `GameOver` with `label: 'Back to the campaign'` renders that button.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement the wiring.**
- [ ] **Step 4: Run every gate.**
  - `npx tsc --noEmit -p .`
  - `npx tsc --noEmit -p tsconfig.sim.json`
  - `npm run lint`
  - `node scripts/vitest.mjs run`
  - `npm run build`
  - Expected: all pass.
- [ ] **Step 5: Check by eye** with headless Edge against the dev server, at 1400×900, 1024×640 and 2560×1440:
  - the start screen's World Campaign tab;
  - `?campaign=5`: the map fills the screen and fits, the colours, capitals, garrisons, forts, goods and dotted lanes show, the panel and top bar don't cover the map, and selecting a province marks its neighbours (use a dev hook or a scripted click).

  Fix what looks wrong, and ledger each fix.
