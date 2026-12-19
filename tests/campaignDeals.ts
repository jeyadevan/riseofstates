/** Tests: a rival at peace with the player, for deals. */
import { neighbourPowers } from '../src/campaign/diplomacy';
import { newCampaign } from '../src/campaign/generate';
import type { Campaign, Province } from '../src/campaign/types';
import { campaignSetupFrom } from '../src/ui/CampaignStart';

const links = (p: Province) => [...p.land, ...p.sea];

/**
 * A normal campaign with every garrison emptied, the player's turn, and a
 * rival `a` bordering the player's province `p` at `q`, at peace with the
 * player. `b` is another rival beside `a`, if there is one.
 */
export function dealSetup(seed = 1, difficulty: 'easy' | 'normal' | 'hard' = 'normal') {
  const c = newCampaign(campaignSetupFrom('traders', 4, difficulty, 0, seed));
  for (const r of c.provinces) {
    r.garrison = {};
    r.fresh = {};
  }
  const rival = (j: number) => c.powers[c.provinces[j]!.owner]!.ai !== null && !c.powers[c.provinces[j]!.owner]!.free;
  const p = c.provinces.find((r) => r.owner === 0 && r.level !== 3 && links(r).some(rival))!;
  const q = c.provinces[links(p).find(rival)!]!;
  const a = c.powers[q.owner]!;
  a.nation = c.powers[0]!.nation;
  c.turn = 0;
  c.treaties.push({ power: a.id, payer: -1, since: 0, breaker: -1 });
  const b = neighbourPowers(c, a.id).find((n) => n !== 0 && n !== a.id && !c.powers[n]!.free);
  return { c, p, q, a, b };
}

/** Runs `f` in `power`'s turn, then gives the turn back to the player. */
export function inTurn<T>(c: Campaign, power: number, f: () => T): T {
  c.turn = power;
  const out = f();
  c.turn = 0;
  return out;
}
