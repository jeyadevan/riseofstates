# Attack from an enemy province's panel (short design)

**Status:** approved in conversation, 2026-12-12. A small change.

## Intent

A player could not find how to attack on the campaign map. Today an attack
is made by selecting one of their own provinces, choosing units with the
garrison steppers, and then clicking a marked neighbour. Clicking an enemy
province shows only spy actions. The player concluded that only spy
missions were possible. The enemy province's panel should offer the attack
directly.

## Behaviour

- **The Attack section.** An enemy province's panel (another power's, at
  war with you) gets an "Attack" section above the spy actions.
- **Where the attack comes from.** The section lists your provinces next to
  it that have units ready. One is chosen, by default the first. You pick
  it with a row of buttons named after the provinces.
- **Choosing units.** Steppers show that province's ready units by kind, up
  to its ready count. A button reads "Attack {province}" and is disabled
  until at least one unit is chosen.
- **The order.** The button issues the existing `attack` command
  (`{ from, to, army }`). The existing battle prompt then shows the odds
  and offers Fight or Auto-resolve. Nothing about attacks changes in the
  rules.
- **When no attack is possible**, the section says why instead:
  - this turn's attack is already used;
  - the province is an ally's, or at peace with you;
  - none of your provinces borders it;
  - no units are ready next to it.
  The reason text comes from the rules' own refusal wherever possible.
- **The old route stays.** Selecting your province, choosing units, and
  clicking a marked neighbour still works.
- **The hint.** On your own province, the hint also mentions the new route:
  "…or select an enemy province to attack it from there."

## Approaches

- **An Attack section on the enemy panel (chosen).** It puts the action
  where the player looks for it.
- **An "Attack" mode button on your own province.** Rejected: the player
  still has to know to start from their own province.
- **Better hints only.** Rejected: the user was blocked, and a hint was
  already there and went unread.

## Left to the builder

- Where the chosen "from" province and the chosen units are held: the
  screen's existing `pick` state, with a new `attackFrom` beside it.
- Resetting the picks when the selection changes.
