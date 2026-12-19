/**
 * Campaign saves: the campaign is plain data (its random state included), so
 * a save is that data in JSON under its own format name, kept apart from
 * match saves. A campaign continued from a save plays out exactly as one
 * never saved.
 *
 * Version 2 adds `battle`: a battle in progress, as the match save text of
 * its world, for the battle the campaign has waiting. Version 3 adds the
 * alliances, the convoy on the road, province stores and the powers'
 * proposal and help counters. Version 4 adds the provinces' alert after a
 * caught spy. Version 5 adds the player's reports of other powers'
 * provinces. Version 6 adds the AI powers' spy counters. Version 8 adds the
 * count of AI attacks on the player this round. Version 9 may hold free land
 * and a turn limit. Version 10 adds how far provinces are built up and the
 * player's turns without an attack. Version 11 adds regions. Version 12 adds
 * wonders. Version 13 adds cards. Version 14 adds trade routes and the pacts
 * between rivals. Older saves load, with none of those. Version 15 may hold
 * the last three nations. Version 16 adds the rivals' musters and the round of
 * the player's last relief.
 */
import type { Campaign } from './types';

const FORMAT = 'rise-of-states-campaign';
const VERSION = 17;

interface CampaignFile {
  format: typeof FORMAT;
  version: number;
  campaign: Campaign;
  battle?: string;
}

export function saveCampaign(c: Campaign, battle?: string): string {
  const file: CampaignFile = { format: FORMAT, version: VERSION, campaign: c };
  if (battle !== undefined) file.battle = battle;
  return JSON.stringify(file);
}

export function loadCampaignFile(text: string): { campaign: Campaign; battle: string | null } {
  let file: Partial<CampaignFile> | null;
  try {
    file = JSON.parse(text) as Partial<CampaignFile> | null;
  } catch {
    throw new Error('Not a campaign save');
  }
  if (file === null || typeof file !== 'object' || file.format !== FORMAT || typeof file.version !== 'number' || !file.campaign || typeof file.campaign !== 'object')
    throw new Error('Not a campaign save');
  if (file.version > VERSION) throw new Error('This campaign was saved by a newer version');
  if (file.version < 14) upgradeCampaign(file.campaign);
  if (file.version < 16) {
    file.campaign.musters ??= [];
    file.campaign.rescuedRound ??= -1;
  }
  if (file.version < 17) {
    file.campaign.deals ??= [];
    file.campaign.dealRound ??= -1;
    for (const p of file.campaign.powers ?? []) {
      p.dealFrom ??= 0;
      p.quietUntil ??= 0;
      p.refusedDemand ??= false;
    }
  }
  const battle = file.battle ?? null;
  // a battle belongs to the attack the campaign has waiting
  if (battle !== null && (typeof battle !== 'string' || !file.campaign.pending)) throw new Error('This campaign save is damaged');
  return { campaign: file.campaign, battle };
}

export function loadCampaign(text: string): Campaign {
  return loadCampaignFile(text).campaign;
}

/** Gives a campaign saved before version 14 the fields versions 3 to 14 added, at their starting values. */
function upgradeCampaign(c: Campaign): void {
  for (const p of c.provinces ?? []) {
    p.stores ??= 0;
    p.alertUntil ??= 0;
    p.seen ??= null;
    p.built ??= 0;
    p.builtRound ??= 0;
  }
  for (const p of c.powers ?? []) {
    p.refusedUntil ??= 0;
    p.helpFrom ??= 0;
    p.spyFrom ??= 0;
    p.peaceFrom ??= [0, 0, 0];
    p.offerFrom ??= 0;
  }
  c.allies ??= [];
  c.distrustUntil ??= 0;
  c.proposedRound ??= -1;
  c.convoy ??= null;
  c.treaties ??= [];
  c.peaceOffers ??= [];
  c.raidsOnPlayer ??= { round: 0, count: 0 };
  c.skips ??= 0;
  c.regions ??= [];
  c.wonders ??= [];
  c.cards ??= null;
  c.routes ??= [];
  c.pacts ??= [];
}
