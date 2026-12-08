# Rare resources — design

Status: draft for approval · 2026-12-08 · step 2 of the World Campaign build order

## Intent

The map gets a few rare sites: deposits of goods no ordinary building
produces. Each site has to be found, since it stays hidden under fog
until someone sees it. You claim it by sending a Merchant to it. The
Merchant sets up a Trading Camp on the site, and while the camp stands
it adds goods straight to your stockpile and gives a lasting bonus.

Why: the player asked for rare items that help their resources or their
progress through the ages, found on the map and collected by a merchant.
Sites also give the map places worth fighting over away from cities, and
later the World Campaign will value provinces by the sites they hold.

This feature belongs to the normal game: skirmish matches get it now, and
campaign battles will use it later.

## Goals

- Rare sites on every generated map, hidden until explored.
- A new land unit, the **Merchant**, trained at the Market, which walks to a
  site and deploys a **Trading Camp** on it.
- While a camp stands, its owner gets:
  - a steady income of the site's good, added directly and not carried home;
  - the good's lasting bonus.
- A camp can be set up in your own land, neutral land or enemy land. It can
  be attacked and destroyed like any building. Destroying it frees the site
  for anyone.
- Our own list of goods, names, effects and art.
- The AI trains Merchants and works sites.

## Non-goals

- Caravans and merchant ships do not change. They keep running between your
  own cities and docks, and they have nothing to do with rare sites.
- No sites at sea.
- A camp cannot be captured, packed up or moved. It stands until it is
  destroyed, and taking the city whose borders it is in destroys it.
- Nothing campaign-specific yet: province values come with the campaign
  core (step 3).

## Anti-goals (a failure even if it works)

- **A single good that decides matches.** Bonuses stay modest, in the same
  range as the poultry and cattle farm bonuses.
- **Copying the reference game.** That means the other game's list of
  resources, its names, its icons or its art. The player's screenshot (a
  merchant with a pack animal beside a deposit and a camp) is inspiration
  for the idea only.
- **Breaking determinism or old saves.** Replays and saves must come out
  identical, and older saves load with no sites.

## Decided with the player

- The Merchant goes to the site and deploys a camp there. Nothing is
  carried back, so no caravan is involved.
- A camp can be in your own territory or in enemy territory.
- Approach: the camp is a real building (see Approaches).
- When a city is captured, any trading camp inside its borders is destroyed
  in the fighting and its site becomes free. The camp does not change hands.
- Goods open up with the ages: some can be worked early, others only in
  later ages.

## How it works today (what this touches)

- **Resources:**
  - Resources are `food`, `timber`, `metal`, `knowledge` and `oil`.
  - Rates are per minute. A worker gathers 25 a minute (`WORKER_RATE`), and
    gathering is clamped by the commerce limit (`capFor`, `commerceCap`).
  - Trade income is banked directly and is not limited (`economy/trade.ts`).
- **Research and ages:**
  - Research is bought instantly with a cost (`researchCost`, scaled by
    Science).
  - Entering a new age is bought with `ageAdvanceCost`.
- **Buildings and placement:**
  - Buildings are entities (`Building` in `sim/world.ts`).
  - `placeBuilding` stamps the footprint, and `checkPlacement` holds the
    territory and terrain rules.
- **The Market** (`market`, from the Classical Age) trains `caravan`.
- **The `merchant` unit kind already exists:** it is the merchant ship. The
  new land unit needs a different internal kind, though players see it
  named "Merchant".
- **Fog:** `world.explored` (per player) holds what has been seen. The
  renderer already hides unexplored ground.
- **The map** is generated from the seed in `sim/map/generate.ts`. Oil seeps
  are its nearest precedent: one inside each home border, plus a few out in
  the contested land.
- **Saves:** `serializeWorld` saves plain data, and `SAVE_VERSION` is 3.

## Approaches

1. **The camp is a real building (chosen).** The Merchant is used up when it
   deploys, and a Trading Camp building appears on the site. The camp gets
   hit points, being attacked, fog, selection, the info panel and art for
   each age from the existing building systems. Sites themselves are plain
   map data generated with the map. Cost: one new building kind, one new
   unit kind and one new order.
2. **The Merchant stays a unit in a deployed mode.** It's flexible, because
   it could pack up and move. But a unit pretending to be a building would
   need special cases in targeting, fog, the panel and saves.
