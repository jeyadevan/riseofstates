# World Campaign: warnings of attack and the rescues they open. Design

Status: for approval, 2026-12-18. Easy and normal campaigns only; hard plays as before.

## Intent

The user sees the rescue operation as one of the player's own tactics: "rescue operation is also one of game tactics. play by user. If the enemy going to attack the province, then it should be a next game play for player. rescue operation cannot be perform by ai".

Today a rescue happens only after the player makes an ally and asks it for help. The user could not find it. They want rescues to come out of the war itself:

1. When an enemy is about to attack one of the player's provinces, the player can run a rescue to hold it.
2. When an enemy is about to attack an ally's province, the player can run a rescue for the ally.

The user approved this reading (2026-12-18):

- A rescue is the player's tactic only. AI powers never run rescues.
- An attack on the player, or on an ally next to the player, is announced a turn ahead. The player's next turn is the chance to answer it with a rescue.
- The rescue is a real-time battle the player plays. It has a Fight button and no Auto-resolve (my call: the user's "play by user" and "cannot be performed by AI"; a player who does not want to fight ignores the warning).
- It is optional. Ignored, the attack comes as it does today.
- At most one rescue a turn.
- Hard is unchanged: rivals attack there without warning.
- Today's rescue (asking an ally for help) stays as it is.

## Goals

- **Warnings.** On easy and normal, a rival that picks one of the player's provinces, or an ally's province next to one of the player's, does not attack at once. It musters: it names the province it attacks from, the province it attacks and the army, and attacks on its next turn. The player's turn report says so ("Shathene is massing 6–10 troops at Hisvale to attack Tharkis next turn."), and the map marks the threatened province.
- **The rescue.** On their turn, the player opens the threatened province and finds a **Rescue** section: choose one of their provinces next to it and the units to send as a relief column. **Start the rescue** opens the battle prompt with **Fight** only.
- **The battle** reuses the rescue battle: the threatened city, a road, the relief column starting at the far end, and the enemy's vanguard on the road. Win: at least half the column's soldiers (rounded up) reach the city within 20:00. Lose: too few left to make it, the city taken, or the clock runs out. Retreat counts as a loss.
- **What winning gives:**
  - The soldiers who reached the city join its garrison (as many as it has room for; the rest go back to the province they came from).
  - The enemy's attack is broken: the muster ends and the rival does not attack there next turn. This is what a rescue buys that a plain move cannot.
  - For an ally: the soldiers who arrive join the ally's garrison, and the ally pays a reward into the player's Treasury.
- **Losing:** nothing arrives; the column's survivors go back where they came from. The attack comes next turn, less the vanguard's losses.
- **Either way** the vanguard's losses come off the rival's mustered army and its garrison.
- **A rescue is not an attack.** It does not use the turn's one attack, and it does not cost the bonus for a turn without one (my call: it is a defence).

## Non-goals

- AI powers running rescues, or AI powers being warned of each other's attacks. Musters happen only for attacks on the player or on an ally province bordering the player. Attacks between rivals stay immediate, so all-AI play and its balance runs do not change.
- Auto-resolving a rescue.
- Supplies in a rescue. The column is soldiers only (my call: the player rarely holds wagons, and stores do nothing for a defence).
- Warnings of spy missions.
- Changing the existing defence battle, or the existing ask-an-ally rescue.
- Hard.

## Anti-goals

- **Warnings that lie.** A warning names a muster the rival has committed to. It is called off only for a plain reason the report states: the rescue broke it, peace or a truce came, the province it attacks from or the one it attacks changed hands, the ally is no longer the player's ally, or the army is gone.
- **Busywork.** A rescue is optional and capped at one a turn; ignoring every warning plays like today.
- **An easier Hard.** Hard gets no musters.
- **Easy or normal knocked off their balance targets.** A turn's notice helps the player even without rescues (they can move troops in). The balance tests' targets for easy and normal must still hold; if not, the musters' numbers are tuned, not the targets.

## Approaches

1. **Muster a turn ahead, and a rescue as a variant of the existing rescue battle (chosen).** A rival commits to the attack and executes it next turn; the relief column uses the existing rescue battle (road, column, clock, arrivals) with a third cargo, soldiers. Honest warnings, little new battle code.
2. **Warnings predicted from what a rival would do, without committing it.** Cheaper in the AI, but the warning could be wrong half the time, which the anti-goals rule out.
3. **A relief force arriving inside the defence battle.** The user wants the rescue as the next play before the attack, not as part of the defence.

## How it works (for the builder)

- **Setup switch** `CampaignSetup.warnings?: true`, set by `campaignSetupFrom` for easy and normal only, like the other new-campaign switches. Campaigns saved before it have none. Save version 16.
- **Campaign data:** `musters: { attacker, from, to, army, round }[]` and `rescuedRound` (one rescue a turn). Saved and loaded; older saves get none.
- **The rival's turn** (in `aiTurn`, step 5): if it has a muster due, it attacks with it first (army: what was mustered, cut to what is still movable there), or drops it for one of the stated reasons, logged. Otherwise, when the attack it picks targets the player or an ally province bordering the player, and the setup has warnings, it records a muster instead of attacking; that counts as its attack for the turn and for the player's raid limit. A muster's army is not moved away in the rival's move step.
- **The command** `{ kind: 'relief', to, from, army }`: the player's, on their own turn, once a turn; `to` is threatened by a muster and is the player's or an ally's; `from` is the player's province next to `to` (not `to` itself); the army is ready units there. It opens a pending battle of kind `'rescue'` with the vanguard (`AMBUSH_SHARE` of the mustered army, at least one) as the attacker's army and the column as the convoy.
- **The sim's rescue** gets `cargo: 'relief'`: the convoy is soldiers, `need` is half of them rounded up, and the win and loss checks count arrived soldiers.
- **Settling:** as above, through the existing `applyBattleResult` path for rescues. The ally's reward is a new config number (per arrived soldier), my call to tune.
- **The view:** the turn report line, a map mark on the threatened province, a line on its panel ("Shathene attacks from Hisvale next turn with 6–10 troops."), and the Rescue section with the same from-province choice and steppers as the Attack section, its button, and why it is unavailable when it is.
- **The prompt** for a relief rescue says the goal ("Bring 4 of 7 soldiers into Tharkis within 20:00. Win, and Shathene's attack is broken.") and shows Fight only.

## Checks

- Unit tests for the rules, the muster and its reasons to be called off, the command's refusals, settling a win and a loss, saves, and the panel and prompt text.
- Hard pinned: the hard balance runs come out exactly as before.
- Balance runs for easy and normal with the existing policies; a simple "rescuer" policy to see that a player who answers warnings does better, not wildly better.
- A browser check: a warning, the Rescue section, Fight, and the battle opening with the column on the road.

## Left to the builder

The exact report and panel wording, where the map mark sits, the ally reward number, and how far the column starts from the city (the existing rescue distance).
