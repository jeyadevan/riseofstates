# Rise of Nations-style RTS — Build Plan

> Build spec for Claude Code. Self-contained: assumes no prior conversation.
> Source analysis: Rise of Nations (Big Huge Games, 2003).

---

## How to use this file

Drop this at the repo root. Then, in Claude Code:

```
Read rts-build-plan.md. Start at Phase 0. Work one phase at a time.
Do not begin a phase until the previous phase's acceptance criteria pass.
After each phase, run the full test suite and report what passed.
```

Every phase has acceptance criteria that are mechanically checkable. Do not
mark a phase complete on the strength of "it looks right" — run the tests.

---

## 0. Decisions already made

These are settled. Do not re-litigate them mid-build.

| Decision | Value |
|---|---|
| Platform | Browser, desktop-first (keyboard + mouse) |
| Language | TypeScript, `strict: true`, no `any` |
| Build tool | Vite |
| Rendering | Canvas 2D (not WebGL, not Phaser, not Pixi) |
| Simulation | Pure TypeScript, zero DOM/browser imports |
| UI shell | React, HUD only, never in the render loop |
| Tests | Vitest |
| Multiplayer | Out of scope — but the sim stays deterministic so it stays possible |
| Art | Coloured geometric primitives for v1. No sprite pipeline |

**Why Canvas 2D:** a few hundred units at 60 fps is well within its budget, and
it removes an entire class of shader/batching problems that have nothing to do
with whether the game is fun.

**Why a pure sim:** the simulation must be unit-testable without a browser and
must produce identical output from identical input. That single constraint buys
replays, deterministic tests, save/load, and a future multiplayer path.

---

## 1. Architecture

Three layers. Dependencies point one way only.

```
  React HUD  ──reads──▶  snapshot (10 Hz)  ◀──writes──  Simulation
       │                                                     ▲
       └──────────── intents (commands) ─────────────────────┘

  Canvas renderer ──reads──▶ sim state (60 Hz, interpolated)
```

- **Simulation** (`src/sim/`) — pure functions and plain data. No `window`,
  no `document`, no `Date.now()`, no `Math.random()`. Imports nothing from
  `render/` or `ui/`.
- **Renderer** (`src/render/`) — reads sim state, draws. Never mutates sim state.
- **UI** (`src/ui/`) — React. Subscribes to a throttled snapshot. Dispatches
  intents. Never reads the sim directly in a render pass.

### The loop

- Fixed timestep: **20 ticks/second** (50 ms). All game logic advances here.
- Render at display refresh, interpolating entity positions between the last
  two sim states.
- Accumulator pattern. Cap catch-up at 5 ticks per frame to avoid a spiral of
  death after a tab is backgrounded.

### Determinism rules

- Seeded PRNG (`mulberry32` or similar) in `src/sim/rng.ts`. The sim takes the
  RNG as a parameter; it never reaches for a global.
- No floating-point accumulation of positions across ticks where an integer
  would do. Store sub-tile positions as fixed-point if drift appears.
- Entity iteration order is always by ascending entity id, never by `Map`
  insertion order or object key order.

### Commands, not mutations

The UI never mutates sim state. It pushes `Command` objects into a queue that
the next tick drains. This is what makes replays and tests trivial.

```ts
type Command =
  | { kind: 'move'; units: EntityId[]; to: Vec2 }
  | { kind: 'attack'; units: EntityId[]; target: EntityId }
  | { kind: 'build'; worker: EntityId; building: BuildingKind; at: TilePos }
  | { kind: 'train'; building: EntityId; unit: UnitKind }
  | { kind: 'research'; track: TrackKind }
  | { kind: 'advanceAge' };
```

---

## 2. Project layout

```
src/
  sim/
    rng.ts              # seeded PRNG
    types.ts            # EntityId, Vec2, TilePos, PlayerId
    world.ts            # World state container
    tick.ts             # the one function that advances the world
    commands.ts         # Command types + queue drain
    map/
      generate.ts       # deterministic map gen from a seed
      tiles.ts          # terrain, resource nodes
      spatial.ts        # uniform grid spatial index
    economy/
      resources.ts      # the six-ish resources
      gather.ts         # worker assignment + rates
      commerce.ts       # THE CAP. see §3.2
    territory/
      borders.ts        # per-tile ownership from city radii
      attrition.ts
    tech/
      tracks.ts         # the four research tracks
      ages.ts           # age gate + costs
    units/
      kinds.ts          # stat table
      combat.ts         # counter matrix, damage resolution
      movement.ts       # steering + collision
      pathfinding.ts    # flow fields + A*
    buildings/
      kinds.ts
      cities.ts         # tiers, capture state
      placement.ts      # territory restriction
    victory.ts
    ai/
      brain.ts          # opponent
  render/
    canvas.ts
    camera.ts
    layers/             # terrain, borders, entities, overlays
  ui/
    App.tsx
    ResourceBar.tsx
    SelectionPanel.tsx
    ResearchPanel.tsx
  main.ts
tests/
```

