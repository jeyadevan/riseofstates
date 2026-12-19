# Tablet Touch Controls Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Battles, the minimap and the World Campaign map can be played with fingers, with mouse and keyboard play unchanged.

**Architecture:** A pure gesture recogniser (`src/game/touch.ts`) turns touch pointer events into intents (tap, pan, pinch, box). A pure tap decision picks what a tap means from the selection and what's under the finger. `GameController` wires both into its existing methods through new pointer listeners that only accept non-mouse pointers. A small touch-only button strip covers the keyboard-only actions.

**Tech Stack:** TypeScript strict, Canvas 2D, React HUD, Vitest (node).

**Spec:** `docs/superpowers/specs/2026-12-19-tablet-touch-design.md`

## Global Constraints

- The existing mouse and keyboard handlers in `src/game/controller.ts` are not changed in behaviour. Only the Esc branch may be extracted into a method, with the same effect.
- Touch pointers: `pointerType !== 'mouse'`. Their `pointerdown` is `preventDefault`ed. `.game-canvas` and the minimap canvas get `touch-action: none`.
- Thresholds: `TAP_SLOP = 10` px, `HOLD_MS = 450`, `DOUBLE_MS = 300`, `DOUBLE_SLOP = 24` px.
- No game rule changes; the sim is untouched.
- `src` and `tests` use LF line endings. Never run Prettier.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

- A touch laptop with both mouse and touch: the mouse must behave as before after touches.
- A second finger landing mid-drag or mid-box: it must become a pinch, with no stray tap or selection.
- Placing a building: the ghost must appear on the first tap, not at a stale mouse position.
- Taps while the game menu is open: they must not reach the map.
- Lifting both fingers after a pinch must not register a tap.

---

### Task 1: Gesture recogniser

**Files:**
- Create: `src/game/touch.ts`
- Test: `tests/touch.test.ts`

**Interfaces:**
- Produces:
  - `export const TAP_SLOP = 10, HOLD_MS = 450, DOUBLE_MS = 300, DOUBLE_SLOP = 24`
  - `export function isTouchPointer(pointerType: string): boolean`, which is false only for `'mouse'`
  - `export type Gesture`, one of:
    - `{ kind: 'tap'; x; y; double: boolean }`
    - `{ kind: 'pan'; dx; dy }`
    - `{ kind: 'glide'; vx; vy }`, where vx and vy are in px/s, emitted on lifting a drag that moved within the last 80 ms
    - `{ kind: 'pinch'; cx; cy; factor; dx; dy }`
    - `{ kind: 'boxStart' | 'boxMove' | 'boxEnd'; x; y }`
    - `{ kind: 'boxCancel' }`
  - `export function pinchStep(a0, b0, a1, b1): { cx; cy; factor; dx; dy }`. Each argument is a `{x, y}` point; the result is the midpoint of the new pair, the distance ratio new/old, and the midpoint's movement.
  - `export class TouchGestures { down(id, x, y, t): Gesture[]; move(id, x, y, t): Gesture[]; up(id, x, y, t): Gesture[]; cancel(id): Gesture[] }`

- [ ] **Step 1: Write the failing tests** in `tests/touch.test.ts`, inside `describe('touch gestures')`:
  - `'a mouse is not a touch pointer'`: `isTouchPointer('mouse')` is false; `'touch'` and `'pen'` are true.
  - `'a short press is a tap'`: down(1, 100, 100, 0), up(1, 104, 103, 120) → `[{ kind: 'tap', x: 104, y: 103, double: false }]`.
  - `'a second tap nearby soon after is a double tap'`: a tap at t=0 then one 10 px away at t=200 → the second has `double: true`. Another at t=900 has `double: false`.
  - `'a drag pans and does not tap'`: down at (0, 0), moves to (30, 0) at t=50 → contains `pan` with dx 30 in total (the slop catch-up is included). up → no `tap`.
  - `'a quick release mid-drag glides'`: the last move 20 ms before up → up gives `glide` with vx > 0. A move followed by up 200 ms later gives no `glide`.
  - `'hold then drag draws a box'`: down at t=0, move by 20 px at t=500 → `boxStart` at the down point and `boxMove`. up → `boxEnd`, and no tap.
  - `'a slow tap still taps'`: down t=0, up t=700 without moving → `tap`.
  - `'a second finger turns a box into a pinch'`: hold-drag to a box, then down(2, …) → `boxCancel`. Moving the fingers apart → `pinch` with factor > 1. Lifting both → no `tap` and no `boxEnd`.
  - `'pinchStep measures zoom and movement'`: `pinchStep({x:0,y:0},{x:10,y:0},{x:0,y:0},{x:20,y:0})` → `{ cx: 10, cy: 0, factor: 2, dx: 5, dy: 0 }`.