3. **The site is a neutral building that changes hands.** There's no separate
   camp. But the deposit itself would become destroyable and ownable, and the
   art couldn't show an empty deposit apart from a worked one.

The player picked 1.

## The design

### Sites

- **Data:**
  - `world.sites` is a plain array of `{ good, tx, ty }`.
  - Each site is a 2×2 footprint on passable land.
  - Sites are generated with the map from the match seed, saved with the
    world, and absent from old saves (treated as `[]`).
- **Ground:** a site's tiles stay walkable while it is free. The deposit is
  drawn on the ground, like an oil seep.
- **How many:** about 2 to 3 per player.
  - Each seat gets one site a fair distance outside its home border. Use the
    same rotation and mirroring the generator uses for seats (`orbit`), so no
    seat is luckier.
  - A few more go in the contested land between seats.
  - No site goes inside a starting home border.
- **Which goods:**
  - Drawn from the list below, seeded.
  - The per-seat sites give every seat the same good at a similar distance.
  - Contested sites can be any good.
  - Goods from the Enlightenment onward (Gold, Rare Earths, Lithium) are
    only placed in the contested land.
  - Every site is on the map from the start, whatever its good's age. The
    match's mix should include goods from early, middle and late ages.
- **Finding:** a site is drawn for a player only once its cell is in that
  player's `explored`. The minimap marks known sites with a small diamond.
- **Opening with the ages (my call):** a site can be seen as soon as it is
  explored. A camp can only be set up on it once the player has reached its
  good's age. Before that, the tooltip says "Needs the Gunpowder Age" (for
  example), and the deposit looks faded to that player. That lets a player
  find a late site early and plan to take it, rather than the site
  appearing out of nowhere.
- **Who can see what:** fog also hides a camp's owner, like any building.

### The Merchant (new land unit)

- **Trained at:** the Market, from the Classical Age.
- **Proposed stats:**
  - Cost: food 80, timber 60.
  - Train time: 12 s.
  - Hit points: 60.
  - Speed: 2.6.
  - Sight: 6.
  - It doesn't fight.
- **Names:** "Merchant" in every age. The model changes:
  - a trader leading a pack animal up to the Enlightenment;
  - a small delivery van from the Industrial Age.
- **Order `deploy { site }`:** right-clicking a free, known site with
  Merchants selected sends one of them to deploy. If several are selected,
  only the nearest goes and the rest stay put.
- **The deploy order is refused at once** if the site's good needs a later
  age than the player has: "Saltpetre needs the Gunpowder Age".
- **On arrival:**
  - The site may now be taken. If so, the Merchant stops and the player gets
    the notice "That site is already taken".
  - Otherwise the Merchant is removed and a finished Trading Camp is placed
    on the site's footprint for its owner. This happens in the same tick, so
    the result is deterministic.
- **Attrition:** the Merchant is a unit. It suffers attrition in enemy land
  like any other unit, and an escort with supply protects it.

### The Trading Camp (new building)

- **Placement:** only ever made by a deploy, never from the build menu. It
  skips the territory rule: any territory is allowed.
- **Footprint:** the 2×2 site.
- **Proposed stats:**
  - Hit points: 500.
  - No attack and no training.
  - It does not extend borders, and it does not count as a city for victory.
- **Damage:** it can be attacked and repaired like any building. When it is
  destroyed, the site becomes free again and its owner gets the notice
  "Your trading camp (Jade) was destroyed".
- **City captured:** when `captureCity` hands a city's buildings to the
  captor, any trading camp inside its border radius is destroyed instead,
  with the same notice, and its site becomes free.
- **Owner eliminated:** the camps of a player who is eliminated are destroyed
  and their sites freed.
- **Not part of a city:** camps do not count toward Large City promotion
  (`distinctKindsInRadius`).
- **Site tiles:** no other building may be placed on a site's footprint,
  whether or not it is taken. A unit standing on the footprint when a camp
  appears is pushed off, as with any new building.
- **While it stands and is finished, its owner gets:**
  - **Income:** `30 + 5 × age` a minute of the good's resource, banked
    directly each tick and outside the commerce limit, like trade income.
    Gold pays a third of that in each of food, timber and metal. Rare Earths
    pay half in metal and half in oil.
  - **The bonus:** the good's lasting bonus, while the owner has at least one
    standing camp on that good.
- **Duplicate and mixed goods:**
  - A second camp on the same good adds its income but not a second bonus.
  - Different goods' bonuses stack. Percentages multiply.
