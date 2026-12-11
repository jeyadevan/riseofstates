/**
 * The campaign slot kept in step with the campaign: saved where the
 * campaign stops for the player, cleared once it is over. Every campaign
 * (new, continued, opened from a file) opens through `beginCampaign`.
 */
import { openingStage, type Stage } from '../campaign/flow';
import { saveCampaign } from '../campaign/save';
import type { Campaign } from '../campaign/types';
import { saveLine } from '../campaign/view';
import { clearResume, devLink, writeResume } from './resume';
import { clearCampaignSave, writeCampaignSave } from './storage';

/**
 * Saves the campaign to its slot, or clears the slot if the campaign is over;
 * the tab's resume record follows it. Returns the failure, if any.
 */
export function autosaveCampaign(c: Campaign): string | null {
  if (c.outcome !== 'playing') clearResume();
  else if (!(typeof window !== 'undefined' && devLink(window.location.search))) writeResume({ kind: 'campaign', save: saveCampaign(c) });
  try {
    if (c.outcome !== 'playing') clearCampaignSave();
    else writeCampaignSave(saveCampaign(c), saveLine(c));
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

/**
 * Opens a campaign where the player can act, and saves it there. A campaign
 * resumed in a battle keeps its slot as it is: the slot holds the battle.
 */
export function beginCampaign(c: Campaign, inBattle: boolean): { stage: Stage; warning: string | null } {
  const stage = openingStage(c);
  return { stage, warning: inBattle ? null : autosaveCampaign(c) };
}
