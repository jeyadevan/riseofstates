# Enemy Spies Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** AI powers send spy missions against the player's provinces. The player fights them, or auto-resolves them, as the defender, against a battle AI that plays the spy side. A bomb takes 40% of any building's full hit points.

**Architecture:**
- **Campaign:** the existing `spy` command and pending battle carry an AI attacker. `aiTurn` chooses it when no attack is worth making. The settle, headline, log and prompt texts get the defender's wording.
- **Battle:** the set-up (`createBattle`, `battleSetup` in `fought.ts`) already builds a spy mission for either side. A new battle-AI routine, `spyRaid`, plays the spy side. The HUD gets the defender's goal.

**Tech Stack:** TypeScript strict, React 19 (static markup in tests), Vitest via `node scripts/vitest.mjs run`.

**Spec:** `docs/superpowers/specs/2026-12-09-world-campaign-enemy-spies-design.md`

## Global Constraints

- **Bombs:** in every spy mission a bomb takes `BOMB_DAMAGE` (0.4) × `maxHp` from any building. One leaves 60%, two leave 20%, three destroy it.
- **When an AI power sends spies:** only at the human player's provinces. Never at a capital, at a province on alert, or while allied with the player.
  - **Odds:** spy odds ≥ `AI_SPY_ODDS` = `{ easy: 0.6, normal: 0.5, hard: 0.4 }`.
  - **Price:** `SPY_MISSION_PRICE` (120), paid from its budget after reserve and age saving.
  - **How often:** at most once every `AI_SPY_TURNS` = 4 turns (`Power.spyFrom`).
  - **Choice:** only when it picked no attack. The best odds win, then the lowest province id.
- **Outcome:** as for the player's missions, with the sides swapped.
  - **Logs:** `${Power}'s spies overthrew your rule in ${province}.` and `You caught ${Power}'s spies in ${province}.`
  - **Turn report:** `${Power} sent spies into ${province}.`
- **Save format version 6;** older saves load with `spyFrom: 0`.
- **The player as defender** may train, repair and build. The "no new building" and "no agents" rules stay the AI defender's.
- **All-AI campaigns** (`setup.allAi`) have no human target, so no spy missions.
- `src`/`tests` files are LF. Never run Prettier with defaults.
- **Gates:**
  - `npx tsc --noEmit -p .`
  - `npx tsc --noEmit -p tsconfig.sim.json`
  - `npm run lint`
  - `node scripts/vitest.mjs run`, where the recorded hash `e4bd53c1` holds
  - `npm run build`
- No commits until the user asks. Ledger each task.

## Review Focus

1. **AI powers spying on each other, or in an all-AI campaign:** never. Pinned in Task 2.
2. **An ally of the player sending spies at them:** refused. Pinned in Task 2.
3. **The campaign AI balance runs** (`tests/campaign-ai.test.ts`) with a passive human now meet spy missions. They must still pass, or a changed expectation is ruled and ledgered. Checked in Task 2.
4. **A fought enemy spy mission's result:** the AI is player 1, so the soldiers it turned are counted from player 1's units, and the player's survivors are the defender's. Pinned in Task 3.
5. **The defender's HUD** says hold the city, not capture it. Pinned in Task 4.

---

### Task 1: A bomb takes 40% from any building

**Files:**
- Modify: `src/sim/units/agents.ts:338-358` (`updateCharges` and its doc comment), `src/game/snapshot.ts:379` (the bomb note)
- Test: `tests/battle-spy.test.ts` (update the tests that expect a destroyed building)

- [ ] **Step 1: Write the failing test.** `a bomb takes 40% of any building's full hit points; the third destroys it`: in `spySetup()`, plant three charges on one of the defender's non-city, non-fort buildings, each going off after the one before. Use the spy's sabotage order, or push to `world.battle.spy.charges` directly with `at` ticks. After each: `hp` is about `0.6 × maxHp`, then `0.2 × maxHp`, then `0`, and `battle.spy.bombs` counts 1, 2, 3. Change the existing test(s) that expect one bomb to destroy a barracks to expect 60% left. Change the bomb-note test to expect the new note: `Then click an enemy building: ${BOMB_FUSE} s later the bomb takes 40% of its full strength; a third bomb destroys it. Free.`
- [ ] **Step 2: Run** `node scripts/vitest.mjs run tests/battle-spy.test.ts`. Expected: the new test and the changed ones FAIL.
- [ ] **Step 3: Implement.** Every bomb applies `b.hp = Math.max(0, b.hp - BOMB_DAMAGE * b.maxHp)`, with no special case. Update the doc comment and the snapshot note.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: No commit.** Ledger the task.

