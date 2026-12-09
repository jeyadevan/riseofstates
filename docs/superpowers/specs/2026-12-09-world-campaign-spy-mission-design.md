# World Campaign: spy missions and overthrow (design)

Build order of the World Campaign:

1. Farm types (done).
2. Rare resources (done).
3. Campaign core (done): rules, fought battles, screens and saves.
4. Alliances and rescue operations (done).
5. **Spy missions and overthrow (this document).**

The rest of what earlier designs set aside for step 5 stays out for now (see Non-goals).

## Intent

The user wants a second way to conquer: by cunning instead of by siege. In their words, a spy "can convert the enemy unit by bribe, sabotage the building. It's like surviving and convert the enemy soldiers and attack them. Sabotage their building by placing bomb for explode."

The order is fixed by the user: **the spy mission comes first, and winning it leads to the overthrow.** The mission is the fighting. The overthrow is what it wins: the province's rulers are thrown out and it becomes the player's.

So step 5 adds:

1. **The spy mission.** A battle launched from the world map against an enemy province. The player's spy works behind the lines: turns enemy soldiers, plants bombs that explode, wears the city down, and captures it with the soldiers it turned.
2. **The overthrow.** A won spy mission makes the province the player's, with the turned soldiers as its garrison.

## Decisions the user made

| Topic | Decision |
|---|---|
| What step 5 holds | Only the spy mission and the overthrow. No tribute, trade, joint attacks, AI proposals or hidden garrisons for now. |
| Mission vs overthrow | The spy mission is a battle. Winning it leads to the overthrow. |
| What overthrow does | The province joins the player (option 1 of three offered). Its rulers are thrown out; no siege. |
| The mission's goal | Sabotage the city and capture it. |
| A spy who dies | The player can make another. |
| Spy resources | Unlimited: turning a soldier and planting a bomb cost nothing. |
| Where these rules apply | Only in a spy mission. Normal matches and other campaign battles keep today's bribe (for metal) and sabotage (the building stops working for a while). |
| Who runs spy missions | Only the player. AI powers never send spies at the player. (Proposed by the builder; the user did not object.) |

## Approaches

