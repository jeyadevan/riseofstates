/** Tests: a rival about to attack the player. */
import { capOf } from '../src/campaign/army';
import { firstRaid } from '../src/campaign/diplomacy';
import { newCampaign } from '../src/campaign/generate';
import type { Province } from '../src/campaign/types';
import type { AiDifficulty } from '../src/sim/types';
import { campaignSetupFrom } from '../src/ui/CampaignStart';

const links = (q: Province) => [...q.land, ...q.sea];

/**
 * A campaign past its breathing period where rival 1 holds `q`, full of
 * heavy infantry, beside the player's `p` (held well enough to need a battle), and every other
 * province beside rival 1's is too strong to attack: the rival's best attack
 * is on `p`.
 */
export function threatened(d: AiDifficulty = 'normal', seed = 4) {
  const c = newCampaign(campaignSetupFrom('traders', 5, d, 0, seed));
  c.round = Math.max(c.round, firstRaid(c));
  const p = c.provinces.find((x) => x.owner === 0 && x.level !== 3 && links(x).some((j) => c.provinces[j]!.owner !== 0))!;
  const q = c.provinces[links(p).find((j) => c.provinces[j]!.owner !== 0)!]!;
  Object.assign(q, { owner: 1, level: 1, forts: 0, fresh: {} });
  q.garrison = { heavy: capOf(c, q) };
  Object.assign(p, { garrison: { heavy: 14 }, forts: 0, fresh: {} });
  for (const x of c.provinces) {
    if (x.owner !== 1 || x.id === q.id) continue;
    x.garrison = {};
  }
  for (const x of c.provinces)
    if (x.owner !== 1 && x.id !== p.id && c.provinces.some((y) => y.owner === 1 && links(y).includes(x.id))) {
      x.garrison = { heavy: capOf(c, x) };
      x.forts = 3;
    }
  c.turn = 1;
  c.powers[1]!.attacked = false;
  c.powers[1]!.treasury = 0;
  return { c, p, q, att: c.powers[1]!.name };
}

