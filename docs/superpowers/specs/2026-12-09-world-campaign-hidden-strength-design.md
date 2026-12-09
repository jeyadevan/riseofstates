# World Campaign: hidden enemy strength (design)

Status: draft for approval, 2026-12-09. Step 6 of the World Campaign build order.

Build order of the World Campaign:

1. Farm types (done).
2. Rare resources (done).
3. Campaign core (done): rules, fought battles, screens and saves.
4. Alliances and rescue operations (done).
5. Spy missions and overthrow (done).
6. **Hidden enemy strength (this document).**

## Intent

Today every enemy garrison is in plain sight: select any province on the world map and you see each unit and fort in it. The user picked hidden enemy strength as step 6. It was proposed so that what you attack is a judgement, not arithmetic, and so that spies matter between turns, not only inside a spy mission.

The user chose how you find out (option C): **neighbours show a rough strength for free, and a spy shows the exact garrison.** Turns stay quick because you are never blind next door, and a spy tells you whether that "11 to 20" is 11 or 20.

## Goals

- An enemy province no longer shows its garrison to the player.
- An enemy province next to one of yours shows a rough strength (a band of troop numbers) and its forts.
- A new campaign command, **Spy on it**: pay a little gold and see one neighbouring enemy province's exact garrison and forts, kept as a dated report.
- What the player learns from a battle is kept as a report too.

## Non-goals (later, or never)

- **The AI guessing.** AI powers keep seeing every garrison. Making them plan under fog would mean rewriting how they choose attacks.
- **Hiding anything else:** who owns a province, its level (capital, rare site), its rare good, the map itself.
- **Spies on the world map, a look that can fail or be caught, or AI powers spying on the player.**
- **Sharing an ally's sight:** an ally's own provinces are visible, but not what it borders.
- **Anything copied from the reference game:** its fog, cards, screens or names.

## Anti-goals

- **Fog that slows turns down.** A turn with no fight to play must still take seconds. Neighbours always show a band, so no turn needs a spy.
- **A band that gives the number away.** A range centred on the true count tells you the count. The bands have fixed edges.
- **Fog with holes.** No screen, event line or map label may show the number of troops in an enemy province the player cannot see.

## What the player sees

An enemy province is one owned by a power that is not the player and not the player's ally. Your own provinces and your allies' provinces show everything, as today.

### A neighbouring enemy province

A neighbour is an enemy province joined by land or by a sea lane to any province of yours.

- **Troops:** a band, not the kinds. The bands (`STRENGTH_BANDS`) are: no troops, 1 to 5, 6 to 10, 11 to 20, 21 to 30, 31 to 45, 46 to 60. They are fixed edges, never centred on the true count.
- **Forts:** the exact number. Walls can be seen from across a border.
- **A report:** if there is one (see below), shown under the band, with its date.

### A province further away

- **Troops:** "Unknown".
- **Forts:** "Unknown".
- **A report:** if there is one (from a battle, or from when it was a neighbour), shown with its date.

### A report

A report is what the player last saw in an enemy province: each unit kind and its count, the forts, and the turn it was seen. It is shown as "As seen on turn 7 (3 turns ago)" above the unit list. It is never updated by itself, so an old report can be wrong, and the date says how old it is.

A province keeps at most one report, the player's newest. Its report is cleared when it changes hands (it belongs to the old owner), and when it becomes the player's or an ally's (then the player sees everything anyway).

A report is made in two ways:

1. **Spy on it.** A new command on a neighbouring enemy province. It costs `LOOK_PRICE` (40), takes effect at once, and does not use the turn's attack. It is refused when the province is not a neighbour, when it is on alert after a caught spy (as a spy mission is), when you cannot pay, or when you already looked at it this turn. The look is never caught.
2. **A battle.** After any battle the player is in (fought or auto-resolved: conquest, defence, rescue, spy mission), if the enemy province fought over is still an enemy's, the player gets a report of what is left in it: its garrison and forts after the battle, dated this turn.

### The battle prompt

Unchanged: once a battle is waiting, the prompt shows the defender's real army and forts and the real auto-resolve odds. The armies are face to face by then, and the choice between fighting and auto-resolving needs the truth.

### The province panel

Two spy buttons on a neighbouring enemy province, so the two kinds of spy do not get mixed up:

- **Spy on it (40):** the look.
- **Send a spy to overthrow (120):** the spy mission, as today (only its label changes).

Each shows its refusal beside it, as the current spy button does.

### The map

Provinces with a report get a small badge, like the ally badge, so the player can find what they have spied on.

## How it is built (for the builder)

- `Province.seen: { round: number; garrison: Army; forts: number } | null`: the player's report. Only the player keeps reports.
- `STRENGTH_BANDS` and `LOOK_PRICE` live in `src/campaign/config.ts` with the other campaign numbers.
- A new `CampaignCommand` `{ kind: 'look'; to: number }`, validated and applied in `src/campaign/rules.ts` like the others. "Already looked this turn" is `seen.round === c.round`.
- `provinceView` decides what the panel shows. For an enemy province, `garrison` is empty unless the player can see it. New fields carry the band, the forts (or null for unknown), the report, and the look's price and refusal. The panel reads only the view, so the fog is in one place.
- Reports from battles are written where each kind of battle is settled (conquest and defence, rescue, spy mission), and cleared wherever a province changes owner.
- A battle report made this turn also counts as this turn's look: there is nothing new to see.
- `mapBadges` gains a `seen` kind.
- The save format goes to version 5. Older saves load with no reports, so the fog starts fresh.
- The AI is untouched. Every AI decision reads `Campaign` directly, not the view.

## What's left to the builder

- The exact wording of the band ("11 to 20 troops") and the report line, in the style of the panel's other lines.
- The badge's look, matched to the ally and convoy badges.
- Where the two spy buttons sit in the panel.

## Constraints

- Deterministic: a look draws nothing from the campaign's random state, so a campaign still replays exactly.
- Every refusal is the rules' own, in words the player reads, as for every other command.
- The match game, battle set-up and the recorded hash are untouched.
- Original names and look only.