**What the overthrow does.** Three were offered to the user:
1. **The province joins the player.** The user picked this one.
   - It is the strongest payoff and the simplest to follow.
   - It needs limits (price, the turn's attack, no capitals), so it doesn't turn into a free province.
2. **The province breaks free and becomes neutral.** Not picked.
   - It weakens an enemy without giving the player land.
   - It would add a new kind of province to the map.
3. **A whole power falls when its capital is overthrown.** Not picked.
   - Dramatic, but hard to balance.
   - It could end a rival in one mission.

**How the mission is built.** There was one sensible way, agreed with the user:
- **Chosen: a fourth campaign battle goal beside conquest, defence and rescue.** It reuses their clock, saves, retreat, prompt, result card and settle path.
- **Not chosen: a separate game mode for missions.** It would rebuild all of that for no gain.
- **Not chosen: a mission settled only by numbers.** It would drop the fighting the user described: surviving, turning soldiers, blowing things up.

## Goals

- From an enemy province's panel on the world map, the player can **Send a spy**.
- The spy mission gets the same **Fight / Auto-resolve** prompt as any battle.
- **Fought:** a battle of at most 20 minutes in the enemy's province. The player starts with five spies and a hideout, and wins by capturing the city.
- **Auto-resolved:** a chance shown on the prompt, and a result in the same shape as a fought one.
- **A win overthrows the province's rule:** the province becomes the player's, its garrison is the soldiers the spy turned who are still standing, and its forts are those the bombs spared.
- **A loss** costs the price paid. The defender loses the soldiers that were turned or killed, and the province is on alert for a few turns.
- Saves work mid-mission and between turns, as for every battle. Old campaign saves load.

## Non-goals (later steps, or never)

- **AI spy missions.** AI powers never send spies, at the player or at each other.
- **Intelligence.** Enemy garrisons stay fully visible on the world map. Hiding them until a spy looks is a possible later step.
- **The rest of diplomacy:** tribute, trade between powers, joint attacks, AI powers proposing alliances or asking the player for help.
- **Overthrowing a capital, or a whole power at once.**
- **Spies as pieces on the world map.** A spy exists only inside a mission.
- **Bombs, free bribes or the hideout in normal matches or in conquest, defence or rescue battles.**
- **Anything copied from the reference game:** its spy cards, screens, names or rules.

## Anti-goals

- **Overthrow as a free province.** It must cost something real: the price, the player's one attack for the turn, a battle that can be lost, and no capitals.
- **A mission one spy wins in seconds.** Unlimited resources do not mean no limits. A spy still rests after each act, and new spies take the normal training time (the user's call, 2026-12-09: five at the start, more on demand).
- **A mission with no way to lose.** The clock, a retreat, or the loss of the hideout with no spy alive ends it in defeat.
- **Spy rules leaking into normal matches.** A normal match must play exactly as before (the recorded hash holds).

## On the world map

### Sending a spy

On an enemy province's panel, beside the attack controls:

```
 Ostrava   Naisavia
 12 soldiers, 2 forts
 [Send a spy  (120)]
 Your one attack this turn. A won mission makes Ostrava yours.
```

- **Who can be targeted:** a province that:
  - belongs to another power that is not the player's ally;
  - is next to one of the player's provinces, over land or a sea lane;
  - is not a capital (level 3);
  - is not on alert.
- **The cost:**
  - `SPY_MISSION_PRICE = 120` from the treasury (builder's call: about four basic soldiers);
  - the player's one attack for the turn. A turn with a spy mission has no attack, and the reverse.
- **No army leaves the player's provinces.** The spy is not taken from any garrison.
- **When refused,** the panel says why: "You have already attacked this turn", "A capital cannot be overthrown", "Ostrava is on alert for 3 more turns", "You need 120 in the treasury".
- Sending a spy makes a pending battle at once. The prompt opens as it does for an attack.

### The prompt

```
 Spy mission in Ostrava
 Sabotage Ostrava and capture it within 20:00.

 Naisavia                       You
 Defending, Classical Age,      Five spies and a hideout
 2 forts                        Turned soldiers become yours
 12 Hoplites ...

 Your chance by auto-resolve: 25%
 [Fight]  [Auto-resolve]
```

### Auto-resolve

- **The chance to win** (builder's call, readable and capped):
  - `0.75 − 0.025 × garrison size − 0.10 × forts`;
  - kept between 0.10 and 0.75.
  - A capital can't be targeted, so the level doesn't enter.
- **On a win:**
  - the province becomes the player's;
  - its garrison is ⌈40%⌉ of the old garrison, by kind;
  - it keeps one fort fewer (never below 0).
- **On a loss:**
  - the defender keeps 80% of its garrison, by kind, rounded down;
  - the forts are unchanged;
  - the province goes on alert.

### The overthrow (a won mission, fought or auto-resolved)

- The province's owner becomes the player.
- **Its garrison** is the soldiers that were turned and still stand, capped to the province's limit. Any of the player's units that don't fit are lost.
- **Its forts** are the forts still standing in the battle, counted as for any fought battle.
- Its stores are emptied. It counts as conquered this turn, as a conquest does today: the whole garrison is fresh, so it can't move until the player's next turn.
- The old owner's other provinces are untouched. A capital can never be overthrown, so the old owner is never eliminated by an overthrow.
- **The log and the result card read:** "Your spy overthrew Naisavia's rule in Ostrava."

### A lost mission

- The province stays the defender's.
- Its garrison is the defender's soldiers still standing, and still theirs, at the end. Soldiers that were turned or killed are gone.
- Its forts are those still standing.
- **Alert:** `ALERT_TURNS = 3`. The province can't be targeted by a spy mission again for the three player turns after the one the spy was caught in (the user's call, 2026-12-09); the next turn reads "on alert for 3 more turns".
- **The log reads:** "Naisavia caught your spy in Ostrava."

## The spy mission battle

A fourth battle goal, `spy`, beside conquest, defence and rescue. It reuses their clock, saves, retreat and result path.

### The field

- **The defender:** the enemy's province as in a conquest battle. This is the same set-up the code uses when the player attacks:
  - its city at the defender's start (never a capital, so never promoted);
  - its economy (farms, citizens, and the rare site with its camp when the province has one);
  - its forts;
  - its whole garrison around the city;
  - `battleStock` stockpiles, so it can still train.
- **The player:**
  - **a hideout** at the player's start. It is a fort building owned by the player: the existing fort art, which can train spies;
  - **five spies** beside it (`SPY_MISSION_SPIES = 5`);
  - **no soldiers**, no citizens, no stockpiles.
- **The clock:** 20 minutes (`BATTLE_LIMIT.spy = 1200`).
- **The ground:** the province's seed, inland or coastal, as for any battle of that province.
- **Ages:** both sides at their power's age with research at that level, as in any battle. The spy and the hideout's spy training work in any age.

### What the spy can do here

These rules hold only when `world.battle.goal === 'spy'`.

- **Turning a soldier (bribe):**
  - It costs nothing.
  - Otherwise as today: an enemy soldier on land, seen, not inside a city.
  - The soldier becomes the player's and stands idle.
- **Planting a bomb (sabotage):**
  - It costs nothing.
  - The spy plants a charge at an enemy building. After `BOMB_FUSE = 8` seconds it explodes.
  - **A city or a fort** loses `BOMB_DAMAGE = 40%` of its full hit points. A city brought to 0 is reduced and can then be captured as in any battle.
  - **Any other building** is destroyed.
  - The charge stays put if the spy moves on or dies. It can't be removed. Each charge shows on the building with a small countdown, to both sides.
  - Wonders can't be bombed, as they can't be sabotaged today.
- **The spy's rest:**
  - After each act the spy rests `SPY_MISSION_COOLDOWN = 30` seconds. That's half of the normal 60, so a 20-minute mission holds enough acts.
  - After acting it is seen by the enemy for a while (`SPY_REVEAL_SECONDS`), as today.
- **Hidden as today:** the enemy sees the spy only near its cities, forts, scouts or spies, or for a while after the spy acts.
- **These rules are the player's only.** In a spy mission the defender trains no spies and sends none (builder's call). The mission is about the player's spy, and a free counter-bribe or a bomb on the hideout would undo it.

### The hideout

- It trains **spies only**: free, in the normal training time, **as many as the player wants** (the usual queue limit of 5 and the population limit apply).
- It has a fort's hit points and shoots as a fort does.
- The defender's AI may find and attack it (see below).

### Turned soldiers

- They are the player's army: the player commands them as any units.
- **No attrition for the player in a spy mission** (builder's call). The player has no city and so no territory, and today's attrition would wear the turned soldiers and the spy down to a fifth of their hit points within a minute from the Classical Age on. That would make the mission unwinnable. The defender's units keep today's rules.
- They can attack the enemy, hold the reduced city to capture it, and guard the hideout.
- The player can't train soldiers in the mission: no stockpiles and no barracks.

### The end

Checked each tick:

1. **Won (`'taken'`):** the defender's city belongs to the player. It is captured by the existing capture rule: reduced, then held by enough of the player's soldiers with no defender near.
2. **Lost (`'exposed'`):** the hideout is destroyed or taken while the player has no spy alive. Any spy alive with the hideout gone plays on, but none can be added.
3. **Lost (`'held'`):** the clock runs out.
4. **Lost (`'retreat'`):** the player retreats, as in any battle.

**These are not checks in a spy mission:**
- the conquest battle's "attacker without a single soldier" (`'routed'`): the player starts with none;
- the "camp taken" check, which the hideout check replaces.

### The defender's AI in a spy mission

- **It defends as in a conquest battle:** it stays near its city and fights what comes within reach. This is the existing defender branch of the battle AI.
- **It keeps its economy running** and trains soldiers as in any battle.
- **It strikes the hideout once it has seen it** (builder's call):
  - The first time the hideout is seen by any defender unit or building, the AI sends a third of its soldiers at that moment (rounded up) to attack it. The rest stays to guard the city.
  - It sends another strike only when every unit of the last one is gone: dead, or turned by the spy. So at most one strike is on its way at a time, and the city never empties.
  - The strike's ids and the tick the hideout was first seen are kept in the AI's saved state.
- It never issues a refused command, and its turn never throws without a camp of its own to rally to.

### On screen

- **The HUD goal:**
  - "Capture Ostrava within 20:00";
  - with a progress line: "3 soldiers turned · 2 bombs set off". The builder may reword it without the middle dot.
  - When the city is reduced: "Ostrava's defences are down: hold the city".
- **The selection panel:** the spy's buttons read **Turn soldier** and **Plant a bomb**, with no metal cost shown.
- **End texts, from the player's side:**
  - won: `You overthrew Naisavia's rule in Ostrava.`
  - exposed: `Your hideout is lost and no spy is left.`
  - held: `Ostrava still stands. Time ran out.`
  - retreat: the existing retreat text.
- **A dev entry for checking by eye:** `?battle=<seed>&spy`.

## How it is built (for the builder)

- **`src/sim/battle.ts`:**
  - Add the `'spy'` goal and `BATTLE_LIMIT.spy = 1200`.
  - The spy set-up reuses the defender's half of `createBattle` (city, forts, economy, rare site, citizens, garrison). In place of the attacker's camp, it places the hideout fort and five spies, with zero stockpiles for the player.
  - `BattleState.camp` holds the hideout. `updateBattle` gets the spy end rules above.
  - Victory reasons gain `'exposed'`.
- **`src/sim/units/agents.ts`:** in a spy mission, the bribe is free and sabotage plants a bomb.
  - A bomb is a small record in world state (`world.bombs: { building, owner, at }[]`), saved with the world and ticked in id order.
  - The spy rests `SPY_MISSION_COOLDOWN`.
  - Normal matches are untouched.
- **Training:** in a spy mission the hideout fort trains spies free, with no age check, as many as the queue and population allow. Nothing else trains there.
- **`src/sim/ai/brain.ts`:** the defender's hideout strike, as described above.
- **`src/campaign`:**
  - A rules command `spy { to }` (validation as in "Who can be targeted") makes a `PendingBattle` with `kind: 'spy'`. The player is the attacker and `army` is empty.
  - `Province.alertUntil` (a round number, 0 for none) is added, with a save upgrade to the next version.
  - `odds` and `autoResolve` get the spy branch above.
  - `applyBattleResult` gets the overthrow and the lost-mission rules.
  - `fought.ts` sets up and reads back the spy battle. The result's attacker survivors are every soldier the player holds at the end.
  - `SPY_MISSION_PRICE`, `ALERT_TURNS` and the auto-resolve numbers live in `src/campaign/config.ts`. `BOMB_FUSE`, `BOMB_DAMAGE` and `SPY_MISSION_COOLDOWN` live in `src/sim/config.ts`.
- **UI:**
  - the panel's Send a spy button and its refusals;
  - the prompt's spy layout;
  - the result card's overthrow line;
  - the HUD goal, progress and end texts;
  - the bomb countdown on buildings.

## What's left to the builder

- The exact wording of refusals and the progress line, within the texts above.
- How the bomb and its countdown look: original art in the game's existing style.
- The tuning numbers marked as the builder's call. Change them only with a reason recorded in the plan.

## Constraints

- **Normal matches play exactly as before.** The recorded hash `e4bd53c1` holds, and conquest, defence and rescue battles set up and end as before.
- **Deterministic:** every new rule runs in a fixed order, with no wall-clock time and no unordered iteration.
- **Original names, art and rules only.**
- **Code conventions:** never run Prettier with defaults (single quotes, 160 columns). The files in `src` and `tests` are LF. No commits unless the user asks.

## Change after build (2026-12-09, the user's call): the spy unseen

In a spy mission only (normal matches unchanged):

- The player's spy turns a soldier from up to **6 tiles** away (`SPY_MISSION_REACH`), where it stands. A bomb is still planted at the building's wall.
- Only an enemy soldier, scout or spy within **4 tiles** (`SPY_MISSION_SIGHT`) sees the player's spy. The city and forts never see it, so they never shoot it.
- Turning a soldier or planting a bomb no longer reveals the spy.

## Change after build (2026-12-09, the user's call): no self-healing

In every match, not only spy missions: a city no longer heals on its own (it used to regain 4 HP/s with no enemy near, and a reduced city rebuilt itself). Only citizens repairing it restore it. A reduced city stands again once repaired to a quarter of its hit points with no enemy near. So a bomb's damage stays until the defender repairs it.

## Change after build (2026-12-09, the user's call): supply wagons heal

In every match: a supply wagon heals its own side's hurt land units inside its supply circle (`SUPPLY_RADIUS`, 8 tiles) by 2% of their full HP a second (`WAGON_HEAL_RATE`), up to full, even in a fight. Wagons do not stack, a wagon does not heal itself (another wagon may), generals supply but do not heal, and ships and aircraft do not heal.

## Change after build (2026-12-09, the user's call): an easier spy mission

The user found the mission too hard: the defender rebuilt a destroyed barracks at once, and a turned soldier standing in its old group was cut down straight away. Spy missions only:

- The spy turns any enemy unit on land: citizens, supply wagons, scouts, generals and soldiers (not ships, aircraft or missiles). Only soldiers count towards the soldiers turned. Outside a mission a bribe still takes only soldiers.
- The defender repairs damaged buildings but never puts up a new one, so a destroyed barracks stays gone.
- A turned unit goes unnoticed by its old side for **20 s** (`TURNED_UNNOTICED_SECONDS`), unless it strikes first, and it walks back to the hideout on its own in that time. Its old side's soldiers, buildings and AI do not see it.
- The spy rests **15 s** after acting (`SPY_MISSION_COOLDOWN`, was 30).

Unchanged: the 20:00 clock, the 5 starting spies and the auto-resolve odds.