### Task 2: AI powers send spies, and the outcome reads from the defender's side

**Files:**
- Modify:
  - `src/campaign/types.ts` (`Power.spyFrom: number`, the last key)
  - `src/campaign/config.ts` (`AI_SPY_ODDS`, `AI_SPY_TURNS`)
  - `src/campaign/generate.ts` (`spyFrom: 0`)
  - `src/campaign/save.ts` (version 6; upgrade `< 6` sets `spyFrom ??= 0`)
  - `src/campaign/rules.ts` (`spy` validate and apply)
  - `src/campaign/battle.ts` (`settleSpy` logs)
  - `src/campaign/flow.ts` (`settleBattle` headline and `spy` key)
  - `src/campaign/ai.ts` (step 5)
- Test: `tests/campaign-enemy-spies.test.ts` (new); update `tests/campaign-save.test.ts` (`newer.version = 7`; the version 2 test also deletes `spyFrom` from powers) and `tests/campaign-fog.test.ts`/`campaign-spy.test.ts` where they assert version 5 or 'Only you send spies' for an AI.

**Interfaces:**
- Produces: `Power.spyFrom`; `AI_SPY_ODDS: Record<AiDifficulty, number>`; `AI_SPY_TURNS = 4`; a pending `{ kind: 'spy', attacker: <AI>, defender: <human>, army: {}, from, to }`.

- [ ] **Step 1: Write the failing tests** in `describe('AI powers send spies')`:
  - **`a new campaign has spyFrom 0 on every power, the last key; a v5 save loads with it`:** mirror the step 6 `seen` test.
  - **`an AI power may send spies into the player's neighbouring province`:** take an AI power `a` and a non-capital player province `p` beside one of `a`'s, not on alert. Give `a` treasury 500 and the turn (`c.turn = a`). Then `applyCampaignCommand(c, a, { kind: 'spy', to: p.id })` is ok:
    - `a.treasury` is 380;
    - `a.attacked` is true;
    - `a.spyFrom` is `c.round + 4`;
    - `c.pending` is `{ from: <a's lowest-id province beside p>, to: p.id, attacker: a, defender: 0, army: {}, kind: 'spy' }`;
    - the last log is `${a.name} sent spies into ${p.name}.`
  - **`an AI power's spies are refused`, with these reasons:**
    - at another AI's province → `'Only you send spies'`;
    - while allied with the player (`c.allies = [a]`) → `You are allied with ${player name}`;
    - before `spyFrom` (`a.spyFrom = c.round + 2`) → `Its spies are not ready for 2 more turns`;
    - at the player's capital → `'A capital cannot be overthrown'`.
  - **`aiTurn sends spies at the weakest neighbouring province when no attack is worth making`:** a campaign where `a` has a single movable unit, so no attack passes its odds, and a player province beside it holds `{ light: 1 }` with no forts (spy odds 0.725 ≥ 0.5). After `aiTurn(c, a)`, `c.pending` is a `spy` from `a` into that province. With every player border holding 30 units and 3 forts, so the odds are at the 0.1 floor, `aiTurn` sends none.
  - **`no spies in an all-AI campaign, or between AI powers`:** `playUntil(c, 40)` on an `allAi: true` campaign logs no `sent spies` line.
  - **`the outcome reads from the defender's side`:** for an AI spy pending, `settleBattle` with `winner: 'attacker'`, `attackerSurvivors { light: 2 }`:
    - `headline` is `${a.name}'s spies overthrew your rule in ${p.name}.`;
    - `youWon` is false;
    - the province is `a`'s with `{ light: 2 }` and `seen` set (step 6);
    - there is no `spy` key in the report.

    With `winner: 'defender'`:
    - the headline is `You caught ${a.name}'s spies in ${p.name}.`;
    - `p.alertUntil` is `c.round + 4`;
    - `p` is still the player's;
    - the logs match.