- [ ] **Step 2: Run** `node scripts/vitest.mjs run tests/touch.test.ts`. Expected: FAIL (module not found).

- [ ] **Step 3: Implement `src/game/touch.ts`.** Track the active pointers by id. The state is one of: idle, press (one finger, not yet past the slop), pan, box, or pinch.
  - Leaving a press past `TAP_SLOP`: if `t - downT >= HOLD_MS` it becomes a box, otherwise a pan, with the distance moved so far emitted at once.
  - Any second finger cancels the box (emitting `boxCancel`) and becomes a pinch.
  - Once a gesture has been a pinch, no tap fires until every finger is up. When one finger remains after a pinch, it continues as a pan.
  - Remember the last tap's time and place for double taps.

- [ ] **Step 4: Run** `node scripts/vitest.mjs run tests/touch.test.ts`. Expected: PASS.

- [ ] **Step 5: Commit** with the message `Tablet: touch gesture recogniser`.

### Task 2: Tap decision

**Files:**
- Modify: `src/game/touch.ts`
- Test: `tests/touch.test.ts`

**Interfaces:**
- Produces:
  - `export interface TapContext`, with the fields:
    - `placing`, `ghostHit`, `attackMoveArmed`, `spyArmed`
    - `ownUnits: number`, `troops: number`, `ownBuildingOnly: boolean`
    - `target: { own: boolean; unit: boolean; transport: boolean } | null`
    - `double: boolean`
  - `export type TapAction = 'place' | 'moveGhost' | 'spy' | 'attackMove' | 'select' | 'selectKind' | 'order' | 'rally'`
  - `export function tapAction(c: TapContext): TapAction`
  - `export function inFootprint(g: { tx; ty; size }, x: number, y: number): boolean`, where x and y are tile coordinates

- [ ] **Step 1: Write the failing tests** inside `describe('what a tap does')`, one per row of the spec table:
  - Placing: `ghostHit` gives `'place'`, otherwise `'moveGhost'`.
  - Spy armed gives `'spy'`. Attack-move armed gives `'attackMove'`. Placing wins over both, in the order mousedown uses.
  - Own unit tapped gives `'select'`. With `double` it gives `'selectKind'`. With own units selected it is still `'select'`.
  - Own transport tapped while `troops > 0` gives `'order'`.
  - With own units selected, tapping an enemy, an own building or ground gives `'order'`.
  - With `ownBuildingOnly` and no target, the tap gives `'rally'`. With a target it gives `'select'`.
  - With nothing selected, tapping an enemy or ground gives `'select'`.
  - `inFootprint({tx: 4, ty: 4, size: 2}, 5.5, 4.1)` is true; `(6.0, 4)` is false.

- [ ] **Step 2: Run** the file. Expected: FAIL (not exported).
- [ ] **Step 3: Implement `tapAction` and `inFootprint`**, checking in this order: placing, spy, attack-move, own unit, own units selected, rally, select.
- [ ] **Step 4: Run** the file. Expected: PASS.
- [ ] **Step 5: Commit** with the message `Tablet: what a tap does`.

### Task 3: Touch on the battle map and minimap

**Files:**
- Modify: `src/game/controller.ts`
- Modify: `src/ui/styles.css` (`touch-action: none` on `.game-canvas` and `.console-map canvas`)
- Modify: `src/game/snapshot.ts` (`Snapshot.touch: boolean`)
- Test: `tests/touch.test.ts`

**Interfaces:**
- Consumes: Task 1 and Task 2 exports.
- Produces, on `GameController` (public, for Task 4):
  - `clearOrCancel(): void`, which is exactly the current Esc branch, and `onKey`'s Esc calls it.
  - `selectIdleCitizen(): void`, made public.
  - `focusHome(): void`, already public.
  - `Snapshot.touch`, true once a touch pointer has been seen.