---

## 3. Design spec

The numbers below are the design. Implement them exactly; tune later.

### 3.1 Map and tiles

- Grid: **128 × 128 tiles**, 32 px per tile at zoom 1.
- Terrain kinds: `grass`, `forest`, `hills`, `mountain`, `water`.
  `mountain` and `water` are impassable to land units.
- Resource nodes sit on tiles: `forest` yields timber, `hills` yields metal,
  `grass` supports farms. Nodes **never deplete** — this is deliberate.
- Map generation is deterministic from a seed. Same seed, same map, always.
- Two starting positions for v1, placed symmetrically.

### 3.2 Resources and the commerce limit

**This is the signature mechanic. Get it right first.**

Four resources for v1:

| Resource | Gathered by | Buys |
|---|---|---|
| Food | Farms near a city | Citizens, military units, age advance |
| Timber | Woodcutter's camp adjacent to forest | Buildings, basic infantry |
| Metal | Mine adjacent to hills | Advanced units, upgrades |
| Knowledge | Library and university (scholars) | All research, age advance |

Rules:

- Supply is **infinite**. Nodes never run out.
- Each assigned worker contributes a **gather rate** (units/minute).
- The sum of rates for a resource is clamped by that player's
  **commerce limit** for that resource. Overflow is **discarded, not banked**.
- Knowledge has its own separate cap, not governed by Commerce research.
- Starting commerce limit: **100/min** per resource.
  Each Commerce research level: **+100**. Maximum **500**.
- Resources accrue every tick: `stored += min(rawRate, cap) * dt`.

```ts
// sim/economy/commerce.ts
export function effectiveRate(rawRate: number, cap: number): number {
  return Math.min(rawRate, cap);
}
```

The UI **must** surface both numbers (`rate / cap`) in the resource bar. A
player who cannot see the cap cannot play around it, and the whole design
collapses into Age of Empires.

### 3.3 Cities and borders

- A city projects a **border radius** in tiles. Every tile within radius of any
  of your cities is your territory.
- **You may only place buildings on tiles you own.** This is enforced in
  `buildings/placement.ts` and is non-negotiable.
- Starting border radius: **12 tiles**. Each Civics level: **+2**.
- Starting city limit: **2**. Each Civics level: **+1**. Maximum **6**.
- Border tiles are recomputed only when a city is founded, captured, destroyed,
  or when Civics advances — never per tick.

City tiers (automatic, not built):

| Tier | Trigger | HP | Border radius | Garrison |
|---|---|---|---|---|
| Small | Founded | 1500 | 12 (+Civics) | 8 |
| Large | ≥ 5 distinct building kinds inside its radius | 2500 | +4 | 15 |

### 3.4 The Library and ages

Four research tracks, **four levels each**.

| Track | Each level grants |
|---|---|
| Military | +25 population limit (start 50, max 150); unlocks the age's units |
| Commerce | +100 commerce limit on every capped resource |
| Civics | +1 city limit, +2 border radius |
| Science | −15% cost on all research, compounding multiplicatively |

Four ages:

| Age | Techs required | Cost | Unlocks |
|---|---|---|---|
| Ancient | — | start | Light infantry, ranged infantry, basic economy |
| Classical | any 2 | 250 food | Metal, knowledge, heavy infantry, cavalry, siege, **attrition** |
| Medieval | 6 total | 400 food, 400 knowledge | Supply wagons, Large City upgrade, forts |
| Gunpowder | 12 total | 800 food, 1200 knowledge | Gunpowder unit tier, cannons |

**Age gate:** to advance to age *N*, every track must be at level ≥ *N−1*, and
at least two tracks must be at level ≥ *N*. This is what stops a single-track
rush and forces broad development.

**Catch-up discount:** if a non-allied opponent has already reached the next
age, the advance costs **20% less knowledge and 10% less of other resources**.
If an opponent is two or more ages ahead, those double to **40% / 20%**.
Implement this — it is ten lines and it keeps matches alive.

### 3.5 Units and combat

Five roles. Each upgrades in place across ages — a hoplite *becomes* a
legionary. Same entity role, better stats and a new name. **The counter table
never changes across ages**, which is what lets one set of tactics span the
whole game.

