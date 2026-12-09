# World Campaign: enemy spies (design)

Status: approved 2026-12-09. Step 7 of the World Campaign build order.

Build order of the World Campaign:

1. Farm types (done).
2. Rare resources (done).
3. Campaign core (done): rules, fought battles, screens and saves.
4. Alliances and rescue operations (done).
5. Spy missions and overthrow (done).
6. Hidden enemy strength (done).
7. **Enemy spies (this document).**

## Intent

Today only the player sends spies, so spying is something the player does and never has to fear. The user picked enemy spies as step 7: AI powers send spy missions against the player's provinces. A thinly held province is then at risk from cunning as well as from siege, and the player has a reason to keep soldiers and forts in quiet provinces.

The user chose how the player defends (option A): **like any attack on them, Fight or Auto-resolve.** A fought defence is the spy mission with the sides swapped. The AI runs the spies and the hideout. The player holds the province, and can find the spies only with soldiers close by.

## Goals

- AI powers send spy missions against the player's provinces, using the turn's one attack, as the player does.
- The player gets the battle prompt for it, with Fight and Auto-resolve, as for any attack on them.
- In a fought defence the AI plays the spy side well enough to win against a careless defender: it bombs buildings, turns soldiers and takes the city.
- The outcome works like the player's own missions, with the sides swapped. A won mission hands the province to the AI with the soldiers it turned. A caught spy puts the province on alert.

## Non-goals (later, or never)

- **AI powers spying on each other.** Only the player is a target. This also keeps the all-AI balance runs as they are.
- **Overthrowing a capital.** As for the player, a capital cannot be overthrown.
- **A warning a turn ahead** (option C was not chosen).
- **New counter-spy units, towers or abilities.** The player defends with what a defence battle already has.
- **Anything copied from the reference game.**

## Anti-goals

- **Spy missions every turn.** A fought defence takes up to 20 minutes. An AI power sends one at most once every few turns, and only at a weakly held province.
- **An AI spy side that never does anything.** The battle AI today does nothing when it has no city, so it must get a plan for this.
- **A defence the player cannot win.** The spies stay hidden from the city and forts, but soldiers see them close up, and holding out for the clock wins.

## The campaign side

### When an AI power sends spies

In step 5 of its turn (the one attack), an AI power that picked no attack may send spies instead. The conditions, all my calls:

- **The target:** a province of the player that borders one of the AI's provinces by land or sea. It cannot be a capital, and cannot be on alert.
- **The odds:** its spy odds (`SPY_ODDS`, as for the player's missions) must be at least `AI_SPY_ODDS` for the AI's difficulty: easy 0.6, normal 0.5, hard 0.4. Among targets, the best odds win, then the lowest id.
- **The cost:** the mission costs it `SPY_MISSION_PRICE` (120) from its budget after reserve and age saving.
- **How often:** at most once every `AI_SPY_TURNS` (4) turns. The new field `Power.spyFrom` records the round from which it may send spies again.
- **Not at an ally:** never against the player while allied with them.

A conquest it likes is always preferred: spies are what an AI power does when it has no attack worth making.

### The battle

The pending battle is `kind: 'spy'` with the AI as attacker and the player as defender. The prompt shows:

- the title "Enemy spies in {province}";
- the attacking power;
- the goal: "{Power}'s spies are hiding in {province}. Only your soldiers within 4 tiles can see them; your city and forts cannot. Hold out for 20:00, or catch every spy and raze their hideout.";
- the player's garrison and forts;
- "Your chance by auto-resolve", which is 1 minus the spy odds;
- Fight and Auto-resolve.

### The outcome

As for the player's own missions, with the sides swapped:

- **The spies win** (auto-resolved: `SPY_KEEP_WON` of each kind of the garrison, rounded up, turns; fought: the soldiers the AI turned and still has). The province becomes the AI's with those soldiers, trimmed to its cap, and it loses a fort. The log says "{Power}'s spies overthrew your rule in {province}." Through step 6, the player gets a report of the province, since it is now an enemy's and was fought over.
- **The spies lose** (auto-resolved: the garrison keeps `SPY_KEEP_LOST` of each kind, rounded down; fought: what survived). The province stays the player's and goes on alert for `ALERT_TURNS` (3) turns, so no spy may be sent into it. The log says "You caught {Power}'s spies in {province}."

The headline and result card use these lines. They are written for the player as the defender.

## The fought defence

The match is the existing spy-mission set-up, with the sides swapped: the AI's hideout and 5 spies against the player's province (city, forts, garrison). The battle rules are already keyed to "the attacker", not to the player, so the following hold as they are:

- Spies hide from the city and forts.
- The player's soldiers, scouts and spies within `SPY_MISSION_SIGHT` (4) see a spy.
- A turned unit goes unnoticed by the player for 20 s.
- Bombs, the 20:00 clock, and the victory rules: the city taken wins for the spies; the hideout gone with no spy alive, or the clock run out, wins for the player.

The player plays the defence as any defence battle: they may train, repair and build. The rule that the defender puts up no new building was made for the AI defender, to make the player's missions fairer, and stays the AI's only.

### Bombs on any building (the user's call)

In every spy mission, the player's and the AI's: a bomb takes `BOMB_DAMAGE` (40%) of any building's full hit points. One bomb leaves a building at 60%, a second at 20% (80% lost), and a third destroys it. Today a bomb destroys an ordinary building outright and takes 40% only from a city or fort; that difference goes. Repairs between bombs restore what was lost. The spy's order text says so.

### The AI's spy plan (battle AI)

The battle AI gets a plan for being the spy side (it has a hideout and spies, and no city). My calls on what it does; the builder tunes the details:

1. **Train:** keep the hideout training spies, up to its limits, while spies are short.
2. **Bomb:** spies plant bombs on the player's buildings that make soldiers, first barracks and other military buildings, then the city itself.
3. **Turn:** spies turn the player's units when they can do it unseen. They prefer soldiers standing apart from others. A spy keeps outside `SPY_MISSION_SIGHT` of the player's other soldiers where it can.
4. **Hide:** a spy that is seen moves away from the soldier that sees it.
5. **Take the city:** once the city is reduced, or the turned soldiers are a real force, they attack the city to capture it. Until then they gather at the hideout.

## How it is built (for the builder)

- Campaign:
  - `Power.spyFrom` (save version 6; older saves get 0).
  - `AI_SPY_ODDS` and `AI_SPY_TURNS` in `src/campaign/config.ts`.
  - The AI's choice goes in `aiTurn` step 5 and is issued through the existing `spy` command, which today refuses any power but the player ("Only you send spies"). It is opened to AI powers against the player only.
  - `launchAttack`-style pending; `settleSpy`, the battle report and the prompt get the defender's wording when the attacker is not the player.
- Fought battle: `battleSetup` in `src/campaign/fought.ts` builds the spy set-up for either side. The human is always the match's player 0.
- Battle AI: a new spy-side routine in `src/sim/ai/brain.ts`, run when the AI is the spy mission's attacker, before the early return for a power with no city.

## What's left to the builder

- How the AI's spies pick a spot unseen, and when the turned soldiers attack.
- The prompt's layout, matched to the other prompts.

## Constraints

- Deterministic: every AI choice is a plain function of the campaign; nothing new is drawn from random state except the auto-resolve's existing draw.
- The match game and its recorded hash are untouched. The battle AI's new routine runs only in spy missions.
- Original names and look only.