- [ ] **Step 2: Run** `node scripts/vitest.mjs run tests/campaign-enemy-spies.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **Validating `spy`:**
    - if `me.ai !== null` and the target's owner is not the human (`humanPower(c)`), refuse with `'Only you send spies'`;
    - for an AI, `c.round < me.spyFrom` refuses with `Its spies are not ready for ${turns(me.spyFrom - c.round, 'more ')}`;
    - the rest as today.
  - **Applying `spy` for an AI:**
    - set `me.spyFrom = c.round + AI_SPY_TURNS`;
    - log `${me.name} sent spies into ${to.name}.`
  - **`settleSpy` and `settleBattle`:** use the defender's wording when the attacker is not the human. The report's `spy` key only appears when the player attacked.
  - **`aiTurn` step 5:** `else if (!pick)`, look for a spy target as in Global Constraints, using `odds(c, { from, to, attacker, defender, army: {}, kind: 'spy' })` and the remaining `budget`. Issue `{ kind: 'spy', to }`.
- [ ] **Step 4: Run** the new test file, then all `tests/campaign-*.test.ts`. Expected: PASS. If a `campaign-ai` balance expectation moves because spies now play, find out why. Keep the test's intent and ledger a ruling with the new number.
- [ ] **Step 5: No commit.** Ledger the task.

### Task 3: The prompt and the fought result for an enemy spy mission

**Files:**
- Modify: `src/ui/CampaignPanels.tsx` (`BattlePrompt` spy branch)
- Test: `tests/campaign-enemy-spies.test.ts`, `tests/campaign-ui.test.ts`

**Interfaces:**
- Consumes: the AI spy pending (Task 2).

- [ ] **Step 1: Write the failing tests:**
  - **`the enemy spy prompt states the defence`:** render `BattlePrompt` for an AI spy pending. It contains:
    - `Enemy spies in ${p.name}`;
    - `${a.name}'s spies are hiding in ${p.name}. Only your soldiers within 4 tiles can see them; your city and forts cannot. Hold out for 20:00, or catch every spy and raze their hideout.`;
    - `Five spies and a hideout`;
    - `Soldiers they turn become theirs`;
    - the player's garrison;
    - `Your chance by auto-resolve: ${Math.round(100 * (1 - odds))}%`;
    - Fight and Auto-resolve.

    The player's own spy prompt is unchanged (the existing test still passes).
  - **`a fought enemy spy mission counts the AI's turned soldiers and the player's survivors`:** build `battleSetup(c, pending)` from `src/campaign/fought.ts`. It has `battle.attacker === 1` and `goal 'spy'`, and the human is player 0. In a `Session`, spawn 2 `light` for player 1 and kill 1 of player 0's garrison. End the battle by giving the city to player 1 (`captureCity`, as `campaign-spy.test.ts` does) and step. Then `battleResult(c, pending, world)` gives:
    - `winner 'attacker'`;
    - `attackerSurvivors` counting player 1's soldiers (the 2 `light`, and no spies);
    - `defenderSurvivors` equal to player 0's soldiers left.
- [ ] **Step 2: Run** `node scripts/vitest.mjs run tests/campaign-enemy-spies.test.ts tests/campaign-ui.test.ts`. Expected: the prompt test FAILS. The fought test may already pass, since the set-up is generic: if so, it stands as the pin.
- [ ] **Step 3: Implement** the defender's version of the spy prompt (`youAttack` false). Its layout is the same as the player's own; the copy is as in Step 1.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: No commit.** Ledger the task.

### Task 4: The defender's HUD, and a dev battle for it

