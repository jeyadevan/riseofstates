# World Campaign: alliances and rescue operations. Design

Status: draft for approval, 2026-12-08. This is step 4 of the World Campaign build order.

**Build order**, as agreed and changed on 2026-12-08:
1. Farm types (done).
2. Rare resources (done).
3. Campaign core (done): rules, fought battles, screens and saves.
4. **Alliances and rescue operations (this document).**
5. Intelligence and overthrow: spies, overthrowing a power's rule, and the rest of diplomacy.

Incursion missions are dropped. The user removed them.

## Intent

The user wants the campaign to have missions that "help to conquer the place in the world". Rescue operations are the only kind. They gave two examples:

- "Protect the supply chain from ally for certain percentage from enemy."
- "Protect the general and soldiers from ally to reach the city safely."

Both are about helping an **ally**, and allies did not exist yet. The user chose to bring a simple form of alliance forward from step 5, and to build the rescue operations on it.

So step 4 does two things:

1. **Alliances.** You can make other powers your allies on the world map.
2. **Rescue operations.** You can ask an ally for help before an attack. Its convoy is ambushed on the way, and you protect it in a short battle. What gets through makes your next conquest stronger.

The campaign stays a war of conquest with one conqueror. Allies are a stage of that war, not the end of it.

## Goals

- **Propose an alliance** to another power on the world map. The AI accepts when an alliance suits it, and refuses otherwise.
- **Allies do not attack each other.**
- **You may break an alliance** on your turn, at a price in trust.
- **The final war:** when only you and your allies remain, every alliance ends and the final war begins. The last power standing wins, as before.
- **Ask an ally for help** from one of your border provinces. The ally sends either **supplies** (supply wagons) or **troops** (a general with soldiers). The convoy arrives next turn, and the enemy next door ambushes it.
- **A rescue is a battle.** It can be fought (20 minutes) or auto-resolved, like any battle with the player.
  - **Supply convoy:** you win if at least 60% of the wagons reach your city.
  - **Escort:** you win if the general reaches your city alive.
- **What gets through helps you conquer.**
  - Supplies strengthen the next attack from that province.
  - Arriving soldiers join your garrison, and the general goes on to lead your armies.

## Non-goals (later steps, or never)

- **Incursion missions.** The user removed them.
- **Alliances between AI powers.** AI powers ally only with the player in this step.
- **AI powers proposing alliances, or asking the player for help.** The player starts both. The user picked "you ask for help", and left "the ally asks you" for later, if wanted.
- **Spies, overthrow, intelligence, tribute, trade between powers, joint attacks, shared victory.** These belong to step 5, or are ruled out (shared victory).
- **Moving armies through an ally's land, or basing them there.**
- **Anything copied from the reference game:** its diplomacy screens, cards, tribute or names.

## Anti-goals

- **Rescues that turn into busywork.** Asking for help is always optional. A turn with no rescue is as fast as before. A rescue battle is short (20 minutes at most), and usually ends sooner.
- **Allies that make the war trivial.** At most two allies at once. Allies never fight your wars for you, beyond not attacking you.
- **An AI that accepts every proposal, or refuses every one.** Its reasons must be readable, and the panel says why it refused.
- **A last enemy who used to be your ally, appearing without warning.** The final war is announced in the turn report and on the map.

## Already decided with the user

| Topic | Decision |
|---|---|
| Missions | Rescue operations only. No incursion. |
| Allies | Brought forward from step 5, so that rescues can be about helping an ally. |
| Making allies | Made during play. You propose on the map, and the AI accepts when it makes sense for it. An alliance lasts until one side ends it. |
| Winning | One conqueror. When only you and your allies remain, every alliance ends and the final war begins. You may end an alliance yourself at any time, at a price. |
| Starting a rescue | You ask an ally for help (supplies or troops) for a coming attack. Its convoy sets out, the enemy ambushes it, and you get a Fight / Auto-resolve prompt. |
| The two rescues | The supply convoy wins if a set share of the wagons arrives (60%). The escort wins if the general reaches your city. Both last 20 minutes. |
| The payoff | Supplies make the next attack from that province stronger, and give it wagons and resources in a fought battle. Arriving soldiers join your garrison. The general stays and leads, appearing as the General unit in fought battles. |
| Losing a rescue | Whatever did not arrive is lost, and the escort's survivors come home. The ally is not upset. |
| Ages | Both rescues are open in any age. Supply wagons and the General normally appear from the Medieval age, but here they are gifts from an ally, not units you train. So they appear in any age: in rescue battles, and in fought attacks that draw on stores or a general. |

## Approaches

1. **Extend the campaign and the battle set-up we already have (chosen).**
   - Alliances, trust and convoys become campaign data and campaign commands, validated and saved like the rest.
   - A rescue is a third battle goal beside conquest and defence. It uses the same battle set-up, clock, saves, retreat, result and survivors.
