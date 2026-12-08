/**
 * Campaign saves: the campaign is plain data (its random state included), so
 * a save is that data in JSON under its own format name, kept apart from
 * match saves. A campaign continued from a save plays out exactly as one
 * never saved.
 */
import type { Campaign } from './types';

const FORMAT = 'rise-of-states-campaign';
const VERSION = 1;

interface CampaignFile {
  format: typeof FORMAT;
  version: number;
  campaign: Campaign;
}

export function saveCampaign(c: Campaign): string {
  const file: CampaignFile = { format: FORMAT, version: VERSION, campaign: c };
  return JSON.stringify(file);
}

export function loadCampaign(text: string): Campaign {
  let file: Partial<CampaignFile> | null;
  try {
    file = JSON.parse(text) as Partial<CampaignFile> | null;
  } catch {
    throw new Error('Not a campaign save');
  }
  if (file === null || typeof file !== 'object' || file.format !== FORMAT || typeof file.version !== 'number' || !file.campaign || typeof file.campaign !== 'object')
    throw new Error('Not a campaign save');
  if (file.version > VERSION) throw new Error('This campaign was saved by a newer version');
  return file.campaign;
}
