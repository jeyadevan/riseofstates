# Tablet version — design

## Intent

Make Rise of States playable on a tablet, as the first step towards a mobile game. Phones come later, and the app stores after that. All versions live in this one repo and share the game rules, campaign and AI. Only the controls and screen layout differ by device.

## Goals

- Play a full battle and a full World Campaign on a tablet with fingers only, in landscape.
- The tablet gets its own screen design: the map fills the screen, controls sit in the corners within thumb reach, panels slide in as drawers, and buttons are fingertip-sized.
- The game can be installed from the browser to the home screen and opens full-screen.

## Non-goals

- Phones (a later design).
- App Store and Google Play packages (a later design).
- Any change to the game rules, balance, AI or campaign.

## Anti-goals

- **Desktop play changes.** Mouse and keyboard must behave exactly as they do today. The existing mouse handlers stay as they are, and touch gets its own path beside them.
- **Forking the game per device.** No copy of the rules or HUD logic per device; a device only changes how input arrives and how the screen is laid out.

## Approaches considered (controls)

- **A. Tap to select, tap to order** — chosen (the user went with the recommendation). Fast and familiar from tablet strategy games. Tapping empty ground no longer clears the selection, so a Clear button is needed.
- B. Select and Command mode buttons. Clearer, but costs an extra tap per order.
- C. Copy the mouse (two-finger tap = right click). Least work, but awkward to play.

Repo: one repo for all devices, chosen by the user over separate repos after weighing the trade-offs.

## Delivery: three steps, each merged on its own

1. **Touch controls** (this design, in full below).
2. **Tablet screen**: the battle view drawn sharp on high-resolution screens; the tablet layout (map full screen, corner controls, drawers, big buttons); press-and-hold on a unit or building for its actions and help. This step gets its own short design, with mockups for the user.
3. **Safe saves and installable app**: saves moved to storage the device is asked to keep; a web app manifest and offline cache, so it can be added to the home screen.

## Step 1: touch controls

### Where it applies

Touch and stylus input, on the battle map, the minimap and the World Campaign map. Mouse input keeps its current handlers. Touch pointers are recognised by `pointerType !== 'mouse'`. Their `pointerdown` is `preventDefault`ed so the browser doesn't also send emulated mouse events, and the battle canvas gets `touch-action: none` so the page doesn't scroll or zoom.

### Gestures on the battle map

| Gesture | Does |
| --- | --- |
| Tap your own unit | Select it, replacing the selection. Exception: troops selected and you tap your own transport → they board it. |
| Tap anything else with your own units selected | The order a right-click gives today: move, attack, gather, build or repair, trade, fish, set up camp, unload. |
| Tap empty ground with a single own building selected (and no units) | Set its rally point, as right-click does today. Tapping a unit or building instead selects it. |
| Tap anything with nothing (or not your units) selected | Select what is there, as a left click does. |
| Double-tap your own unit | Select every own unit of that kind on screen. |
| One-finger drag | Scroll the map; it glides on when released mid-drag, like the mouse drag. |
| Two fingers | Pinch to zoom around the midpoint, and drag to scroll, both at once. |
| Press and hold (about 0.45 s) without moving, then drag | Draw a selection box; lifting selects the own units inside. |

Thresholds: a press moving more than 10 px is a drag, not a tap. A second tap within 300 ms and 24 px of the first is a double-tap. A press held past 0.45 s and lifted without dragging counts as a tap, so a slow tap still works. A second finger arriving during a drag or a box cancels the box and switches to pinch; lifting back to one finger continues as a drag. (My calls.)

### Armed actions with touch

- **Attack-move armed:** the next tap gives the attack-move there.
- **Spy armed (sabotage or bribe):** the next tap picks the target.
- **Placing a building:** the first tap shows the ghost there. Tapping again within its footprint places it; tapping elsewhere moves the ghost. A Cancel button stops placing. This replaces the mouse ghost, which follows the cursor, because a finger can't hover.

### Minimap

Touch or drag on the minimap centres the view there, like the left mouse button today. Ordering units from the minimap stays mouse-only for now.

### On-screen buttons for keyboard-only actions

These buttons appear on touch devices only, detected with `(pointer: coarse)` or once a touch has been seen. They're a small strip at the right edge, above the console:

- **Clear** — clears the selection, or cancels placing, an armed attack-move or an armed spy (what Esc does).
- **Home** — centres on your city (H).
- **Idle citizen** — selects the next idle citizen (.).

Every other shortcut already has a button. Step 2 moves this strip into the tablet layout.

### World Campaign map

It already takes taps and drags through pointer events. It gains two-finger pinch zoom.

### Testing

- **Gesture recogniser:** pure code in `src/game/touch.ts`, tested in node with made-up pointer times and positions. It turns pointer down, move and up events into intents: tap, double-tap, pan, pinch, box start, box move and box end.
- **Tap decision:** pure code that chooses between select, order, embark, rally, place or armed for a tap, from the selection and what is under the finger. Unit-tested for each row of the table above.
- **Desktop:** the mouse handlers aren't edited, and a test checks that the recogniser ignores mouse pointers.
- **Browser check:** a touch-emulated run in Chrome on the dev server: tap-select, tap-move, pinch, box, place a building, Clear.

## Left to the builder

- The exact look of the touch button strip, using existing HUD styles; step 2 redesigns it anyway.
- The pinch zoom's smoothing, using `camera.zoomAt` per move.