| Role | Beats | Beaten by | Notes |
|---|---|---|---|
| Light infantry | — | everything | Cheap, fast, scouts, claims land |
| Heavy infantry | Cavalry | Ranged infantry | The line holder |
| Ranged infantry | Heavy infantry | Cavalry | Glass |
| Cavalry | Ranged infantry, Siege | Heavy infantry | Fast, flanks, raids workers |
| Siege | Buildings, Cities | Everything else | Helpless alone; must be escorted |

- Counter multiplier: **×1.5** damage against what you beat, **×0.67** against
  what beats you, ×1.0 otherwise.
- Siege deals **×4** to buildings and cities, **×0.3** to units.
- **Anti-focus-fire:** a unit's damage is multiplied by `1 / (1 + 0.25 * (n-1))`
  where `n` is the number of friendly units currently attacking the same target.
  This is why RoN armies spread out naturally instead of forming a death ball.
  It is cheap to implement and it changes the whole feel of combat.
- Costs are roughly equal in total but differ in **mix** — heavy infantry leans
  metal, ranged leans timber. This ties army composition back to which commerce
  caps you have raised.

### 3.6 Attrition and supply

Unlocks in the Classical Age.

- Any unit standing on a tile owned by a hostile player takes
  **2 HP/second**.
- Negated entirely if a friendly **supply wagon** (Medieval) or **general** is
  within **8 tiles**.
- Attrition never kills below 20% HP — it cripples an invasion, it does not
  silently delete armies while the player is looking elsewhere.

This single mechanic is what makes borders worth having and makes turtling a
legitimate strategy. Do not cut it.

### 3.7 City capture

**Cities cannot be destroyed.**

1. Damage reduces city HP. At 0 HP the city becomes `reduced`.
2. A reduced city is captured when the attacker has **≥ 3 military units**
   inside its radius, with **no defending military units present**, continuously
   for **10 seconds**.
3. On capture, the city and **every building inside its radius** change owner,
   intact. Borders recompute.

The consequence is that war transfers economies rather than deleting them, so
attacking a developed enemy is worth the logistics cost, and losing a city is
survivable.

### 3.8 Victory

Two conditions for v1, both active:

- **Conquest** — a player with no cities and no citizens is eliminated. Last
  player standing wins.
- **Territorial** — hold **≥ 70%** of all land tiles continuously for
  **3 minutes**. A visible countdown appears for all players when it starts.

### 3.9 Nations

Three, each bending exactly one core rule. No stat nudges.

| Nation | Power |
|---|---|
| Traders | +1 to every gather rate for each 20 resources held above the starting amount, up to +50 above the commerce limit |
| Builders | Border radius +4; cities reach Large tier at 4 building kinds instead of 5 |
| Legion | Military research costs 25% less; captured cities keep full HP instead of 50% |

---

## 4. Engineering rules

- **TDD for the simulation.** Write the failing test first. The sim is pure, so
  there is no excuse. The renderer and HUD may be tested by hand.
- `strict: true`. No `any`. No non-null assertions without a comment saying why.
- The sim never imports from `render/` or `ui/`. Enforce with an ESLint
  `no-restricted-imports` rule in Phase 0, not by discipline.
- No allocations in the hot path. Reuse vectors; pool projectiles.
- Entity storage: structure-of-arrays or a plain `Map<EntityId, Entity>` — pick
  one in Phase 2 and stay with it.
- Every magic number from §3 lives in a single `src/sim/config.ts`, never
  inline. Tuning must be a one-file edit.
- Commit per phase, with the acceptance criteria in the message.

---

## 5. Phases

Work them in order. Each one ends in something runnable.

### Phase 0 — Scaffold and loop
**Build:** Vite + TS + Vitest. Fixed-timestep loop with accumulator. Canvas
mounted, camera with pan (drag / arrow keys) and zoom (wheel, clamped 0.5–2.0).
FPS and TPS counters. ESLint import boundary rule.
**Accept:** Loop holds 20.0 ± 0.1 TPS over 60 s. Backgrounding the tab for 10 s
and returning does not fast-forward more than 5 ticks. Camera pans and zooms.
A test asserts the sim package imports nothing from `render/` or `ui/`.

### Phase 1 — Map
**Build:** Deterministic map generation from a seed. Terrain, resource nodes,
passability. Tile renderer. Uniform-grid spatial index.
**Accept:** The same seed produces a byte-identical map across 100 runs.
128×128 renders at 60 fps. Spatial query "entities within radius r" is O(r²),
verified by a benchmark test, not by inspection.

### Phase 2 — Entities, selection, movement
**Build:** Entity store. Box-select and click-select. Right-click move orders.
Flow-field pathfinding for group moves, A* for single units. Steering with
local separation so units do not stack.
**Accept:** 200 units ordered to one point arrive without overlapping and
without any unit stuck against terrain. Pathfinding a 128-tile route completes
in under 2 ms. Determinism test: same seed + same command log = identical final
positions.

