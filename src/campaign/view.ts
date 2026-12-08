/**
 * What the campaign screen shows, worked out from the campaign: the top
 * bar, the selected province's panel, and which neighbours an army can go
 * to. DOM-free; every "why not" is the rules' own refusal.
 */
import { AGE_NAMES, RARE_GOODS, UNIT_DEFS } from '../sim/config';
import { ageCost, armySize, capOf, fortCost, income, unitCost, validateCampaignCommand, type CampaignCommand } from './rules';
import { CAMPAIGN_UNITS, type Army, type Campaign, type CampaignUnit } from './types';

export interface TopBar {
  turn: number;
  treasury: number;
  income: number;
  ageName: string;
  nextAge: { name: string; cost: number; ok: boolean } | null;
  attackUsed: boolean;
}

/** `ready`: how many may move or attack this turn. */
export interface UnitRow {
  kind: CampaignUnit;
  name: string;
  count: number;
  ready: number;
}

/** `why`: the refusal when not even one can be recruited. */
export interface RecruitRow {
  kind: CampaignUnit;
  name: string;
  cost: number;
  most: number;
  why: string | null;
}

export interface ProvinceView {
  id: number;
  name: string;
  owner: string;
  ownerId: number;
  mine: boolean;
  level: 'Capital' | 'Rare site' | 'Province';
  /** "Spice", or "Spice (pays from the Classical Age)" while the owner's age has not opened it. */
  good: string | null;
  forts: number;
  garrison: UnitRow[];
  /** Your provinces only: the kinds your age allows. */
  recruit: RecruitRow[];
  /** null on another power's province. */
  fortify: { cost: number; why: string | null } | null;
}

export type Mark = 'move' | 'attack';

export function topBar(c: Campaign, power: number): TopBar {
  const p = c.powers[power]!;
  const cost = ageCost(c, power);
  return {
    turn: c.round,
    treasury: p.treasury,
    income: income(c, power),
    ageName: AGE_NAMES[p.age],
    nextAge: cost === null ? null : { name: AGE_NAMES[p.age + 1]!, cost, ok: p.treasury >= cost },
    attackUsed: p.attacked,
  };
}

const LEVEL = { 1: 'Province', 2: 'Rare site', 3: 'Capital' } as const;

export function provinceView(c: Campaign, power: number, id: number): ProvinceView {
  const q = c.provinces[id]!;
  const owner = c.powers[q.owner]!;
  const mine = q.owner === power;
  const garrison: UnitRow[] = [];
  for (const k of CAMPAIGN_UNITS) {
    const n = q.garrison[k] ?? 0;
    if (n > 0) garrison.push({ kind: k, name: UNIT_DEFS[k].names[owner.age], count: n, ready: n - (q.fresh[k] ?? 0) });
  }
  let good: string | null = null;
  if (q.good) {
    const g = RARE_GOODS[q.good];
    good = owner.age >= g.age ? g.name : `${g.name} (pays from the ${AGE_NAMES[g.age]} Age)`;
  }
  const me = c.powers[power]!;
  const recruit: RecruitRow[] = [];
  if (mine)
    for (const k of CAMPAIGN_UNITS) {
      if (UNIT_DEFS[k].minAge > me.age) continue;
      const cost = unitCost(c, power, k);
      const most = Math.max(0, Math.min(Math.floor(me.treasury / cost), capOf(q) - armySize(q.garrison)));
      const check = validateCampaignCommand(c, power, { kind: 'recruit', province: id, unit: k, count: 1 });
      recruit.push({ kind: k, name: UNIT_DEFS[k].names[me.age], cost, most, why: most < 1 && !check.ok ? check.reason : null });
    }
  let fortify: ProvinceView['fortify'] = null;
  if (mine) {
    const check = validateCampaignCommand(c, power, { kind: 'fortify', province: id });
    fortify = { cost: fortCost(c, power, id), why: check.ok ? null : check.reason };
  }
  return { id, name: q.name, owner: owner.name, ownerId: owner.id, mine, level: LEVEL[q.level], good, forts: q.forts, garrison, recruit, fortify };
}

/** The neighbours of your province `from` an army could go to: your own to move, others' to attack (until the turn's attack is used). */
export function neighbourMarks(c: Campaign, power: number, from: number): Map<number, Mark> {
  const marks = new Map<number, Mark>();
  const q = c.provinces[from];
  if (!q || q.owner !== power) return marks;
  const attacked = c.powers[power]!.attacked;
  for (const j of [...q.land, ...q.sea]) {
    if (c.provinces[j]!.owner === power) marks.set(j, 'move');
    else if (!attacked) marks.set(j, 'attack');
  }
  return marks;
}

export function orderFor(c: Campaign, power: number, from: number, to: number, army: Army): CampaignCommand | null {
  const q = c.provinces[from];
  const t = c.provinces[to];
  if (!q || !t || (!q.land.includes(to) && !q.sea.includes(to))) return null;
  return t.owner === power ? { kind: 'move', from, to, army } : { kind: 'attack', from, to, army };
}

/** The line that describes a saved campaign: "Turn 12, Medieval Age, 8 provinces". */
export function saveLine(c: Campaign): string {
  const human = Math.max(0, c.powers.findIndex((p) => p.ai === null));
  const held = c.provinces.filter((p) => p.owner === human).length;
  return `Turn ${c.round}, ${AGE_NAMES[c.powers[human]!.age]} Age, ${held} ${held === 1 ? 'province' : 'provinces'}`;
}

/** The province on grid cell (x, y); -1 for sea or outside the world. */
export function provinceAt(c: Campaign, x: number, y: number): number {
  const { w, h, cells } = c.grid;
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  if (cx < 0 || cy < 0 || cx >= w || cy >= h) return -1;
  return cells[cy * w + cx] ?? -1;
}
