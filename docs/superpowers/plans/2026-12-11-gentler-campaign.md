# Gentler Campaign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On easy and normal, the world campaign protects the player with three rules: an opening breathing period, a cap on attacks against the player each round, and cheaper ages while behind. Hard stays byte-for-byte the same.

**Architecture:**
- Three per-difficulty tables in `src/campaign/config.ts`, keyed by `c.setup.difficulty`. Hard's entries switch each rule off.
- The breathing period and the attack cap are checks in the AI's attack and spy choices (`src/campaign/ai.ts`). They are backed by a per-round counter that `applyCampaignCommand` keeps.
- The age discount lives in `ageCost`.
- A balance test replays simulated campaigns: it pins hard to its current results and asserts the easy and normal targets.

**Tech Stack:** TypeScript strict, Vitest, React campaign HUD.

**Spec:** `docs/superpowers/specs/2026-12-11-gentler-campaign-design.md`

## Global Constraints

- **Starting values** (tuned in Task 4):
  - `GRACE_ROUNDS` = { easy: 8, normal: 5, hard: 0 }
  - `HUMAN_ATTACKS_PER_ROUND` = { easy: 1, normal: 2, hard: Infinity }
  - `CATCH_UP_DISCOUNT` = { easy: 0.3, normal: 0.2, hard: 0 }
  - `CATCH_UP_CAP = 0.6`
- **Breathing period:** while `c.round < GRACE_ROUNDS[d]`, no AI power attacks a province of the player's or sends spies into one.
- **Attack cap:** an AI attack or spy mission against a player province counts toward the per-round cap.
- **Discount:** applies to the player only, measured in ages behind the most advanced power that is still alive.
- **Hard is unchanged:** every simulated hard outcome equals the "before" run. AI-against-AI play is unchanged, and so are real-time battles.
- **Saves:** the campaign save format goes to version 8, and older saves load with the counter at zero.
- **Line endings and formatting:** `src` and `tests` use LF. Never run Prettier with defaults.
- **Gates:**
  - `npx tsc --noEmit -p .`
  - `npx tsc --noEmit -p tsconfig.sim.json`
  - `npm run lint`
  - `node scripts/vitest.mjs run`
  - `npm run build`
  - the battle-setup hash `e4bd53c1` holds

## Review Focus

1. **Campaigns with every power played by the AI** (`setup.allAi`, where `humanPower` is -1): no rule applies, and nothing crashes. Pinned in Task 2.
2. **The player's own attacks during the breathing period:** they are allowed. The rules restrain the AI only. Pinned in Task 2.
3. **A round boundary:** the counter resets when a new round starts, so a cap reached in round 6 does not block round 7. Pinned in Task 2.
4. **The player is the most advanced power, or is in the last age:** there is no discount, and `ageCost` still returns null in the last age. Pinned in Task 3.
5. **An old save, version 7 or below:** it loads, the counter starts at zero, and play continues. Pinned in Task 2.

---

### Task 1: The balance harness, with hard pinned

**Files:**
- Create: `tests/campaign-balance.test.ts`
- Modify: `src/campaign/ai.ts:83` (an optional difficulty for the turn)

**Interfaces:**
- Produces:
  - `aiTurn(c: Campaign, power: number, level?: AiDifficulty): void`. This plays the power's turn by the AI rules at `level`, which defaults to the power's own `ai`. It does nothing when both are null.
  - Inside `aiTurn`, when `power === humanPower(c)`, the spy step is skipped (the player never spies on itself).
  - Test helper `simulate(d: AiDifficulty, policy: 'passive' | 'ai-like', seed: number): string`, local to the test file. It returns the same line format as the probe at `C:/Users/subha/AppData/Local/Temp/claude/s/607980423380/scratchpad/zz-probe.test.ts`, without the difficulty, policy and seed prefix. The 'ai-like' policy calls `aiTurn(c, 0, 'normal')` on the player's turn instead of toggling `ai`, then ends the turn if it is still the player's.