### Phase 3 — Economy and the commerce limit
**Build:** Citizens. Farms, woodcutter's camps, mines, library. Worker
assignment and gather rates. `commerce.ts`. Resource bar showing `rate / cap`.
**Accept:** Unit tests on `effectiveRate` covering under, at, and over cap.
Adding workers beyond the cap provably does not raise income. The HUD shows
both numbers.

### Phase 4 — Cities, borders, placement
**Build:** Found a city. Border computation from city radii. Border rendering
(a filled tint plus an outline). Placement rejection outside territory. City
tier upgrade.
**Accept:** Founding a second city visibly expands the border. Attempting to
place a building outside territory is rejected with a reason in the HUD.
Placing five distinct building kinds in a city's radius upgrades it to Large.
Border recompute does not run per tick — asserted by a spy in a test.

### Phase 5 — Library, tracks, ages
**Build:** Four tracks, four levels. Research costs with Science discount.
Age gate per §3.4. Catch-up discount. Research panel.
**Accept:** Tests prove the age gate rejects a single-track rush and accepts a
valid broad spread. Science level 2 reduces a known research cost by exactly
27.75% (0.85²). The catch-up discount applies at the right thresholds.

### Phase 6 — Units and combat
**Build:** Five roles. Stat table per age. Counter matrix. Damage resolution
with anti-focus-fire. Training queues. Population limit from Military research.
**Accept:** A table test covers every pair in the counter matrix. Ten units
attacking one target deal provably less than ten times a single unit's damage.
Population limit blocks training at the cap.

### Phase 7 — Attrition and supply
**Build:** Per-tile ownership lookup. Attrition damage. Supply wagon and
general, with a visible supply radius overlay.
**Accept:** A unit parked in enemy territory loses HP at 2/s and stops at 20%.
The same unit within 8 tiles of a supply wagon takes none. The overlay renders.

### Phase 8 — City capture
**Build:** Reduced state. Capture timer with the occupancy and contest rules.
Ownership transfer of the city and every building in its radius. Border
recompute on capture.
**Accept:** Reducing then holding a city for 10 s transfers it with its
buildings. A single defending unit entering the radius resets the timer.
Capturing visibly moves the border.

### Phase 9 — Victory
**Build:** Elimination check. Territory percentage with a 3-minute hold timer
and a visible countdown. Game-over screen.
**Accept:** Both conditions trigger correctly in a scripted test. The countdown
resets when territory drops below 70%.

### Phase 10 — AI opponent
**Build:** A behaviour-tree or state-machine opponent that: expands to the city
limit, keeps workers on the lowest-rate resource, researches toward the age
gate, builds a counter-aware army composition, and attacks when it has a
material advantage. Three difficulty levels differing in decision interval and
economic handicap — **not** in cheated resources.
**Accept:** The AI reaches the Medieval Age unassisted in under 15 minutes.
It survives 10 minutes against a passive human. It never issues an illegal
command (checked by running it against the same command validator the UI uses).

### Phase 11 — Nations and polish
**Build:** The three nations. Selection panel, build menus, hotkeys, minimap.
Save/load via serialising the world plus the command log.
**Accept:** Each national power is covered by a test. A save reloaded produces
an identical world hash.

---

## 6. Out of scope for v1

Do not build these, and do not leave hooks for them beyond keeping the sim
deterministic and pure:

Naval and air domains · spies and espionage · wonders · nuclear weapons ·
a Risk-style meta-campaign · multiplayer and netcode · diplomacy and
alliances · sprite-based art · sound · the remaining four ages of the
original · wealth, oil, and caravans.

Each one is a reasonable v2. None of them is needed to find out whether the
core loop is fun.

---

## 7. Questions for the human

Answer these when they come up; do not guess and do not block on them.

1. Match length target. The spec above is tuned for roughly 25–40 minutes.
2. Whether the HUD should follow an existing design system or be built fresh.
3. Whether to keep the sim serialisable for replays beyond save/load.

---

## Appendix — the five rules this game is built on

If a later decision conflicts with one of these, the rule wins.

1. **The cap, not the supply, is the constraint.** Resources are infinite;
   gather *rate* is capped and raised only by research.
2. **Cities project borders, and you build only inside them.** Expansion is a
   precondition, not a reward.
3. **Enemy territory hurts.** Attrition makes defence passive and offence a
   logistics problem.
4. **Four tracks gate every age.** No single-track rush reaches the end.
5. **Cities are captured, never destroyed.** War moves economies instead of
   deleting them.