2. **Hand-scripted mission maps, in the style of the dev demos.** These cannot cover a generated world, and they would duplicate the battle machinery.
3. **Auto-resolve-only rescues.** These lose the point of the user's examples, which is protecting the convoy yourself.

This was the one sensible way, and the user agreed to it.

## The design

### Alliances

- **Relations.** Every pair of powers is either at war or allied. Everyone starts at war.
  - Only the player can have allies in this step.
  - The player can have **at most two allies** at once (my call).
- **Proposing.** On your turn, select a province of another power, then **Propose an alliance**.
  - **One proposal per turn** (my call).
  - The answer comes at once. A refusal gives its reason in the panel, for example "Varn sees you as its greatest threat".
  - A power that refused will not be asked again for **3 turns** (my call).
- **When the AI accepts** (my call; the rules are readable, and the builder tunes the numbers). It accepts only if all of these hold:
  - you are not its strongest neighbour by army strength;
  - it borders at least one power whose total army is stronger than its own, other than you;
  - your trust is not broken (see below);
  - neither side is at its ally limit.
- **Being allies:**
  - Neither side may attack the other. The rules refuse such an attack, and the AI never picks an ally as a target.
  - Provinces, armies and Treasury stay separate.
  - An ally's AI otherwise plays as before. It does not count a border with you as a threat when it fortifies and recruits.
  - Allied provinces are marked on the map and in the panel.
- **Breaking an alliance.** On your turn, select an ally's province, then **Break the alliance**. You are at war again at once.
  - **The price (my call):** for **10 turns** no power will accept an alliance from you, and the panel says so.
  - The AI never breaks an alliance itself.
- **The final war.** At the start of any turn, if every living power is either you or your ally, and at least two powers live:
  - every alliance ends;
  - the turn report opens with "The last alliances end. The final war begins.";
  - the map's ally marks are gone.

  The last power standing wins, as before.
- **An eliminated ally** simply leaves the alliance.

### Asking for help

- **Where.** From one of your **border provinces** (one with an enemy neighbour), select it, then **Ask an ally for help**:
  - choose the ally (any of yours);
  - choose **Supplies** or **Troops**;
  - choose an **escort** from that province's ready units, with the same steppers as moving.
- **What it costs.** A request does not use your turn's attack. Each ally helps **at most once every 3 turns**. A turn here means a full round: yours and every AI power's.
  - **Only one convoy can be on the road at a time** (my call). This keeps to the campaign's single waiting battle, and stops rescues piling up.
  - The escort stays in the province's garrison and defends it if the province is attacked (my call). It cannot move or attack until the convoy is settled.
- **What the ally sends** (my call; the builder tunes the numbers):
  - **Supplies:** 6 supply wagons. They cost the ally nothing.
  - **Troops:** a general and up to 6 soldiers, taken from the ally's largest garrison by count. The soldiers are the kinds that garrison holds, but only kinds you can field in your own age (my call). They fight at your age, and join your garrison as your units.
    - An ally that would be left below a quarter of its garrison cap refuses, with its reason.
    - The general costs nothing.
- **The convoy is on the road for one turn.** At the start of your next turn it reaches the province:
  - **The ambush.** If that province has an enemy neighbour with a garrison, the neighbour with the strongest garrison ambushes. It does so with **40% of that garrison** (my call), rounded up by kind, and the units come out of that province's garrison. Then a prompt opens: **Fight** or **Auto-resolve**. This prompt follows the turn report.
  - **No ambush** (no enemy neighbour with troops left): the convoy arrives safely, with no battle, and the payoff applies at once.
- **A convoy that turns back** (my call). Before it arrives, the convoy is cancelled if:
  - the province falls;
  - the ally is eliminated;
  - or the alliance ends, whether you break it or the final war begins.

  When a convoy is cancelled, nothing arrives, the ally keeps its soldiers, and the escort is free again. You may break an alliance while that ally's convoy is on the road; doing so cancels the convoy. At the start of your turn, the final-war check comes first, then the convoy.
- **Saving.** A convoy on the road is part of the campaign, so it saves and loads like the rest.

### The rescue battle