- [ ] **Step 1: Write the test `hard plays out exactly as before`.** It loops `policy × seed 1..6` and compares `simulate('hard', policy, seed)` with a pinned table. Copy the 12 hard lines from the probe's output into the table. The first is `'lost at round 40 | r10: age 0 vs maxAI 4 prov 1 | r20: age 0 vs maxAI 7 prov 1 | r30: age 0 vs maxAI 7 prov 1 | r40: age 0 vs maxAI 7 prov 1'`. Recover the full lines by re-running the probe from the scratchpad copy before changing `ai.ts`.
- [ ] **Step 2: Run it.** `node scripts/vitest.mjs run tests/campaign-balance.test.ts`. Expected: FAIL, because `aiTurn` takes no third argument (a type error at the call), or the 'ai-like' lines differ.
- [ ] **Step 3: Add the `level` parameter and the self-spy skip.** Use `level ?? me.ai` wherever `me.ai` gates the spy and attack steps.
- [ ] **Step 4: Run it.** Expected: PASS. All 12 hard lines are equal, which proves the harness matches the probe.
- [ ] **Step 5: Commit.** Message: "Campaign balance harness: hard pinned to its current play".

---

### Task 2: The breathing period and the attack cap

**Files:**
- Modify: `src/campaign/config.ts` (`GRACE_ROUNDS`, `HUMAN_ATTACKS_PER_ROUND`)
- Modify: `src/campaign/types.ts` (new `Campaign` field `raidsOnPlayer: { round: number; count: number }`)
- Modify: `src/campaign/generate.ts` (start it at `{ round: 0, count: 0 }`)
- Modify: `src/campaign/rules.ts` (in `applyCampaignCommand`, `attack` and `spy` by an AI power into a province the player owns increment the counter, resetting it first when `round !== c.round`)
- Modify: `src/campaign/ai.ts` (the gate)
- Modify: `src/campaign/save.ts` (`VERSION = 8`; the doc line "Version 8 adds the count of AI attacks on the player this round"; the upgrade sets `raidsOnPlayer ??= { round: 0, count: 0 }` for versions below 8)
- Test: `tests/campaign-gentle.test.ts` (new)

**Interfaces:**
- Produces: `mayRaidPlayer(c: Campaign): boolean`, exported from `src/campaign/rules.ts`. It is false during the breathing period or when this round's counter has reached the cap, and true when there is no player.

- [ ] **Step 1: Write the tests** in `tests/campaign-gentle.test.ts`:
  - `no AI attacks or spies on the player during the breathing period`: on easy and normal, seeds 1 to 6, run `playUntil(c, GRACE_ROUNDS[d] - 1)` (the player ends turns). Collect from the log, before the player's end clears it, or by wrapping `applyCampaignCommand`, every AI `attack` or `spy` command whose target province is the player's. Expect none.
  - `AI powers still fight each other in the breathing period`: on easy, by `GRACE_ROUNDS.easy - 1`, at least one province has changed between AI powers, across seeds 1 to 6.
  - `at most N attacks on the player a round`: on easy (1) and normal (2), seeds 1 to 6, rounds up to 30. Count AI attacks and spies into player provinces per round. Each round's count is at most the cap.
  - `the cap resets with the round`: set `c.raidsOnPlayer = { round: c.round - 1, count: 99 }` after the breathing period. `mayRaidPlayer(c)` is true.
  - `the player may attack in the breathing period`: on easy in round 1, `validateCampaignCommand(c, 0, attack…)` is `ok` for a valid attack. Use an existing attack setup from `tests/campaign-rules.test.ts`.
  - `an all-AI campaign has no player to spare`: `newCampaign({ ..., allAi: true })` (or the field the setup uses) gives `mayRaidPlayer(c) === true`, and `playUntil(c, 10)` runs.
  - `a version 7 save loads with no raids counted`: save, set the file's `version` to 7 and delete `campaign.raidsOnPlayer`, then load. Expect `raidsOnPlayer` to equal `{ round: 0, count: 0 }`.
  - Hard stays covered by Task 1's pin.
- [ ] **Step 2: Run them.** `node scripts/vitest.mjs run tests/campaign-gentle.test.ts`. Expected: FAIL (`mayRaidPlayer` and `GRACE_ROUNDS` are undefined).
- [ ] **Step 3: Implement.**
  - In `ai.ts`, `spyTarget` returns -1 when `!mayRaidPlayer(c)`.
  - The attack loop skips `q.owner === humanPower(c)` when `!mayRaidPlayer(c)`.
  - `peaceMoves` is unchanged.
