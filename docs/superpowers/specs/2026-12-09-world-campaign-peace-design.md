# World Campaign: peace and tribute (design)

Status: approved 2026-12-09. Step 8 of the World Campaign build order.

Build order of the World Campaign:

1. Farm types (done).
2. Rare resources (done).
3. Campaign core (done): rules, fought battles, screens and saves.
4. Alliances and rescue operations (done).
5. Spy missions and overthrow (done).
6. Hidden enemy strength (done).
7. Enemy spies (done).
8. **Peace and tribute (this document).**

## Intent

Today every power that is not the player's ally is at war with the player for the whole campaign. The user picked peace and tribute as step 8, so that wars can end. A power losing badly can buy peace with tribute; the player can offer peace, demand tribute, or pay tribute to quiet a front. The player then chooses which fights to keep, and a rich, weak rival can be a source of income rather than only a target.

The user chose **lasting peace**: a peace holds until someone breaks it, and tribute is paid every turn while it holds (not a fixed-length truce with a lump sum). The user also chose that **an AI power breaks a peace itself once it has grown much stronger than the player**, with a turn's warning, so peace is a gamble and not a free pause.

## Goals

- The player can make peace with an AI power on one of three terms: plain peace, the power pays the player tribute, or the player pays the power tribute. The power answers at once, by readable rules.
- An AI power losing badly offers the player peace with tribute. The player accepts or declines it in the turn report.
- While at peace, neither side attacks the other or sends spies into the other's provinces, and the power does not ambush the player's convoys.
- Tribute is paid every turn while the peace holds.
- Either side can break a peace. War resumes at the start of the breaker's next turn, never in the same turn. Breaking a peace makes every power distrust the player for a while; an AI power breaking one pays no such price.
- The campaign still ends with one conqueror: the final war ends every peace as well as every alliance.

## Non-goals (later, or never)

- **Peace between AI powers.** AI powers stay at war with each other, as today. This keeps the all-AI balance runs as they are.
- **A fixed-length truce or a lump-sum tribute** (the user chose lasting peace).
- **Negotiating the amount.** Tribute is a fixed share of the payer's income.
- **Trade, joint attacks, AI powers proposing alliances, an ally asking for help.**
- **Anything copied from the reference game:** its treaties, tribute screens or names.

## Anti-goals

- **Peace that stalls the campaign.** No peace survives the final war; a power paying tribute forever cannot keep the campaign from ending.
- **A stab in the back with no warning.** Breaking a peace never lets the breaker attack in the same turn.
- **Slower turns.** An AI offer is one line in the turn report with two buttons; an unanswered offer lapses. No new screen.

## Approaches

- **Treaties stored on the campaign beside alliances (chosen).** A list of the player's treaties, each naming the power, who pays and whether it is being broken. Commands go through the same rules module as alliances, so validation, saves and the AI use one path.
- **Fields on each power** (at peace, tribute, broken). Rejected: an agreement between two sides spread over records, and the player's side has nowhere to live.
- **A fixed-length truce.** Rejected by the user in favour of lasting peace.

## The rules

All numbers below are my calls, to be tuned; they live in `src/campaign/config.ts`.

### Who can be at peace

- Only the player and an AI power, as with alliances. An all-AI campaign has no peace.
- A power is at war with the player, at peace with the player, or the player's ally. An ally cannot be offered peace.
- Proposing an alliance to a power at peace with you works as today; if it agrees, the alliance replaces the peace (and its tribute).
- Breaking an alliance leads to war, as today (not to peace).
- A power eliminated, or the player eliminated, ends its treaty.

### Making peace: the player's offer

On the province panel of a power at war with you, beside "Propose an alliance", three choices: **Offer peace**, **Demand tribute**, **Offer tribute** (showing the amount a turn). The proposal shares the one-proposal-a-turn limit with alliances, and is refused while the player is distrusted (`distrustUntil`).

**Refusals (my call):** the three terms form a ladder, from hardest on the power to softest: Demand tribute, Offer peace, Offer tribute. A refused term, and every harder one, cannot be proposed to that power for `PEACE_REFUSAL_TURNS` (3); softer terms stay open. So the player can step down the ladder, one proposal a turn, but cannot ask the same thing again at once. This is a separate cooldown from alliance refusals.

**No peace that ends the war (my call):** a peace is refused, and the AI never offers one, when it would leave no living power at war with the player: "Peace with {Power} would end the war; only one conqueror can win." (Otherwise the final war would cancel it at once.) A peace being broken counts as war for this, and for the final war.

The power answers at once (S = auto-resolve strength of all its units, as `powerStrength`):

