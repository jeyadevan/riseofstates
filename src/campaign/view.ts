/**
 * What the campaign screen shows, worked out from the campaign: the top
 * bar, the selected province's panel, and which neighbours an army can go
 * to. DOM-free; every "why not" is the rules' own refusal.
 */
import { AGE_NAMES, RARE_GOODS, UNIT_DEFS } from '../sim/config';
import { SPY_MISSION_PRICE } from './config';
import { onDuty } from './convoy';
import { allied } from './diplomacy';
import { ageCost, armySize, capOf, fortCost, income, unitCost, validateCampaignCommand, type CampaignCommand } from './rules';
import { CAMPAIGN_UNITS, RECRUITABLE, type Army, type Campaign, type CampaignUnit } from './types';

export interface TopBar {
  turn: number;
  treasury: number;
  income: number;
  ageName: string;
  nextAge: { name: string; cost: number; ok: boolean } | null;
  attackUsed: boolean;
  allies: { id: number; name: string }[];
}

/** `ready`: how many may move or attack this turn; `duty`: how many guard a convoy on the road. */
export interface UnitRow {
  kind: CampaignUnit;
  name: string;
  count: number;
  ready: number;
  duty: number;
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
  relation: 'yours' | 'ally' | 'war';
  /** Supply wagons stored here. */
  stores: number;
  /** Another living AI power's province: propose an alliance, or break one; `why` it cannot be done now. */
  diplomacy: { action: 'propose' | 'break'; power: number; why: string | null } | null;
  /**
   * Your province: asking an ally for help. Each ally's `why` it cannot help
   * now; `why` the reason none can (when it is the same for all); `convoy` a
   * convoy on its way here.
   */
  help: { allies: { id: number; name: string; why: string | null }[]; why: string | null; convoy: string | null } | null;
  /** Another power's province: sending a spy, its price, and the `reason` it cannot be done now ('' when it can). */
  spy: { price: number; ok: boolean; reason: string } | null;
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
    allies: c.allies.map((id) => ({ id, name: c.powers[id]!.name })),
  };
}

const LEVEL = { 1: 'Province', 2: 'Rare site', 3: 'Capital' } as const;

export function provinceView(c: Campaign, power: number, id: number): ProvinceView {
  const q = c.provinces[id]!;
  const owner = c.powers[q.owner]!;
  const mine = q.owner === power;
  const garrison: UnitRow[] = [];
  const duty = mine ? onDuty(c, id) : {};
  for (const k of CAMPAIGN_UNITS) {
    const n = q.garrison[k] ?? 0;
    const d = duty[k] ?? 0;
    if (n > 0) garrison.push({ kind: k, name: UNIT_DEFS[k].names[owner.age], count: n, ready: Math.max(0, n - (q.fresh[k] ?? 0) - d), duty: d });
  }
  let good: string | null = null;
  if (q.good) {
    const g = RARE_GOODS[q.good];
    good = owner.age >= g.age ? g.name : `${g.name} (pays from the ${AGE_NAMES[g.age]} Age)`;
  }
  const me = c.powers[power]!;
  const recruit: RecruitRow[] = [];
  if (mine)
    for (const k of RECRUITABLE) {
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
  const relation = mine ? 'yours' : allied(c, power, owner.id) ? 'ally' : 'war';
  let diplomacy: ProvinceView['diplomacy'] = null;
  if (!mine && owner.alive && owner.ai !== null) {
    const cmd: CampaignCommand = relation === 'ally' ? { kind: 'breakAlliance', power: owner.id } : { kind: 'propose', power: owner.id };
    const check = validateCampaignCommand(c, power, cmd);
    diplomacy = { action: relation === 'ally' ? 'break' : 'propose', power: owner.id, why: check.ok ? null : check.reason };
  }
  let help: ProvinceView['help'] = null;
  if (mine) {
    const allies = c.allies.map((a) => {
      const check = validateCampaignCommand(c, power, { kind: 'askHelp', province: id, ally: a, help: 'supplies', escort: {} });
      return { id: a, name: c.powers[a]!.name, why: check.ok ? null : check.reason };
    });
    const first = allies[0]?.why ?? null;
    const why = allies.length === 0 ? 'You have no allies' : first !== null && allies.every((a) => a.why === first) ? first : null;
    const convoy = c.convoy && c.convoy.province === id ? `${c.powers[c.convoy.ally]!.name}'s convoy arrives next turn.` : null;
    help = { allies, why, convoy };
  }
  let spy: ProvinceView['spy'] = null;
  if (!mine) {
    const check = validateCampaignCommand(c, power, { kind: 'spy', to: id });
    spy = { price: SPY_MISSION_PRICE, ok: check.ok, reason: check.ok ? '' : check.reason };
  }
  return {
    id,
    name: q.name,
    owner: owner.name,
    ownerId: owner.id,
    mine,
    level: LEVEL[q.level],
    good,
    forts: q.forts,
    garrison,
    recruit,
    fortify,
    relation,
    stores: q.stores,
    diplomacy,
    help,
    spy,
  };
}

/** The neighbours of your province `from` an army could go to: your own to move, others' to attack (until the turn's attack is used). */
export function neighbourMarks(c: Campaign, power: number, from: number): Map<number, Mark> {
  const marks = new Map<number, Mark>();
  const q = c.provinces[from];
  if (!q || q.owner !== power) return marks;
  const attacked = c.powers[power]!.attacked;
  for (const j of [...q.land, ...q.sea]) {
    const owner = c.provinces[j]!.owner;
    if (owner === power) marks.set(j, 'move');
    else if (!attacked && !allied(c, power, owner)) marks.set(j, 'attack');
  }
  return marks;
}

/** What the map marks besides owners: every province of your allies, and the province a convoy is bound for. */
export function mapBadges(c: Campaign, power: number): { province: number; kind: 'ally' | 'convoy' }[] {
  const out: { province: number; kind: 'ally' | 'convoy' }[] = [];
  for (const q of c.provinces) if (q.owner !== power && allied(c, power, q.owner)) out.push({ province: q.id, kind: 'ally' });
  if (c.convoy && c.provinces[c.convoy.province]?.owner === power) out.push({ province: c.convoy.province, kind: 'convoy' });
  return out;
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
