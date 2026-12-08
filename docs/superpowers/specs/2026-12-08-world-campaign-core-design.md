# World Campaign core — design

Status: draft for approval · 2026-12-08 · step 3 of the World Campaign build order

Build order (agreed): 1. farm types (done) · 2. rare resources (done) ·
**3. campaign core (this document)** · 4. mission battles (incursion, rescue) ·
5. diplomacy and intelligence (allies, spies, overthrow).

## Intent

A long war of conquest. The player picks one nation and fights across a
generated, fictional world of provinces against several AI powers until
only they remain. It is played over many sittings: turns on a world map,
with real-time battles from the existing game for the fights that matter.

Why: the user asked for a new "conquer the world" option where they choose
a nation and fight the others "to prove his conquer", calling it "a long
campaign and interesting". Their reference was another studio's game mode.
We build our own: our own name (**World Campaign**), our own map, our own
rules between turns. We use none of its cards, tribute system, named
campaigns or look.

## Goals

- A **World Campaign** option on the start screen, with its own save, so a
  campaign can be continued later.
- A generated fictional world of provinces, shared out among the player and
  several AI powers.
- Turns on the world map. In a turn a power may move armies, recruit,
  fortify, research and launch **one attack**.
- For each attack that involves the player: **Fight** it as a real-time
  battle, or **Auto-resolve** it. Attacks between AI powers always
  auto-resolve.
- A fought battle is set up from the campaign: the province's ground, both
  powers' current ages, the defender's city, forts and garrison, and the
  attacker's army. It has a time limit, and its result changes the map.
- Losses carry over. Survivors return to the campaign; the dead are gone.
- A power is out when its capital falls. The player wins by being the
  last power standing, and loses when their own capital falls.

## Non-goals (later steps or never)

- Incursion and rescue missions (step 4).
- Diplomacy, alliances, spies and overthrow (step 5).
- A real-world map, real countries or historical campaigns.
- Naval battles at sea, multiplayer, and a power choosing to make peace.
- Anything that copies the reference game: its map look, its cards, its
  tribute or bonus systems, its names.

## Anti-goals

- A campaign so slow that nobody finishes it. A turn with no fight to play
  must take seconds, and most turns should be decided in under a minute.
- An auto-resolve so much better or worse than fighting that the choice
  stops mattering.
- A battle that does not reflect the campaign. A capital with three forts
  and a big garrison must be hard to take; a weak border province must not.

## Already decided with the user

| Topic | Decision |
|---|---|
| World | Fictional and generated for each campaign; not the real world. |
| Fighting | For each battle, choose to fight it or auto-resolve it. AI-versus-AI fights always auto-resolve. |
| A turn | Reposition any armies, but launch at most one attack. AI powers follow the same rule. |
| Currency | One campaign currency, **Treasury**, earned from provinces. It pays for armies, forts and research. The five battle resources stay inside battles. |
| Ages | Each power researches its own way forward with Treasury. |
| Battle time limits | Conquest 40 min (time out: the defender holds). Defence 30 min (time out: the defender wins). Rescue 20 and incursion 15 come in step 4. |
| Overpower | An overwhelming army makes a province surrender without a battle. |
| Rare goods | Provinces with a rare site pay more Treasury. |

## Approaches

1. **A campaign layer on top of the game (chosen).** The campaign is new,
   self-contained code: its world, turns, Treasury, armies, AI powers and
   auto-resolve, plus a campaign screen and its own save. A fought battle is
   an ordinary match created from a new *battle setup*: the ages, a
   pre-built defender city and forts, both armies, a time limit, and a win
   by taking the city. When the battle ends, its result goes back to the
   campaign. This reuses the whole battle game and keeps the campaign
   simple enough to test without rendering.
2. **One persistent real-time world.** This doesn't fit: a world of 36
   provinces is far beyond the 128×128 maps the game runs.