- **The ground.** The province's battle seed, inland or coastal, as in Plan 2.
  - **Your city** (the province's city, sized by level, with no economy) stands at one end.
  - **The convoy and your escort** start together at the other end, about 70–90 tiles away by road.
  - **The enemy's ambush force** waits beside the route, in one or two groups, around its middle third.
  - The enemy has no city and no camp.
- **The sides.** Both sides are in their power's current age. The AI side plays at the campaign difficulty.
  - **You command:** the convoy's wagons, or the general and the ally's soldiers; and your escort.
  - **No economy:** no citizens, no stockpiles, no training. The battle is about the units on the field (my call: it keeps rescues short).
- **The goal and the clock.** 20 minutes, with a goal line in the HUD:
  - "Bring 4 of 6 wagons to Ostrava within 20:00", or
  - "Bring the general to Ostrava within 20:00".

  A unit arrives when it comes within **6 tiles** of your city's centre (my call). Arrived units stay arrived, even if they are killed later.
  - **Supply convoy:**
    - **You win** as soon as ⌈60% × wagons⌉ have arrived.
    - **You lose** as soon as too few wagons are left alive to reach that number, when the clock runs out, or if you retreat.
  - **Escort:**
    - **You win** as soon as the general arrives.
    - **You lose** if the general is killed, when the clock runs out, or if you retreat.
  - The ambush force being wiped out does not end the battle. The convoy must still arrive, but nothing is left to stop it.
- **The battle AI hunts the convoy (my call).**
  - The ambush force attacks the convoy's wagons or the general first, and the escort only when it is in the way or when nothing else is in reach.
  - It does not chase units that have already arrived.
- **After the battle:**
  - **Escort:** survivors go back to the province as its garrison, up to the province's cap.
  - **Ambush force:** survivors go back to the province they came from.
  - **Ally soldiers** who arrived alive join the province's garrison as **your units**.
  - **The general**, if he arrived alive, joins the province (see the payoff).
  - **Supplies:** the wagons that arrived become the province's **stores**, but only if the rescue was won.

### Auto-resolving a rescue

The odds work like an attack's, using the same strength sums:

- one side is the strength of your escort plus the convoy's soldiers;
- the other is the ambush force;
- there are no forts, and no capital bonus.

The winner is drawn at those odds, as now. Losses follow the existing auto-resolve rules. On a win, the convoy arrives whole. On a loss, nothing arrives, and the general dies.

### The payoff: stores and generals

- **Stores (supplies).** A province can hold stores, counted in wagons, at most 12 (my call). They are spent by the **next attack launched from that province**, win or lose.
  - **Auto-resolve:** +3% attack strength per wagon, so +18% for a full convoy of 6 (my call).
  - **Fought battle:** the attacker starts with that many supply wagons, and with its stockpiles raised by half.
- **The general (troops).**
  - **He is a campaign unit.** He is a new kind in armies that cannot be recruited.
  - **He moves and fights with armies** like any unit. He can be moved, attacked with, killed in battle, and lost when his province falls.
  - **His bonus:** an army with at least one general has +10% strength in auto-resolve. More than one adds nothing (my call).
  - **In fought battles** he appears as the game's General unit, whose battle power works as it does in any match.
  - **He counts towards the garrison cap.**

### Screens

All screens use Plan 3's campaign screen and dialogs.

- **The province panel:**
  - **On another power's province:** its relation (at war / your ally), then **Propose an alliance** or **Break the alliance**. A refusal shows its reason.
  - **On your border province:** **Ask an ally for help** opens a small form with the ally, Supplies or Troops, and the escort steppers. It shows the ally's cooldown, and any convoy already on the road.
  - **Stores and generals:** shown with the garrison.
- **The map:**
  - Allied powers' provinces get a distinct outline or mark. They keep their own colour.
  - A convoy on the road shows as a small wagon mark on its province.
- **The top bar:** your allies, as coloured names.
- **The turn report** also lists alliances formed, refused or broken, the final war, and convoys arriving safely.
- **The rescue prompt** shows:
  - the convoy (wagons, or the general and his soldiers);
  - your escort;
  - the ambush force and its ages;
  - the win condition;
  - your auto-resolve odds;
  - Fight and Auto-resolve.
- **The rescue result** shows how many wagons arrived (or the general's fate), each side's losses, and what the province gained.

### Saving

- **The campaign save goes to version 3.** It adds the relations, trust, ally cooldowns, convoys on the road, stores and generals.
- **Version 1 and 2 saves still load**, with no allies, convoys, stores or generals.
- **A rescue battle saves and resumes** like any campaign battle.

## Constraints

- **Determinism.** Every new rule is deterministic: the AI's answer to a proposal, the ambush, the auto-resolve. Any randomness comes from the campaign's own random state.
- **Normal matches play exactly as before.**
  - The rescue goal is gated on the battle set-up, like conquest and defence.
  - A recorded hash proves it, as in Plan 2.
- **Conquest and defence battles stay as they are.** They change only to accept a general and starting supply wagons from the campaign. Campaign battles place these units whatever the side's age. This lifts the age limit only for units placed at set-up. Training and the rules of normal matches keep it.
- **Tests.**
  - The campaign rules are plain TypeScript, tested with Vitest.
  - The rescue battle is tested by building its world from a set-up and checking what stands where, and how it ends.
- **Original names and look.** Project formatting; no Prettier defaults.

## Left to the builder

- The numbers the AI uses to accept or refuse, and the strength measures behind them.
- Convoy sizes, the ambush share, the stores bonus and the general's bonus. Tune them so that a rescue is worth doing, but not so much that every attack needs one.
- How the rescue map lays out the road, your city and the ambush groups.
- How the battle AI hunts the convoy.
- How allied provinces are marked on the map.
- How the work splits into plans. My proposal: Plan A is alliances, help requests and convoys on the campaign map (rules, AI, screens, saves). Plan B is the rescue battle (set-up, end rules, AI, payoff in battles, prompt and result).
