# Rival Offers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On easy and normal, rivals offer the player trade routes and alliances, an ally asks for help when attacked, and a rival demands a payment before breaking a peace.

**Architecture:** A new kind of standing offer, a *deal*, stored on the campaign beside today's `peaceOffers` and answered the same way (turn report and province panel, lapsing at the end of the player's turn). Rules for deals live in a new `src/campaign/deals.ts`; `rules.ts` gets two commands (`offerDeal` for rivals, `answerDeal` for the player); `ai.ts` makes offers and demands. Everything is behind a setup flag `deals` set for easy and normal only.

**Tech Stack:** TypeScript strict, React HUD, Vitest (`node scripts/vitest.mjs run`).

**Spec:** docs/superpowers/specs/2026-12-19-rival-offers-design.md

## Global Constraints

- Hard plays exactly as before: `tests/campaign-balance.test.ts` "hard plays out exactly as before" must pass unchanged. Hard setups never get the `deals` flag.
- Easy and normal balance targets in `tests/campaign-balance.test.ts` must still hold.
- Rivals never make deals with each other; only the player is offered anything.
- `src` and `tests` use LF. Never run Prettier with defaults.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Values: `OFFER_TURNS = 4`, `RANSOM_TURNS = 5`, refusal wait `PEACE_REFUSAL_TURNS` (3), quiet rounds after paying `MIN_PEACE_TURNS` (5).
- Copy (exact):
  - Trade offer: `${R} offers you a trade route: it would pay you ${N} a turn.` (N = `routePays(c, player, R)`)
  - Alliance offer: `${R} offers you an alliance.`
  - Demand: `${R} grows restless. Pay ${N} and it keeps the peace; otherwise it ends the peace at the start of its next turn.`
  - Ally's call, appended to the muster line: ` ${Ally} asks for your help.`
  - Answered, in the turn report: `Trade route opened.`, `Alliance made.`, `Paid.`, `Declined.` (trade or alliance), `Refused.` (demand).
  - Accepting an alliance logs `You made an alliance with ${R}.`; paying logs `You paid ${R} ${N}. It keeps the peace.`; refusing a demand logs `You refused ${R}'s demand.`; accepting a trade logs today's trade line.

## Review Focus

- An offer still standing after the situation changed (the player filled the route slot, took a second ally, broke their word): Accept is disabled with the reason, never applied. Tested in Task 1.
- The rival falls, or its peace ends, while its offer or demand stands: the deal disappears. Tested in Task 1 and Task 2.
- A demand the player cannot afford: Pay is disabled with the reason; left unanswered, the rival breaks the peace in its next turn. Tested in Task 2.
- A game saved mid-turn with a deal standing reloads with it, and the rival's panel still shows it with its buttons. Tested in Task 1 (save) and Task 4 (panel).
- A hard campaign never makes a deal or a demand, and a rival there breaks a peace as before. Tested in Task 2.

---

### Task 1: Deals: data, offers of trade and alliance, answering them

**Files:**
- Create: `src/campaign/deals.ts`
- Modify: `src/campaign/types.ts`, `src/campaign/config.ts`, `src/campaign/generate.ts`, `src/campaign/save.ts`, `src/campaign/rules.ts`, `src/campaign/battle.ts` (`eliminate`), `src/campaign/ai.ts`, `src/campaign/flow.ts`, `src/ui/CampaignStart.tsx`
- Test: `tests/campaign-deals.test.ts` (new); key-order assertions in `tests/campaign-peace.test.ts` and any other test that lists campaign or power keys

