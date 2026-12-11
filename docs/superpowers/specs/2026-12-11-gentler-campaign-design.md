# A gentler world campaign on easy and normal (short design)

**Status:** approach chosen in conversation, 2026-12-11; awaiting approval of this document.

## Intent

On the world-campaign map, AI powers take the player over too easily, and the
player falls behind in age early and never catches up. A player who cannot
win loses interest. On easy and normal, the map should favour the player
enough to give them a real chance to win. Hard stays exactly as it is.

## What was measured (before)

The simulations used 36 campaigns: 5 rivals, a start in the Ancient Age,
seeds 1 to 6, each difficulty, and two stand-in players. The "passive"
player only ends turns. The "AI-like" player plays the normal AI's own
turn rules.

- The leading AI reaches age 3 or 4 by round 10 and age 7 by about round 20.
- On normal, the AI-like player lost 4 of 6 games, mostly in rounds 14 to 17,
  and once in round 2.
- On easy, the AI-like player lost 2 of 6. The passive player stays in age 0,
  and loses 4 of 6 games between round 25 and round 53.
- On hard, the AI-like player lost 3 of 6, and the passive player lost 6 of 6.

The probe is at `C:/Users/subha/AppData/Local/Temp/claude/s/607980423380/scratchpad/zz-probe.test.ts`.
It is outside the repo. The builder turns it into the balance test below.

## Goals

These are the targets the balance test asserts, on seeds 1 to 6 with 5 rivals,
starting in the Ancient Age:

- **Normal:** the AI-like player has not lost by round 30 in at least 4 of 6 games.
- **Easy:** the AI-like player has not lost by round 30 in at least 5 of 6 games,
  and the passive player has not lost before round 15 in 6 of 6.
- **Hard:** every outcome (end, round, and the ages and provinces sampled every
  10 rounds) is identical to before the change. This is pinned from the
  "before" run.

## Non-goals and anti-goals

- No change to real-time battles: neither the battle AI nor the fought
  campaign battles.
- No change on hard, and no change to AI-against-AI play.
- **Anti-goal:** the AI must not cheat or stop playing. It still ages, fights
  other AIs, and attacks the player when the rules allow it.
- **Anti-goal:** winning should not feel handed out. Every rule is fixed and
  predictable, and nothing adjusts itself behind the scenes.

## Approaches

- **A. Retune the existing numbers**, such as AI income and attack odds.
  This is blunt: it does not stop the early rush, several AIs attacking at
  once, or the age gap.
- **B. Protection rules for the player, set per difficulty (chosen).** Each
  one targets a cause the measurements showed.
- **C. Automatic easing as the player loses ground.** This was rejected
  because it is invisible, so wins can feel handed out, and it is hard to
  test.

## The rules

Each value is a per-difficulty table in `src/campaign/config.ts`. The hard
entries switch the rule off. The starting values are below, and the builder
tunes easy and normal to meet the goals.

1. **Breathing period.** Before round `GRACE_ROUNDS` (easy 8, normal 5,
   hard 0), no AI power attacks a province of the player's or sends spies
   into one. AI powers still fight each other.
2. **No pile-ons.** At most `HUMAN_ATTACKS_PER_ROUND` AI attacks and spy
   missions against the player per round (easy 1, normal 2, hard unlimited).
   The campaign keeps a counter for the current round. The save format goes
   up one version, and older saves load with the counter at zero.
3. **Catch-up ages.** The player's next age costs `CATCH_UP_DISCOUNT` less
   for each age the player is behind the most advanced power still in the
   game (easy 30%, normal 20%, hard 0). The discount is capped at 60%. It
   applies to the player's price only, through `ageCost`. The AI's prices
   stay the same.
4. **A visible target.** The research button in the top bar also shows
   "Next age in N rounds" when the player cannot afford it yet. N is the
   rounds needed at the current income with nothing else spent. It shows
   "now" when affordable. This appears on every difficulty, because it is
   only information.

If the goals are still missed after reasonable tuning of rules 1 to 3, a
lower AI income on easy (`DIFFICULTY_INCOME.easy` below 0.8) is the
fallback. The builder ledgers it if used.

## Left to the builder

- The exact tuned values, inside the spirit of the starting ones.
- Where the counter lives, and how it resets when the round changes.
- The wording of the top-bar line, within "Next age in N rounds" and "now".