**Files:**
- Modify: `src/game/snapshot.ts` (`hudBattle` spy branch), `src/game/scenarios.ts:474` (`devBattle`'s spy with `defend`)
- Test: `tests/battle-spy.test.ts`

- [ ] **Step 1: Write the failing test.** `the spy mission's HUD reads for each side`: in `spySetup({ attacker: 1, sides: [{ age: 2, army: { light: 6, ranged: 4 } }, { age: 2, army: {} }] })`, `hudBattle(world, 0)` gives:
  - `goal`: `Hold ${place} for 20:00: find the spies`;
  - `progress`: `${turned} of your soldiers turned, ${bombs} bombs went off`.

  When the city is reduced, `progress` is `${place}'s defences are down: hold the city`. `hudBattle(world, 1)` keeps today's attacker text. In `devBattle(3, true, undefined, true)`, the battle is a spy mission with `attacker 1`.
- [ ] **Step 2: Run** `node scripts/vitest.mjs run tests/battle-spy.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the defender's text by `youAttack`. In `devBattle`, `spy && defend` builds `{ from: q.id, to: p.id, attacker: q.owner, defender: 0, army: {}, kind: 'spy' }`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: No commit.** Ledger the task.

### Task 5: The battle AI plays the spy side

**Files:**
- Create: `src/sim/ai/spyRaid.ts`
- Modify: `src/sim/ai/brain.ts` (`runAi`: call it for the spy mission's attacker, before the no-city early return)
- Test: `tests/battle-enemy-spy.test.ts` (new)

**Interfaces:**
- Produces: `export function spyRaid(world: World, player: PlayerId, issue: Issue): void` in `spyRaid.ts`. It imports `type Issue` from `./brain`, and validates with `validateCommand` before issuing, as `Ctx.try` does.
- `runAi`: `if (world.battle?.goal === 'spy' && player === world.battle.attacker) { spyRaid(world, player, issue); return true; }`, placed after the rescue branch.

The plan's behaviour (spec, "The AI's spy plan"); the details are the implementer's:
- **Train:** when it has fewer than 5 spies alive and the hideout's queue has room, it queues a `spy` at the hideout (`world.battle.camp`).
- **Bomb:** a spy that is free and rested plants on the defender's best building: barracks and other unit-training buildings first, then forts, then the city. It reuses the sabotage worth table (export `SABOTAGE_WORTH` from `brain.ts` or move it to the new file). It skips buildings with a charge already pending.
- **Turn:** a spy that is free and rested turns a defender's land unit within reach when no other defender soldier stands within `SPY_MISSION_SIGHT` + 1 of the spy's spot. It prefers soldiers.
- **Hide:** a spy seen by the defender (its `seenBy` has the defender's bit) moves away from the nearest defender soldier, towards the hideout.
- **Take the city:** turned soldiers gather at the hideout. Once the city is reduced, or they number at least 6, all of them attack the city.

- [ ] **Step 1: Write the failing tests** in `tests/battle-enemy-spy.test.ts`. The set-up is `spySetup({ attacker: 1, sides: [{ age: 2, army: { light: 6, ranged: 4 } }, { age: 2, army: {} }] })`, with player 1 the AI (`ai: 'normal'`) and player 0 the passive human:
  - **`the AI's spies set out at once`:** within 30 s some spy of player 1 has a `sabotage` or `bribe` order, or a charge is pending.
  - **`it bombs a building that trains soldiers before the city`:** if the defender has a barracks, the first charge is on it. If not (the set-up places none), place one with `placeBuilding(world, 0, 'barracks', …, true)` first.
  - **`it turns a soldier standing apart`:** move one of player 0's `light` 20 tiles away from the rest, toward the hideout. Within 60 s it belongs to player 1.
  - **`a spy that is seen slips away`:** put a player 0 soldier 3 tiles from a spy. After 3 s the spy is further from that soldier than it was.
  - **`a careless defender loses the city within 20:00`:** run up to `1200 × TICK_RATE` ticks with player 0 doing nothing. `world.victory.winner` is 1, with reason `'taken'`.
  - **`a spy mission with the player as the spy is unchanged`:** the existing `tests/battle-spy.test.ts` passes, as does the recorded hash test.
- [ ] **Step 2: Run** `node scripts/vitest.mjs run tests/battle-enemy-spy.test.ts`. Expected: FAIL (the AI does nothing).
- [ ] **Step 3: Implement** `spyRaid` and the `runAi` hook.
- [ ] **Step 4: Run** the new file, then `tests/battle-spy.test.ts tests/battle-setup.test.ts tests/ai.test.ts`, then all gates. Expected: PASS, hash held.
- [ ] **Step 5: Look at it.** In the dev server (port 5317), open `/?battle=3&spy&defend`. Check:
  - the defender's goal and progress text;
  - spies are hidden until your soldiers come close;
  - a bomb takes 40%;
  - spies turn a soldier and slip away;
  - the turned soldiers attack.

  Ledger what was seen.
- [ ] **Step 6: No commit.** Ledger the task.