**Interfaces:**
- Produces (types.ts): `export type DealKind = 'trade' | 'alliance' | 'demand'`; `export interface Deal { power: number; kind: DealKind; price: number }` (price 0 except demands); `Campaign.deals: Deal[]`, `Campaign.dealRound: number` (round of the last trade/alliance offer, -1 none), appended after `rescuedRound`; `Power.dealFrom: number`, `Power.quietUntil: number`, `Power.refusedDemand: boolean`, appended after `offerFrom`; `CampaignSetup.deals?: true`; `CampaignEvent.kind` gains `'deal'`; `CampaignEvent.deal?: DealKind`.
- Produces (config.ts): `OFFER_TURNS = 4`, `RANSOM_TURNS = 5`.
- Produces (deals.ts): `dealOf(c, power): Deal | undefined`; `dealText(c, d: Deal): string` (the offer copy); `acceptWhy(c, d: Deal): string | null` (why accepting is refused now); `lapseDeals(c): void` (at the player's endTurn: every deal is declined or refused as below, and the list empties); `dropDeals(c, power): void`.
- Produces (rules.ts): commands `{ kind: 'offerDeal'; deal: DealKind }` (AI) and `{ kind: 'answerDeal'; power: number; accept: boolean }` (player).

- [ ] **Step 1: Write the failing tests** in `tests/campaign-deals.test.ts`. Setup helper `dealSetup()`: a normal campaign from `campaignSetupFrom('traders', 4, 'normal', 0, seed)` built with `newCampaign`, garrisons emptied as in `peaceSetup` of `tests/campaign-peace.test.ts`, a rival `a` bordering the player, and a treaty `{ power: a.id, payer: -1, since: 0, breaker: -1 }`. Tests:
  - `a new campaign has no deals; easy and normal setups have the switch, hard does not`: `c.deals` is `[]`, `c.dealRound` is -1, every power has `dealFrom 0, quietUntil 0, refusedDemand false`; `campaignSetupFrom(..., 'easy'|'normal', ...).deals === true`, hard's is `undefined`.
  - `a rival at peace offers a trade route`: `applyCampaignCommand(c, a.id, { kind: 'offerDeal', deal: 'trade' })` is ok; `dealOf(c, a.id)` is `{ power: a.id, kind: 'trade', price: 0 }`; the last log entry has `kind: 'deal'`, `deal: 'trade'` and the exact trade copy; `a.dealFrom === c.round + 4`; `c.dealRound === c.round`.
  - `offers are refused when they cannot be taken`: the validate reasons, each in its own `expect`: the player offering (`'Only an AI power makes offers'`); without the switch (`'There are no offers in this campaign'`); an offer of its own standing (`'An offer of its own already stands'`), also when a peace offer of its own stands; another rival offered this round (`'Another power has made an offer this round'`); `round < dealFrom` (`'It made an offer lately'`); trade while the player already has a route (the `trade` command's own reason, as `validateCampaignCommand(c, player, { kind: 'trade', power: a.id })` gives it).
  - `a rival offers an alliance when it would accept one`: in a setup where `allianceAnswer(c, a.id).ok`, the alliance offer is ok; with two allies already, refused with `` `You already have 2 allies` ``.
  - `accepting a trade offer opens the route; declining waits 3 rounds`: accept → `c.routes` includes `a.id`, the deal is gone, `c.proposedRound` unchanged; a second setup, decline → no route, `a.dealFrom >= c.round + 3`.
  - `accepting an alliance makes it and replaces the peace`: `c.allies` includes `a.id`, no treaty with `a`, log `You made an alliance with ${a.name}.`
  - `an offer that can no longer be taken cannot be accepted` (Review Focus 1): after the offer, fill the route slot with another partner; `validateCampaignCommand(c, 0, { kind: 'answerDeal', power: a.id, accept: true })` gives the trade reason; declining is still ok.
  - `unanswered offers lapse at the end of the player's turn`: player's `endTurn` → `c.deals` empty, `a.dealFrom >= c.round + 3`.
  - `a fallen rival's offer goes` (Review Focus 2): eliminate `a` (capture its capital through the existing path used in other tests, or call the code that runs `eliminate`) → `dealOf(c, a.id)` undefined.
  - `a deal survives a save` (Review Focus 4): `loadCampaign(saveCampaign(c)).deals` equals `c.deals`; a version-16 save (rewrite `version` to 16 and delete `deals`, `dealRound` and the three power fields) loads with them at their starting values.
  - `the AI offers on its own`: a rival at peace with the player, with the switch on and its offers allowed, issues an offer during `aiTurn(c, a.id)` (trade or alliance), and none when the switch is off.

- [ ] **Step 2: Run them to see them fail**

Run: `node scripts/vitest.mjs run tests/campaign-deals.test.ts`
Expected: FAIL (no `deals` field, unknown command).

- [ ] **Step 3: Implement.**
  - types, config, `generate.ts` starting values, `campaignSetupFrom` sets `setup.deals = true` beside `warnings`.
  - `save.ts`: `VERSION = 17`; `if (file.version < 17)` fills `deals: []`, `dealRound: -1` and the three power fields.
  - `rules.ts` validation of `offerDeal`, in this order: only an AI power; the switch; its own deal or peace offer standing; then for `trade`/`alliance`: `c.dealRound === c.round`, `c.round < me.dealFrom`, then the kind's own conditions. Trade: the player's `trade` command would validate for this rival. Alliance: a treaty with the player not being broken, the player has fewer than `MAX_ALLIES` allies and is not distrusted, `allianceAnswer(c, power).ok`. (Demand is Task 2: refuse it here with `'Not yet'` until then.)
  - `answerDeal`: only the player; `'No offer standing'` without a deal from that power; on accept, `acceptWhy`. Trade's `acceptWhy` is the `trade` command's validation; alliance's is: already an ally, `MAX_ALLIES`, distrust, the same reasons as `propose` but without the proposal-a-turn and `refusedUntil` checks.
  - Apply: offering pushes the deal, sets `dealFrom = round + OFFER_TURNS` and `dealRound = round`, and logs `{ kind: 'deal', deal }`. Accepting a trade does what the `trade` command does; accepting an alliance does what `propose` does on a yes (extract a shared helper in rules.ts for each so both paths use it), with the alliance log line from Global Constraints. Declining sets `dealFrom = max(dealFrom, round + PEACE_REFUSAL_TURNS)`. The deal is removed either way.
  - `endTurn` of the player calls `lapseDeals` beside today's peace-offer lapse. `eliminate` calls `dropDeals(c, loser)`.
  - `ai.ts`: after `peaceMoves`, `dealMoves(c, power)`: with the switch, and only if the rival made no peace move this turn, issue the first of `alliance`, `trade` that validates.
  - `flow.ts`: `'answerDeal'` joins the instant-notice commands in `playerOrder`.
  - Update existing tests that assert the exact key order of a campaign or a power to include the new keys (expected: `tests/campaign-peace.test.ts`, maybe others; run the full suite to find them).

- [ ] **Step 4: Run them to see them pass**

Run: `node scripts/vitest.mjs run tests/campaign-deals.test.ts tests/campaign-peace.test.ts tests/campaign-save.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit** `World Campaign: rivals offer trade and alliances`.

### Task 2: A demand before a break

**Files:**
- Modify: `src/campaign/deals.ts`, `src/campaign/rules.ts`, `src/campaign/ai.ts`
- Test: `tests/campaign-deals.test.ts`

**Interfaces:**
- Consumes: Task 1's `Deal`, `offerDeal`, `answerDeal`, `lapseDeals`, `dropDeals`.
- Produces: `ransomFor(c): number` in deals.ts = `RANSOM_TURNS × tributeFor(c, player)`; `offerDeal` with `deal: 'demand'`.

- [ ] **Step 1: Write the failing tests.** Setup: `dealSetup()` with the treaty `since` at least 5 rounds back and the rival at least twice the player's strength (as `peaceSetup`'s `strengths` does).
  - `a rival strong enough to break the peace demands a payment first`: `aiTurn(c, a.id)` leaves the treaty unbroken (`breaker === -1`) and `dealOf(c, a.id)` is `{ kind: 'demand', price: ransomFor(c) }`, with the exact demand copy in the log. It does not set `c.dealRound`.
  - `paying keeps the peace for 5 rounds`: player's treasury set to the price; `answerDeal accept` → treasury 0, the rival's up by the price, `a.quietUntil === c.round + 5`, log `You paid ...`; `aiTurn` in the next rounds before `quietUntil` makes no demand and no break.
  - `pay is refused when the Treasury is short` (Review Focus 3): treasury price − 1 → reason `` `You have only ${price - 1} in the Treasury` ``.
  - `refused or unanswered, the rival breaks the peace in its next turn`: decline (or the player's `endTurn` lapsing it) → `a.refusedDemand` true, log `You refused ...` on decline; next `aiTurn(c, a.id)` → `breaker === a.id`, `refusedDemand` false.
  - `a demand goes when the peace ends` (Review Focus 2): the treaty removed at the start of the breaker's turn (or by any path in `startTurn`) also removes the deal.
  - `no demand on hard` (Review Focus 5): the same setup on a hard campaign (`setup.deals` absent) → `aiTurn` issues `breakPeace` at once and `c.deals` stays empty.
  - `a rival that wants to break makes no trade or alliance offer`: with break conditions holding but quiet rounds running, `aiTurn` leaves `c.deals` empty.

- [ ] **Step 2: Run them to see them fail.** Run: `node scripts/vitest.mjs run tests/campaign-deals.test.ts`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement.**
  - `offerDeal 'demand'` validation (replacing Task 1's `'Not yet'`): a treaty with the player, `'Not at peace with you'`; not being broken, `'The peace is ending'`; `round < quietUntil`, `'It keeps the peace for now'`. Apply: push `{ kind: 'demand', price: ransomFor(c) }`, log it; `dealRound` and `dealFrom` untouched.
  - `acceptWhy` for a demand: the treaty must still stand (`'Not at peace with them'`), and the treasury must cover the price (exact reason above). Paying moves the price, sets `quietUntil = round + MIN_PEACE_TURNS`, logs the paid line. Refusing (decline or lapse) sets `refusedDemand = true`; decline logs the refused line.
  - `ai.ts` `peaceMoves`: with a treaty and the switch on, let `wants` be today's break condition. Not `wants`: clear `refusedDemand`. `wants` and `round < quietUntil`: nothing. `wants` and `refusedDemand`: `breakPeace`, and clear `refusedDemand`. Otherwise issue `offerDeal 'demand'` if it validates. Without the switch, exactly today's code. `dealMoves` is skipped while `wants` holds.
  - `startTurn`: where a broken treaty is removed, call `dropDeals(c, t.power)`.

- [ ] **Step 4: Run them to see them pass.** Run: `node scripts/vitest.mjs run tests/campaign-deals.test.ts tests/campaign-peace.test.ts`. Expected: PASS.

- [ ] **Step 5: Commit** `World Campaign: a rival demands payment before breaking a peace`.

### Task 3: The ally asks for help

**Files:**
- Modify: `src/campaign/rules.ts` (muster apply), `src/campaign/battle.ts` (`settleRelief`)
- Test: `tests/campaign-deals.test.ts`, using `threatened()` / `warned()` from `tests/campaignThreat.ts`

**Interfaces:**
- Consumes: the muster and relief code from rescue warnings; `Campaign.setup.deals`.

- [ ] **Step 1: Write the failing tests.**
  - `a warning for an ally's province says the ally asks for help`: a muster against an ally's province beside the player, with the switch on, logs the muster line followed by `` ` ${ally} asks for your help.` ``; against the player's own province the line is unchanged; with the switch off it is unchanged.
  - `a relief that reaches an ally's city lets the ally help again at once`: the ally's `helpFrom` set to `c.round + 3`; a won relief of its province → `helpFrom <= c.round`, and `validateCampaignCommand(c, 0, { kind: 'askHelp', ... })` no longer gives the "can help again in" reason. A lost relief leaves `helpFrom` as it was.

- [ ] **Step 2: Run them to see them fail.** Run: `node scripts/vitest.mjs run tests/campaign-deals.test.ts`. Expected: the two new tests FAIL.

- [ ] **Step 3: Implement.** Muster apply appends the call when `c.setup.deals` and the target belongs to an ally of the player. `settleRelief`, on a win for an ally's province with the switch on, sets that ally's `helpFrom` to `c.round`.

- [ ] **Step 4: Run them to see them pass.** Run: `node scripts/vitest.mjs run tests/campaign-deals.test.ts tests/campaign-warnings.test.ts tests/battle-rescue.test.ts`. Expected: PASS.

- [ ] **Step 5: Commit** `World Campaign: an ally asks for your help`.

### Task 4: Deals on screen

**Files:**
- Modify: `src/campaign/view.ts`, `src/ui/CampaignPanels.tsx`, `src/ui/CampaignScreen.tsx`
- Test: `tests/campaign-ui.test.ts` (new describe), plus `onDeal` added to every existing `ProvincePanel` render in tests (as `onRelief` was)

**Interfaces:**
- Consumes: `dealOf`, `dealText`, `acceptWhy`, `answerDeal`.
- Produces: `ProvinceView.deal: { power: number; kind: DealKind; text: string; why: string | null } | null` (a rival's standing deal, on its own provinces); `ProvincePanel` prop `onDeal: (accept: boolean) => void`; `TurnReport` prop `onDeal: (power: number, accept: boolean) => void`.

- [ ] **Step 1: Write the failing tests** (render with `renderToStaticMarkup`, as the existing UI tests do):
  - `a rival's offer shows in its panel with Accept and Decline`: the text and both buttons; Accept disabled with `why` shown when `acceptWhy` refuses.
  - `a demand shows Pay and Refuse`.
  - `the turn report shows a standing deal's buttons, and what came of an answered one`: a `deal` event with the deal standing shows the buttons; after accepting a trade the same event shows `Trade route opened.`; a declined alliance `Declined.`; a paid demand `Paid.`; a refused demand `Refused.`
  - `a deal saved mid-turn still shows after loading` (Review Focus 4): `provinceView` of a reloaded save has the same `deal`.

- [ ] **Step 2: Run them to see them fail.** Run: `node scripts/vitest.mjs run tests/campaign-ui.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement.** `view.ts` fills `deal` next to `offer`. The panel renders it like today's peace offer (`province-diplomacy` block); buttons are Accept/Decline, or Pay/Refuse for a demand. The report renders a `DealAnswer` like `OfferAnswer`, keyed on `e.kind === 'deal'` and `dealOf(c, e.power)?.kind === e.deal`; otherwise the answered word: trade `c.routes.includes(e.power)`, alliance `c.allies.includes(e.power)`, demand `c.powers[e.power].quietUntil > e.round`; nothing for a fallen power. `CampaignScreen` wires `onDeal` to `order({ kind: 'answerDeal', power: view.ownerId, accept })` and the report's to an answer handler like `answerInReport`.

- [ ] **Step 4: Run them to see them pass.** Run: `node scripts/vitest.mjs run tests/campaign-ui.test.ts tests/campaign-peace.test.ts`. Expected: PASS. Then `npx tsc --noEmit -p .` and `npm run lint`: clean.

- [ ] **Step 5: Commit** `World Campaign: rivals' offers and demands on screen`.

### Task 5: Balance check

**Files:**
- Modify: `tests/campaign-balance.test.ts`

- [ ] **Step 1: Write the test.** A policy `'dealer'`: plays like `'ai-like'` and, at the start of its turn, accepts every standing deal whose `acceptWhy` is null. Test `normal: taking rivals' offers helps, not wildly`: on the seeds the rescuer test uses, dealer wins ≥ ai-like − 2 and ≤ 46.

- [ ] **Step 2: Run the balance file.** Run: `node scripts/vitest.mjs run tests/campaign-balance.test.ts`. Expected: all pass, hard pinned unchanged. If an easy or normal target fails, tune `OFFER_TURNS` or `RANSOM_TURNS` (never hard), and record the numbers.

- [ ] **Step 3: Full gates.** `npx tsc --noEmit -p .`, `npx tsc --noEmit -p tsconfig.sim.json`, `npm run lint`, `node scripts/vitest.mjs run`, `npm run build`. Expected: all clean.

- [ ] **Step 4: Commit** `World Campaign: rival offers balance check`.
