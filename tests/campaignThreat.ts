/** Tests: a rival about to attack the player. */
import { aiTurn } from '../src/campaign/ai';
import { capOf } from '../src/campaign/army';
import { AMBUSH_SHARE } from '../src/campaign/config';
import { firstRaid } from '../src/campaign/diplomacy';
import { newCampaign } from '../src/campaign/generate';
import { applyCampaignCommand } from '../src/campaign/rules';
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

/**
 * The player's turn after rival 1 mustered against `p` (or, with `ally`, against
 * `p` made an ally's), with four light infantry ready in `src`, the player's
 * province beside `p`.
 */
export function warned(ally = false) {
  const s = threatened();
  const { c, p, q } = s;
  const src = c.provinces[links(p).find((j) => j !== q.id && c.provinces[j]!.owner === 0) ?? links(p).find((j) => j !== q.id)!]!;
  Object.assign(src, { owner: 0, garrison: { light: 4 }, fresh: {} });
  if (ally) {
    p.owner = 2;
    c.allies = [2];
    if (!applyCampaignCommand(c, 1, { kind: 'muster', from: q.id, to: p.id, army: { heavy: 20 } }).ok) throw new Error('No muster');
  } else aiTurn(c, 1);
  if (c.musters.length !== 1) throw new Error('No muster');
  p.garrison = { heavy: 2 };
  c.turn = 0;
  const m = c.musters[0]!;
  const van = Math.ceil(AMBUSH_SHARE * (m.army.heavy ?? 0));
  const send = () => applyCampaignCommand(c, 0, { kind: 'relief', to: p.id, from: src.id, army: { light: 4 } });
  return { ...s, src, m, van, send, held: q.garrison.heavy ?? 0 };
}