- [ ] **Step 4: Run** `tests/campaign-gentle.test.ts`, `tests/campaign-balance.test.ts` and every `tests/campaign-*.test.ts`. Expected: PASS. Hard is still equal, because its grace is 0 and its cap is Infinity. If an existing campaign test assumed an AI attack in the first rounds on easy or normal, set that test's difficulty to 'hard' and ledger it.
- [ ] **Step 5: Commit.** Message: "Campaign: a breathing period and at most N attacks a round on the player (easy, normal)".

---

### Task 3: Catch-up ages and the rounds-to-next-age line

**Files:**
- Modify: `src/campaign/config.ts` (`CATCH_UP_DISCOUNT`, `CATCH_UP_CAP`)
- Modify: `src/campaign/rules.ts:103-107` (`ageCost`)
- Modify: `src/campaign/view.ts:101-107` (`nextAge.rounds`)
- Modify: `src/ui/CampaignPanels.tsx:60-66` (the line)
- Test: `tests/campaign-gentle.test.ts`, `tests/campaign-view.test.ts`, `tests/campaign-ui.test.ts`

**Interfaces:**
- Produces:
  - `ageCost(c, power)`: for the player (`power === humanPower(c)`), `Math.round(base × (1 − min(CATCH_UP_CAP, CATCH_UP_DISCOUNT[d] × behind)))`, where `behind = max(0, leaderAge − player.age)` and the leader is the most advanced power still alive. For AI powers it is unchanged.
  - `TopBar.nextAge` gains `rounds: number | null`. This is 0 when affordable, otherwise `ceil((cost − treasury) / income)`, and null when income is 0.

- [ ] **Step 1: Write the tests.**
  - `the player's next age is cheaper for each age behind`: on easy, set an AI power's age to 3, with the player at 0. Expect `ageCost(c, 0) === Math.round(300 * (1 - 0.6))` (capped). With the AI at 1, expect `Math.round(300 * 0.7)`. On normal with the AI at 1, expect `Math.round(300 * 0.8)`. On hard with the AI at 3, expect 300. An AI power's own `ageCost` is unchanged.
  - `no discount when the player leads or is in the last age`: with the player at 2 and every AI at 1 or below, expect the base price. With the player at `LAST_AGE`, expect null.
  - `the top bar says how many rounds to the next age`: with treasury 100, cost 300 and income 160, expect `topBar(c, 0).nextAge.rounds === 2`. When affordable, expect 0.
  - `tests/campaign-ui.test.ts`: the rendered top bar contains `Next age in 2 rounds` when it is not affordable. When `rounds` is 1, it contains `Next age in 1 round`.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** In the panel, render `<span className="campaign-note">Next age in {n} {n === 1 ? 'round' : 'rounds'}</span>` after the research button, only when `!ok && rounds !== null`.
- [ ] **Step 4: Run** the campaign tests and `tests/campaign-balance.test.ts`. Expected: PASS, with hard still equal.
- [ ] **Step 5: Commit.** Message: "Campaign: cheaper ages for a player behind (easy, normal), and the rounds to the next age".

---

### Task 4: The targets, tuned

**Files:**
- Modify: `tests/campaign-balance.test.ts` (the targets)
- Modify: `src/campaign/config.ts` (the tuned values; `DIFFICULTY_INCOME.easy` only as the spec's fallback)

- [ ] **Step 1: Write the target tests.**
  - `normal: a player who plays like the AI holds out to round 30 in at least 4 of 6`: count the seeds where the line does not start with `lost at round` and a round ≤ 30. Expect at least 4.
  - `easy: ... in at least 5 of 6`, the same check on easy.
  - `easy: a player who does nothing is not lost before round 15`: 6 of 6.
- [ ] **Step 2: Run them.** Record the counts in the ledger. They may already pass after Tasks 2 and 3, or they may fail.
- [ ] **Step 3: Tune, if needed.** Raise grace (up to easy 12 and normal 8), lower the cap, or raise the discount (up to easy 0.4 and normal 0.3), in that order. Re-run after each change. Only if those limits do not reach the targets, lower `DIFFICULTY_INCOME.easy`, and ledger it as a ruling. Never touch a hard value.
- [ ] **Step 4: Run every gate** (Global Constraints). Expected: all clean, and the suite is green, including the hard pin.
- [ ] **Step 5: Commit.** Message: "Campaign: easy and normal tuned to their targets".
