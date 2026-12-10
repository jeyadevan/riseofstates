# Air defence: anti-aircraft and the SAM site

Status: draft, for the user's approval.

## Intent

In the late ages, aircraft have no real counter. Today only fighters, ranged
infantry, city and fort fire, and warships can hit them, and all but fighters
do so at 0.7 damage (`GROUND_VS_AIR`). The user wants proper air defence for
the advanced ages: a **SAM installation** that shoots down aircraft, and
**anti-aircraft** units, so a base and an army on the move can both stand up
to fighters, bombers and gunships.

The user's reference screenshots show a twin missile launcher on a platform
ringed with sandbags and ammunition crates, flak guns in sandbag pits, and
trucks and half-tracks carrying guns or missile racks. They are from a
commercial game and serve only as reference for the idea and the realistic
style: every model is our own (project rule: original art only).

## Goals

1. **SAM site**, a new building from the Modern age (age 6), when bombers and
   gunships arrive. It fires only at aircraft (fighters, bombers, gunships),
   with long range. It never fires at ground units, ships or buildings, and
   never at nuclear missiles (the user's rule; `canHit` already makes a
   missile untouchable, and that stays).
2. **Anti-aircraft**, one new unit from the Industrial age (age 5), when
   fighters arrive, trained at the Siege Works. Like every unit, it changes
   name, look and stats with its tier:
   - tier 5: **Flak Gun**, a towed gun that sets up in a sandbag pit;
   - tier 6: **Flak Half-track**, a half-track with twin guns;
   - tier 7: **Missile Truck**, a truck with a missile rack.
   It fires only at aircraft, and hard.
3. **Balance:** air defence beats aircraft that come to it, and aircraft
   still have a job. Targets, measured in a sim test of a standing fight with
   both sides at tier 6:
   - 4 anti-aircraft units beat 4 bombers attacking them, with at least 2
     anti-aircraft left;
   - 4 anti-aircraft units beat 4 gunships attacking them;
   - a SAM site alone shoots down at least 2 of 4 bombers sent at it before
     they destroy it;
   - 4 heavy infantry beat 4 anti-aircraft units (they cannot fire back), so
     an anti-aircraft unit needs an escort.
   The same targets hold at tier 7 (stealth aircraft against the Missile
   Truck). Building fire does not grow with the age today, so the SAM site
   needs a way to keep up at tier 7.
4. **The AI uses them.** It trains anti-aircraft at the Siege Works when the
   enemy has aircraft, about one for every two enemy aircraft, up to a cap.
   It builds one SAM site near its home city once it is in the Modern age
   and the enemy has aircraft.
5. **Original art, sound and text:**
   - three anti-aircraft models and a SAM site model, made in the existing
     three.js studio and pre-rendered to sprites in the eight directions,
     with team colour;
   - a gun sound for the flak guns and a launch sound for the missiles;
   - shot effects: tracers for the flak guns, a short missile trail for the
     missile truck and the SAM site;
   - build-menu and train-menu entries with help notes that say "fires only
     at aircraft".

## Non-goals

- Shooting down nuclear missiles (the user's rule).
- The World Campaign: its armies have no aircraft (`CampaignUnit` has no air
  kinds), so air defence does not enter campaign armies or recruiting.
- Changing how fighters, ranged infantry, cities, forts or warships hit
  aircraft today.
- New research or a tech that unlocks air defence: the age is the gate.

## Anti-goals

- Anti-aircraft that is also good against ground troops. It would become the
  best unit in the late game; it hits nothing but aircraft.
- Air defence so strong that aircraft are pointless (goal 3 keeps both
  sides of that).
- Art that copies the reference game's models, colours or layout.

## Approaches

1. **SAM site plus one anti-aircraft unit that changes with the ages
   (chosen by the user).** This follows the game's existing pattern, where a
   unit upgrades in place, as the Biplane becomes a Jet Fighter. It means one
   new unit kind, one new building kind and four models.
2. SAM site only, with cities and forts made better against aircraft. It is
   the cheapest, but it leaves an army in the field with no cover. Not chosen.
3. SAM site plus three separate units (flak gun, half-track, missile truck),
   each with its own price and role. It means three times the balancing and
   AI work for little real difference. Not chosen.

## Decided (the user's choices)

- The SAM site attacks aircraft (fighters, bombers, gunships), and does not
  attack nuclear missiles.
- Approach 1.
- No cap on SAM sites: a player builds as many as they can afford, like
  forts. Price and balance keep aircraft worthwhile, so goal 3 adds a target
  with several sites: 8 bombers sent at a city guarded by 2 SAM sites bring
  the city down (reduced), losing at
  least half of their number.

## My calls (correct me if wrong)

- **Names and ages:** Flak Gun / Flak Half-track / Missile Truck at ages
  5 / 6 / 7; the SAM site from age 6.
- **Where it is trained:** the Siege Works, which already trains the guns.
- **Starting numbers**, to be tuned to goal 3:
  - anti-aircraft: hp 120, damage 10, range 6, period 1.2, sight 9,
    speed 2.4, cost metal 80 and oil 40, train time 14 s, population 1, with
    a new multiplier `AA_VS_AIR` of 2.5 (fighters have 2);
  - SAM site: size 2, hp 900, cost metal 150 and oil 100, build time 24 s,
    attack damage 30, range 10, period 2.
- **The Flak Gun** moves like any unit (no pack and unpack step).
- **AI cap:** at most 6 anti-aircraft units.
- **What the AI knows:** it counts the enemy aircraft it can see now, as its
  fighter rule does, and builds the SAM site once it sees an enemy aircraft
  or airfield. No fog cheat, and no new saved AI state. Units already trained
  are never disbanded, so a count that drops when aircraft fly off only pauses
  training.
- **What the AI does with its anti-aircraft:** they march with the army as
  escorts, but do not count toward the army size it waits for before an
  attack (`armyTarget`) or toward its strength comparison, since they cannot
  hit ground troops.
- **World Campaign battles:** air defence is available wherever aircraft
  are; no special campaign rule.
- **SAM sight:** the SAM site sees at least as far as it fires (buildings
  see 8 tiles today).
- **The starting numbers are a first guess.** The reviewer worked out that
  at tier 6 the starting SAM site dies to about 5 bomber hits after landing
  about 3 shots, so goal 3 will need real tuning.

## Left to the builder

- Internal names for the new kinds (for example `antiAir` and `samSite`).
- How the air-only rule is expressed in `canHit`, `damageMultiplier` and the
  building-fire loop, as long as a SAM site and an anti-aircraft unit can
  never pick a target that is not an aircraft.
- Model details, within the descriptions above and the visual direction.
- Exact numbers, within goal 3's targets.
- Keeping existing tests green and the battle-setup hash unchanged; if a new
  kind must change the hash, say why in the plan.