3. **Hand-scripted battles** in the style of the dev demo scenarios.
   These need hand work for each battle and can't cover a generated world.

The user handed the "how" to me ("go ahead with your pick"). Option 1 is
my call.

## The design

### Starting a campaign

The start screen gets a **World Campaign** entry beside the normal match.
It offers **New campaign** and, when a campaign is saved, **Continue**,
with a line describing that save (turn, age, provinces held). A new
campaign asks for:

- **Nation:** Traders, Builders or Legion, with its power shown, as now.
- **Rivals:** 4, 5 or 6 AI powers (default 5).
- **Difficulty:** Easy, Normal or Hard (the AI powers' battle and campaign play).
- **Starting age:** Ancient, Medieval or Industrial (default Ancient). Every
  power starts in it.
- **World seed:** a random number by default, which the player can edit.

### The world

- **Provinces:** about 6 per power, so 30 to 42 in all. They're generated
  from the world seed as a set of regions on a fictional landmass: one large
  continent with a few offshore islands. Each province has:
  - a name;
  - an owner;
  - a **level**: 1 for an ordinary province, 2 for one with a rare site, 3
    for a capital;
  - neighbours across land, plus a few **sea lanes** joining coastal
    provinces over water;
  - **forts**: 0 to 3;
  - a **garrison**: the army standing in it;
  - its own battle seed;
  - a flag for whether it is coastal;
  - optionally, one rare good. Goods are spread over the world, with the
    later-age goods further from the capitals.
- **Powers:** the player and the AI powers. Each has a generated, original
  name and a colour, a nation (AI powers draw theirs from the three, so
  nations repeat), a capital, an age and a Treasury.
- **Start:** every province is owned from the first turn. Each power gets
  a capital and about 5 provinces around it, with no neutral land. Capitals
  start with 1 fort; every province starts with a small garrison suited to
  the starting age.

### Armies

- An army is the garrison of one province: a count of each land unit kind,
  for example `{ heavy: 6, ranged: 4, cavalry: 2 }`. Unit kinds are the
  game's own internal kinds. The power's age decides what each kind is and
  how strong it is, as in battle. Citizens, ships, aircraft and missiles are
  not campaign units in the core.
- Only the kinds the power's age allows can be recruited, matching what
  that age can train in battle.
- **Moving:** in your turn, move any number of units from a province to
  a neighbouring province you own, by land or sea lane. Units that moved
  can't move again or attack this turn.
- **Recruiting:** buy units with Treasury into any province you own. They
  can't move until next turn.
- **Garrison cap (my call):** a province holds at most 40 units (60 in a
  capital). Moves and recruits that would pass the cap are refused. This
  keeps every army small enough to field whole in a battle, and stops a
  capital from growing a garrison of hundreds over a long campaign.

### A turn

The player takes their turn first, then each AI power in a fixed order. A
round is one turn for every power. In their turn a power, in any order:

1. collects Treasury at the start of the turn;
2. recruits, fortifies (adds a fort, up to 3) and researches (pays for its
   next age, which takes effect at once);
3. moves units;
4. launches **at most one attack**: units from one province into one
   neighbouring province of another power, by land or sea lane;
5. ends the turn.

### Nations and rare goods on the campaign map (my call)

- **Nation powers** count on the campaign map too, so the choice matters
  even when most battles auto-resolve:
  - **Traders:** +15% Treasury income.
  - **Builders:** forts cost a third less.
  - **Legion:** +10% strength in auto-resolve, and units cost a tenth less.

  In fought battles each nation keeps its normal battle power.
- **Rare goods:** a province's good pays extra Treasury (its level-2 income)
  from the moment its age opens for the owner. In a fought battle there,
  the owner starts with a Trading Camp already set up on the site. The
  good's own battle bonus then works as in any match. The goods' bonuses do
  not change campaign costs.

### Treasury

- Income each turn: a set amount per province by level (ordinary, rare
  site, capital), rising slowly with the power's age.
- Spending: units (priced by kind and age), forts (rising with each fort
  already in the province), and the next age (rising each age).
- The numbers are the builder's call, tuned so that:
  - a power can afford a meaningful recruit every turn or two;
  - a new age takes several turns of saving;
  - a fort is a real choice against more troops.

### Attacks and battles

When an attack is launched:

- **Overpower:** if the attacker's strength is at least **3×** the
  defender's (forts included), the province surrenders. There's no battle;
  the defending garrison is lost and the attacker moves in.
- Otherwise:
  - an attack between AI powers is **auto-resolved**;
  - an attack on or by the player shows a prompt with both armies, ages,
    forts, the odds, and two buttons: **Fight** and **Auto-resolve**.

**Auto-resolve** compares strengths: unit strength by kind and age, the
defender's forts and province level, and an age gap in either side's
favour. It adds luck drawn from the campaign's seeded randomness, so a
save and reload gives the same result. It decides the winner and each
side's losses. The closer the fight, the heavier the losses on both sides.
The formula is the builder's call, tuned against the anti-goal above: on
average it should match what a fair fought battle gives.

**A fought battle** is an ordinary real-time match, set up from the campaign:

- **Ground:** the target province's battle seed. It is a continent map
  (inland or coastal), with the province's rare site on it if it has one.
- **Two sides:** attacker and defender, each in its power's current age,
  with its nation. The AI side plays at the campaign difficulty.
- **Defender:**
  - Its province city stands at its start, Large for a capital.
  - It has buildings to match its level: a working economy with farms, a
    woodcutter, a mine and a few citizens.
  - It has one fort building per campaign fort.
  - Its garrison stands round the city.
- **Attacker:** a small forward camp at the opposite start: a city with a
  few citizens, so it can gather, build and train. Its army stands in
  front of the camp.
- **Starting stockpiles:** a modest amount by age, the same for both sides.
- **Goal and clock:**
  - When the player attacks, it is a **Conquest** battle with a 40-minute
    limit. The attacker wins by capturing the defender's city. If it
    hasn't fallen when time runs out, the defender holds.
  - When an AI power attacks the player, it is a **Defence** battle with a
    30-minute limit. The player, defending, wins by holding the city until
    the clock runs out.
  - Either side also wins by taking the other's city.
  - **Early end (my call):** if the attacker has no military units left
    (its starting army and any levies), the defender wins at once. The
    defender losing its army does not end the battle: its city must still
    be taken. This way a broken attack doesn't leave the player waiting
    out the clock.
  - Territorial victory and the normal conquest rules are off. The
    battle's own goal replaces them.
- **The clock** shows in the battle's HUD, with the goal ("Take Ostrava
  within 40:00" / "Hold Ostrava for 30:00").
- **Leaving early:** the menu offers **Retreat**. It counts as a loss.
  - A retreating attacker's survivors go back to the province they came
    from.
  - A retreating defender's survivors withdraw to a neighbouring province
    of theirs with room, or are lost if there is none (my call).
- **Army size in battle (my call):** the battle's population limit is
  raised for both sides so that the whole starting army fits. With the
  garrison cap, that is at most 60 units each.
- **The battle AI plays for the goal (my call).** Today's AI expands,
  builds wonders and waits for an edge before attacking. In a campaign
  battle it gets a battle mode instead:
  - attacking, it masses its army and drives at the target city before the
    clock runs out;
  - defending, it keeps its army near its city and counter-attacks only
    what comes close.

  It still gathers and trains levies. Normal matches keep today's AI.

**After a battle:**

- Only units that started the battle can return. Units trained during it
  are local levies and disband.
- The survivors of each starting kind return to the campaign, up to the
  number that started.
- **Forts** after a battle are the fort buildings still standing in it,
  whoever won (my call). After an auto-resolve, the province loses one
  fort if the attacker wins.
- If the attacker wins, the province changes hands, the attacker's
  survivors become its garrison, and the defender's survivors are lost.
- If the attacker loses, its survivors return to the province they came
  from.
- A capital that changes hands eliminates its power. All of that power's
  other provinces pass to the conqueror, keeping their forts and with
  their garrisons disbanded.
- A result screen shows the outcome, the losses on both sides, and any
  province or power that changed hands. Then the campaign continues.

### The AI powers

Each AI power takes its turn by simple, readable rules. Difficulty changes
the amounts, not the rules:

- It researches the next age when it can and still keeps a reserve.
- It recruits into border provinces that face a stronger neighbour, and
  into its capital first.
- It fortifies its capital and its most threatened border province.
- It moves troops from safe inner provinces towards its borders.
- It attacks the neighbouring province where its odds are best, and only
  above a threshold that depends on difficulty.
- On Hard it also gets a Treasury bonus; on Easy a penalty.

AI turns run instantly. The player sees a **turn report** listing what
each power did that's visible to them: attacks and their results,
provinces lost or gained, eliminations, and new ages reached.

### The campaign screen

A full screen in the game's existing HUD style:

- **The world map** fills most of the screen:
  - provinces drawn as regions, filled with the owner's colour;
  - capitals marked;
  - each province's garrison size and fort count;
  - rare goods shown with their colour from the game;
  - sea lanes as dotted lines.
  It can be panned and zoomed, and its look is our own.
- **A side panel for the selected province:** name, owner, level, rare
  good, forts, the garrison by unit kind, and the actions you can take
  there: Recruit, Fortify, Move, Attack.
- **A top bar:** turn number, Treasury (with this turn's income), your
  age, a Research button showing the next age's cost, and End Turn.
- **Moving and attacking:**
  1. select a province;
  2. choose units with steppers;
  3. click a highlighted neighbour.
  Neighbours you can attack are marked; the one attack of the turn is
  shown as used once launched.
- **The turn report** opens after the AI powers' turns.
- **Victory and defeat screens** close the campaign.

### Saving

- **A separate campaign slot** in the browser's storage, apart from the
  normal match save. It also downloads as a file, like a match.
- **Autosave:** at the start of each of the player's turns and after every
  battle result.
- **Saving during a battle** stores the campaign together with the battle
  in progress. Continuing resumes the battle.
- **Determinism:**
  - Everything in the campaign (generation, AI turns, auto-resolve) comes
    from the campaign's own seeded randomness, stored in the save.
  - A battle's map and set-up come from the province seed and the
    campaign state.
  - The same save always plays out the same way.

## Constraints

- **Determinism:** every campaign calculation is deterministic. Iteration
  is in a fixed order, and the campaign's randomness is its own,
  separate from any battle's.
- **The battle game:** battles run on the existing sim unchanged, except
  for the new battle set-up options and the battle AI's goal mode:
  - a starting age for each player, with every research track starting
    at that age's level;
  - pre-placed buildings and units;
  - starting stockpiles;
  - a time limit with a goal;
  - the battle's own end rules.
  Normal matches must play exactly as before.
- **Tests:** the campaign rules are plain TypeScript with no rendering,
  and are tested with Vitest like the sim. Battle set-up is tested by
  building a world from it and checking what stands where.
- **Original:** our own names, map art and rules (see Intent).
- **Formatting:** project style (no Prettier defaults).

## Left to the builder

- The province generator (regions, adjacency, sea lanes, names), within the
  sizes above.
- Every Treasury, cost and income number; the auto-resolve formula; and the
  unit strength table. Each is tuned against the goals and anti-goals, and
  tested for balance by running AI-only campaigns: an AI-only campaign
  should usually end with a winner within 60 to 150 rounds.
- How the battle set-up lays out the defender's city, economy and forts on
  the generated ground.
- The campaign map's drawing style, within "our own look, the HUD's colours
  and type".
- How the work splits into tasks.
