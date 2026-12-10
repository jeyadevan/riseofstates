# Spy mission rules: a fixed band of spies (short design)

**Status:** approved in conversation, 2026-12-10. A small change.

## Intent

A spy mission should be a puzzle you play with the spies you were given,
not a stream of free replacements. The user asked for 8 spies by default,
no spies trained during the mission, and the mission lost when every spy is
dead. They then asked to make it "easier for the user and harder for the AI".

## The rules

**The player's spy mission (you spy on an AI province):**
- You start with **8 spies** in front of the hideout.
- No spies can be trained during the mission. The hideout trains nothing.
- The mission is lost the moment every spy is dead, even if soldiers you
  turned are still alive.
- Your spies keep their 15 s rest (`SPY_MISSION_COOLDOWN`, unchanged).

**The AI's spy raid (an AI spies on your province):**
- The same rules apply: no training, and it is lost when every spy is dead.
- It keeps **5 spies** and its 90 s rest (`SPY_RAID_COOLDOWN`, unchanged).

**For both sides:**
- The hideout is still where the spies start and where turned soldiers
  walk back to. It no longer trains, and losing it decides nothing.
- Capturing the city still wins. The clock running out still loses.
- End texts for the 'exposed' reason: "Every spy is lost." for the spy
  side and "Every spy is caught." for the defender.
- Every text that mentions training spies, razing the hideout, or "Five
  spies" is updated. That covers the defender's prompt ("Hold out for 20:00,
  or catch every spy."), the spy side's line ("Eight spies and a hideout"
  or "Five spies and a hideout", depending on who spies) and the source
  comments.

## Approaches

1. **Split the count by side (chosen).** `SPY_MISSION_SPIES = 8` is the
   player's count, and a new `SPY_RAID_SPIES = 5` is the count for a side
   the AI plays. At spawn, the count is picked by `world.players[att].ai`.
   This is the same pattern step 9 used for the two rests, and it keeps
   the AI's raid as tuned.
2. **8 for both sides, with the AI's spies weakened elsewhere.** That would
   mean re-tuning the 90 s rest or the AI's targeting. It is more work and
   gives the AI three more spies against the player, which goes against
   "harder for the AI".
3. **A difficulty setting.** This is out of scope, and nothing asked for it.

## Non-goals

- No change to spy acts, reach, sight, bombs, or the rests.
- No change to fort spies outside spy missions: those can still be trained.

## Measurements the builder re-checks

- The careless-defender timing test (`tests/battle-enemy-spy.test.ts`)
  asserts that the defences hold at least 8 minutes and that the city falls
  within 20:00. The AI can no longer replace caught spies. If its raid now
  fails against a careless defender, that is the intended "harder for the
  AI": the test is changed to assert that the defences hold at least
  8 minutes and that the raid ends either way ('taken' or 'exposed'). The
  test's comment records what was measured.
- The battle-setup hash `e4bd53c1` must hold, because conquest setups do
  not change.

## Left to the builder

- What the hideout's train panel shows: an empty list is fine.
- The wording of the refusal when anyone tries to train in a mission. The
  suggested wording is "No spies can be trained during a spy mission".