- **Never a peace it would break at once (my call):** every term is refused while S(power) ≥ `ACCEPT_RATIO` (1.5) × S(player): "{Power} wants your land, not your gold." This leaves a margin below the break threshold (2×), so a peace is not made only to be broken the next turn.
- **Offer peace** (no tribute): otherwise accepted when S(player) ≥ S(power), or when another neighbour of the power is stronger than it. Otherwise: "{Power} expects to win this war."
- **Demand tribute** (the power pays): otherwise accepted when S(player) ≥ `TRIBUTE_RATIO` (2) × S(power). Otherwise: "{Power} will not pay you tribute."
- **Offer tribute** (the player pays): otherwise accepted.

A peace that is made, and one refused, go in the log.

### Making peace: the power's offer

In its turn, an AI power at war with the player offers peace with tribute (it pays) when all hold:

- it borders the player;
- S(power) × `TRIBUTE_RATIO` ≤ S(player) (losing badly);
- it has no offer standing, and the player has not declined one from it within `PEACE_REFUSAL_TURNS`;
- the player is not distrusted;
- the peace would not end the war (above).

The offer is logged ("{Power} offers peace, and {n} a turn in tribute.") and stands until the end of the player's next turn. The turn report shows it with **Accept** and **Decline**, and so does that power's province panel for the rest of the turn (my call: the report cannot be reopened). Accepting makes the peace at once. Declining, or ending the turn without answering, drops it and starts the cooldown. Answering an offer is not a proposal: it does not use the turn's one proposal, and is not blocked by it (my call).

### Tribute

- The payer pays `TRIBUTE_SHARE` (0.2) of its current income, rounded, at the start of each of its turns, just after its income is banked, into the other side's treasury. The amount is worked out each turn, so it follows the payer's fortunes.
- **Always paid (my call):** it comes out after the income it is a share of, and no order takes a treasury below zero, so a payer can always pay. There is no "cannot pay" ending: that would let a payer spend down to nothing and end a peace with no warning and no distrust.
- The panel and the report state the amount as "{n} a turn".

### Breaking a peace

- **The player breaks it** with "Break the peace" on the power's panel. The peace stands until the start of the player's next turn, then war resumes. The player is distrusted for `DISTRUST_TURNS` (10, as for alliances): no power makes peace or an alliance with the player meanwhile. Tribute is not paid in between.
- **An AI power breaks it** in its turn when S(power) ≥ `BREAK_RATIO` (2) × S(player), it borders the player, and the peace has held at least `MIN_PEACE_TURNS` (5) rounds (my call, against churn). The peace stands until the start of that power's next turn, then war resumes. The log, and so the player's turn report, says: "{Power} will end the peace at the start of its next turn."
- While a peace is being broken, both sides are still at peace: no attack, spy or ambush either way.

### The final war

When every living power is the player, an ally, or at peace with the player (and at least two live), the final war begins: every alliance and every peace ends, as today for alliances. The log line becomes "The last alliances and treaties end. The final war begins."

### What peace blocks

- Attacks (`attack`) and spy missions (`spy`) between the two, both ways. The refusal reads "You are at peace with {Power}".
- Ambushes of the player's convoys by that power.
- A look (`look`) at a peaceful power's province stays allowed: intelligence on a power that may break the peace is worth having.
- The AI's own planning: a peaceful player is not an attack or spy target, but the AI still counts the player as a threat when placing forts and recruits (it may break the peace).

## The screens

- **Province panel**, another power's province:
  - at war: "Propose an alliance", then "Offer peace", "Demand tribute", "Offer tribute ({n} a turn)"; each disabled with the reason when refused.
  - at peace: a line "At peace. {Power} pays you {n} a turn." (or "You pay {n} a turn", or no tribute), and "Break the peace". While being broken: "The peace ends at the start of {whose} next turn."
- **World map:** a peaceful power's provinces get no attack mark. My call: the province panel's relation line reads "At peace" (beside today's "Ally" and "At war").
- **Turn report:** peace, tribute and broken-peace lines; a standing offer shows Accept and Decline under its line.

## Saves

The save version goes from 6 to 7. A v6 save loads at war with every non-ally, with no offers.

## Left to the builder

- The data shapes (my sketch: `Campaign.treaties: { power, payer, endsAt }[]`, `Campaign.peaceOffers`, `Power.peaceRefusedUntil`), the command names, and the event kind for the log.
- How the AI's offer and break decisions fit into `aiTurn` (before its attack step).
- Exact copy beyond the lines given here, in the game's plain style.