- [ ] **Step 1: Write the failing test** `'the snapshot says whether touch was seen'`. Build a snapshot through the existing `hud*` helpers if the controller can't be built in node. If it can't, assert on the type by rendering in Task 4 and note that here. The real check of this task is the browser run in Task 6. The glue has no node test, because the controller needs a DOM.
- [ ] **Step 2: Implement.** In `bindInput`, add `pointerdown`, `pointermove`, `pointerup` and `pointercancel` listeners on the canvas, each ignoring `!isTouchPointer(e.pointerType)`. On down: `preventDefault`, `setPointerCapture`, set `touchSeen`, and skip everything while `menuOpen`. Feed the recogniser and apply each gesture:
  - `pan` → `camera.pan(-dx, -dy)` and stop any glide.
  - `glide` → set `panV` (capped at ±3000) and `gliding`.
  - `pinch` → `camera.zoomAt(cx, cy, factor)`, then `camera.pan(-dx, -dy)`.
  - `boxStart`, `boxMove` and `boxEnd` → set `this.box`, then `finishBox(false, false)`. `boxCancel` → `this.box = null`.
  - `tap` → build the `TapContext`: `pickScreen`, `ownSelectedUnits`, `selectedOwnBuilding`, the troops count (land units that aren't missiles), and `ghostHit` from the current ghost via `inFootprint`. Then act:
    - `place` → `placeAt(false)`.
    - `moveGhost` → set `mouse.x`, `mouse.y` and `mouse.inside = true`.
    - `spy` → `spyAt(x, y, armed)`, clearing it on success.
    - `attackMove` → the same as the mousedown branch, without Shift.
    - `select` and `selectKind` → set `this.box` to the point, then `finishBox(false, action === 'selectKind')`.
    - `order` and `rally` → `onRightClick(x, y, false)`.
  - Minimap: add pointer listeners for touch pointers that centre the view, like the left mouse button does.
- [ ] **Step 3: Run** `node scripts/vitest.mjs run tests/touch.test.ts tests/hud.test.ts`, then both typechecks. Expected: PASS and clean.
- [ ] **Step 4: Commit** with the message `Tablet: touch on the battle map`.

### Task 4: Touch buttons for keyboard-only actions

**Files:**
- Create: `src/ui/TouchBar.tsx`
- Modify: `src/ui/GameView.tsx`, `src/ui/styles.css`
- Test: `tests/battle-hud.test.ts`

**Interfaces:**
- Produces: `export function TouchBar(props: { busy: boolean; onClear(): void; onHome(): void; onIdle(): void })`. `busy` is true while placing or while an attack-move or spy is armed, and changes the first button's label from "Clear" to "Cancel".

- [ ] **Step 1: Write the failing tests** inside `describe('touch buttons')`:
  - The rendered markup contains the buttons "Clear", "Home" and "Idle citizen", each with an `aria-label`.
  - With `busy: true` the first button reads "Cancel".
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement.** `GameView` renders `<TouchBar>` when `snap.touch` is true. Its CSS class is visible under `@media (pointer: coarse)` even before a touch is seen. Buttons are at least 48 px square, in a column at the right edge above the console, using the existing brass and ink styles.
- [ ] **Step 4: Run** the file. Expected: PASS.
- [ ] **Step 5: Commit** with the message `Tablet: buttons for keyboard-only actions`.

### Task 5: Pinch zoom on the World Campaign map

**Files:**
- Modify: `src/ui/CampaignMap.tsx`
- Test: `tests/touch.test.ts`

**Interfaces:**
- Consumes: `pinchStep` from Task 1, and `zoomAt` and `panBy` from `src/ui/campaignMapView.ts`.

- [ ] **Step 1: Write the failing test** `'a campaign pinch zooms the view around the fingers'`. Apply `pinchStep` to a `fitLand` view through `zoomAt` and `panBy`, as the component will, and check that the view's scale grows by the factor, capped by `zoomAt`'s limits.
- [ ] **Step 2: Run** it. Expected: FAIL if a helper is missing; otherwise write it as a guard test and note that.
- [ ] **Step 3: Implement.** Track up to two pointers. With two down, each move applies `pinchStep` → `zoomAt` then `panBy`, and the press is marked as dragged so lifting picks no province. Mouse behaviour is unchanged.
- [ ] **Step 4: Run** the file. Expected: PASS.
- [ ] **Step 5: Commit** with the message `Tablet: pinch zoom on the campaign map`.

### Task 6: Browser check and gates

- [ ] **Step 1: Run** a touch-emulated Chrome check, driven over the DevTools protocol by a scratch script against the dev server on a free port (not 5173). Check that:
  - a tap selects a unit;
  - a tap on the ground moves it;
  - a pinch changes the zoom;
  - hold-and-drag draws a box;
  - placing a building works with two taps;
  - Clear works;
  - the campaign map pinches.

  Save screenshots in the scratchpad and look at them. Expected: each step visibly works.
- [ ] **Step 2: Run** all gates:
  - `npx tsc --noEmit -p .`
  - `npx tsc --noEmit -p tsconfig.sim.json`
  - `npm run lint`
  - `node scripts/vitest.mjs run`
  - `npm run build`

  Expected: all clean and green.
