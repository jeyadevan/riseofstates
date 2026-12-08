/**
 * Campaign saves: the campaign is plain data (its random state included), so
 * a save is that data in JSON under its own format name, kept apart from
 * match saves. A campaign continued from a save plays out exactly as one
 * never saved.
 *
 * Version 2 adds `battle`: a battle in progress, as the match save text of
 * its world, for the battle the campaign has waiting. Version 1 saves load.
 */
import type { Campaign } from './types';

const FORMAT = 'rise-of-states-campaign';
const VERSION = 2;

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
  const battle = file.battle ?? null;
  // a battle belongs to the attack the campaign has waiting
  if (battle !== null && (typeof battle !== 'string' || !file.campaign.pending)) throw new Error('This campaign save is damaged');
  return { campaign: file.campaign, battle };
}

export function loadCampaign(text: string): Campaign {
  return loadCampaignFile(text).campaign;
}