- **Sabotage (my call):** a camp that a spy has sabotaged pays no income
  until the sabotage wears off, as with other buildings. It keeps its bonus,
  so the bonus check is simply "a standing, finished camp on that good", and
  prices don't flicker during a sabotage.
- **Look:** tents, crates and bales round a small fire, with a pack animal
  tethered. It changes with the age, from tents to timber sheds to prefab
  units, and it carries the owner's flag. The deposit stays visible around
  it.

### The goods

Goods open up with the ages. A camp can be set up once the player reaches
the age shown. The Merchant itself comes from the Classical Age, which is
when the Market opens.

| Good | Opens in | Income | Lasting bonus |
|---|---|---|---|
| Spice | Classical | food | +10% food gathered (raw rate) |
| Ironwood | Classical | timber | buildings cost 10% less timber |
| Wild Horses | Classical | food | cavalry costs 15% less to train |
| Tin | Medieval | metal | +10% metal gathered (raw rate) |
| Papyrus | Medieval | knowledge | research costs 10% less |
| Jade | Gunpowder | knowledge | entering a new age costs 10% less |
| Saltpetre | Gunpowder | metal | siege units deal +10% damage |
| Gold | Enlightenment | food, timber and metal | commerce limit +10% |
| Rare Earths | Industrial | metal and oil | entering a new age costs 15% less |
| Lithium | Modern | oil | aircraft (fighter, bomber, gunship) cost 10% less to train |

- Lithium is new, added so the late ages also have a good to open.

- "Research 15% faster" from the earlier list became "research costs 10%
  less", because research here is bought instantly.
- Where each bonus applies:
  - Gathering bonuses: the raw rate in `updateEconomy`, as `farmYield` does.
  - Cost bonuses: `buildCost`, `researchCost`, `ageAdvanceCost`, and one unit
    training cost path. Training cost is read directly from `UNIT_DEFS` in
    `commands.ts` and the AI today, so it needs a single `unitCost(player,
    kind)`.
  - Refunds: cancelling training refunds what was actually paid, not the
    list price. Record the price on the queue entry, so that queueing at a
    discount and then cancelling can't make a profit.
  - Wild Horses applies to the `cavalry` unit kind in every age, tanks
    included.
  - Damage: the siege damage multiplier in combat.
  - Commerce limit: `capFor`.

### Interface

- **Panel:**
  - Selecting a Merchant shows "Right-click a rare site to set up camp".
  - Selecting a Trading Camp shows its good, its income a minute and its
    bonus. It shows "(already counted)" when another camp of the same good
    gives the bonus.
- **Tooltip:** hovering a known site shows its good, its bonus and who holds
  it, if anyone.
- **Top bar:** a small row of icons for the goods you hold, each with a
  tooltip naming its bonus.
- **Feedback:** the cursor shows "deploy" over a free site when Merchants are
  selected. A rejected deploy shows the usual reject notice.

### AI

- Once it has a Market, the AI trains one Merchant at a time while there is a
  free known site that its age allows and that is not in enemy territory. It
  sends the Merchant to the nearest one.
- It values enemy camps a little as attack targets.
- It counts its own sites' income in its plans (`projectedRates`).
- Otherwise the AI is unchanged. Its scouts already explore, which is how it
  finds sites.

### Saves and determinism

- Sites and camps are plain data. Camps are ordinary buildings with a
  `good` field.
- The camp's good is the site's good. The site is looked up by footprint,
  and the camp stores the good too for the panel.
- Sites are generated in a fixed order from the seed.
- Income, the bonus and the deploy are all handled in ascending id order.
- Older saves have no `sites` and load with none.
- `sites` is an optional field, so `SAVE_VERSION` stays at 3.
- Replays are only used by tests, so "identical replays" has to hold for new
  matches only.

### Dev scenario

`?demo=rare`: every good's site near home, with a few camps already set up,
for the visual check, like `?demo=farms`.

## Left to the builder

- Internal names for the new unit kind, building kind and order. They must
  not reuse `merchant`, which is the ship.
- Exactly where sites go on continent and island maps, within the fairness
  rule above. On islands, contested sites go on the middle islands.
- The deposit art for each good and the minimap marker, in the project's
  existing 3D-to-sprite style.
- How the tooltip and the top-bar icons are laid out in the HUD.
- Fine-tuning the stats above after play (cost, hit points, income formula).
  The goods' bonus percentages are fixed by this design.
