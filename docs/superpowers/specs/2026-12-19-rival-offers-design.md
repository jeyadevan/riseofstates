# World Campaign: rivals who come to the player. Design

Status: for approval, 2026-12-19. Easy and normal campaigns only; hard plays as before.

## Intent

The user asked for "a more active AI" so the campaign stops feeling like the player against silent opponents. Rivals already attack, spy on the player, offer peace when losing badly, and make pacts with each other against a much stronger neighbour. What they never do is come to the player first: every trade and alliance starts with the player, an ally never says it needs the player, and a rival that is about to break a peace just announces it.

The user approved this reading (2026-12-19): rivals should deal with the player, not with each other, and in the player's favour on easy and normal. Three things:

1. **Offers from rivals.** A rival proposes a trade route or an alliance on its own. The player accepts or declines; declining costs nothing.
2. **An ally asks for help.** When an ally's province next to the player is about to be attacked, the warning says the ally is asking for help, and answering it earns something.
3. **A demand before a break.** A rival about to break its peace with the player first demands a payment. Paying keeps the peace for a while.

## Goals

- **Offers.** On easy and normal, a rival can offer the player a **trade route** or an **alliance**. The offer appears in the turn report with **Accept** and **Decline**, and in that rival's province panel (so a game reopened mid-turn still shows it). Accept is disabled, with the reason, when the rules would refuse it (no free trade slot, two allies already, distrust after the player broke their word). An accepted offer works exactly like the player's own trade or alliance. It does not use the player's one proposal a turn.
- **An ally asks for help.** The warning for an attack on an ally's province next to the player reads "`<Rival>` is massing troops at `<From>` to attack `<To>` next turn. `<Ally>` asks for your help." When the player's rescue of that province reaches the city, the ally's wait before it can help the player again is cleared, so the player can ask it for troops or supplies at once. This comes on top of the payment the ally already makes per soldier who arrived. Ignoring the call costs nothing.
- **A demand before a break.** Where a rival breaks a peace today, it first demands a payment on easy and normal: "`<Rival>` grows restless. Pay `<N>` and it keeps the peace; otherwise it ends the peace at the start of its next turn." The demand appears in the turn report with **Pay** and **Refuse**, and in the rival's province panel. Paying moves the Treasury to the rival and keeps the peace; the rival makes no demand and no break for the next `MIN_PEACE_TURNS` (5) rounds. Refused or left unanswered, the rival breaks the peace in its next turn exactly as today, with today's one-turn notice. Pay is disabled, with the reason, if the player cannot afford it.

## Non-goals

- Rivals making peace, alliances or spy missions with or against each other. The all-AI balance runs stay as they are.
- Rivals offering pacts to the player (the player has no pacts; peace is the player's form of it).
- An ally leaving the alliance on its own, or penalties for ignoring an offer, a call for help or a demand.
- Changing how rivals answer the player's own proposals, or today's offer of peace with tribute.
- Hard.

## Anti-goals

- **Spam.** The turn report must not fill with offers. At most one new trade or alliance offer from all rivals in a round (a demand replaces a break, so it is not held back), and a rival with any offer standing (peace, trade, alliance or demand) makes no other.
- **Offers that cannot be taken.** A rival offers only what the rules would let the player accept at that moment.
- **A harder easy or normal.** Everything here helps the player or costs nothing to ignore. The balance targets for easy and normal must still hold.
- **An easier Hard.** None of this happens on hard; the test pinning hard's results stays unchanged.

## Approaches

1. **Standing offers beside today's offer of peace (chosen).** Today a rival's offer of peace is stored on the campaign, shown in the turn report with Accept and Decline, and stands until the end of the player's next turn. Trade, alliance and the demand become more kinds of standing offer, answered the same way. This reuses the report, the panel and the save, and hard never makes one.
2. **A diplomacy inbox screen.** One place for all offers. Clearer once there are many, but it is a new screen for at most one offer a round, and the player would have to go looking for it.
3. **Rivals deal with each other.** Blocs forming and breaking. More alive, but likely harder for the player, and it changes the all-AI balance runs. The user chose the player-facing version.

## How it works (for the builder)

**Switch.** A new setup flag (my sketch: `CampaignSetup.offers?: true`), set by `campaignSetupFrom` for easy and normal beside `warnings`. Absent, none of this happens. Saves bump to version 17; older saves load with no standing offers and the flag off.

**When a rival offers.** In its turn, before its attack step (beside today's peace moves), an AI rival makes at most one offer, in this order of preference:

- **Alliance**, if it is at peace with the player (a treaty not being broken), `allianceAnswer` would accept, the player has fewer than `MAX_ALLIES` allies, and the player is not distrusted.
- **Trade**, if trade is on, it is allied or at peace with the player (not ending), it has no route with the player, the player has a free route slot (`MAX_ROUTES`), and `tradeAnswer` would accept.

Also: no offer of any kind from it is standing; it has made no offer in the last `OFFER_TURNS` rounds (my call: 4); a declined offer blocks another of that kind from it for `PEACE_REFUSAL_TURNS` (3) rounds; and no other rival has made a new offer or demand this round (the lowest power id goes first, as rivals take turns in order).

**Standing and answering.** An offer stands until the end of the player's next turn, like today's offer of peace, and is dropped if it can no longer be taken (the peace ends, the rival falls). Accepting applies the same change as the player's own `propose` or `trade` command (with its log line), but does not set the player's proposal for the turn. Accepting is validated at that moment.

**The ally's call.** Only the warning text and the reward change. The muster and the rescue are as built in rescue warnings. On a rescue of an ally's province that reaches the city, set that ally's `helpFrom` to the current round.

**The demand.** On easy and normal, where `peaceMoves` would issue `breakPeace`, the rival instead makes a demand if it has none standing and is not in its quiet rounds. The price is `RANSOM_TURNS` (my call: 5) × the player's tribute (`tributeFor(player)`), i.e. one turn of the player's income: the 20% tribute share for the five rounds of peace it buys. The demand stands until the end of the player's next turn. Paid: the Treasury moves to the rival, the demand ends, and the rival's quiet rounds run to `round + MIN_PEACE_TURNS`. Not paid by the rival's next turn: it issues `breakPeace` as today. A demand does not count against the one-offer-a-round limit when the alternative is a break (it replaces one), but it still blocks other offers from that rival.

**Where it shows.**

- Turn report: the offer's or demand's line, with Accept and Decline (or Pay and Refuse), as for today's offer of peace. Once answered: "Trade route opened.", "Alliance made.", "Paid.", or "Declined."
- The rival's province panel: the standing offer or demand with the same buttons, as today's peace offer does.
- Log lines (my wording): "`<Rival>` offers you a trade route: `<N>` a turn each." / "`<Rival>` offers you an alliance." / the demand line above.

**Tests to keep green.** Hard's pinned results unchanged. Easy and normal balance targets still hold, including a policy that accepts every offer and pays every demand it can afford.

## Left to the builder

- Data shapes. My sketch: `Campaign.offers: { power: number; kind: 'trade' | 'alliance' | 'demand'; price?: number; round: number }[]` beside `peaceOffers`, plus `Power.offerQuietUntil` and `Power.offerFrom`. Merging today's `peaceOffers` into the new list is the builder's choice, as long as old saves load.
- Command names (my sketch: an AI command `offerDeal` with `deal: 'trade' | 'alliance' | 'demand'`, and `answerOffer` gaining the deal kind).
- Layout of the buttons in the report and panel, following today's offer of peace.
