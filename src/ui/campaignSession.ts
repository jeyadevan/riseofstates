/**
 * The campaign slot kept in step with the campaign: saved after each of the
 * player's orders and where the campaign stops for the player, cleared once
 * it is over. Every campaign (new, continued, opened from a file) opens
 * through `beginCampaign`.
 */
import { openingStage, playerOrder, type Stage } from '../campaign/flow';
import type { CampaignCommand } from '../campaign/rules';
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
 * Gives the player's order: refused with the reason, or the stage it leads to
 * and the failure of its save, if any. Every order is saved as it is given, so
 * a refresh loses none (and quitting undoes none).
 */
export function giveOrder(c: Campaign, cmd: CampaignCommand): { refused: string } | { stage: Stage; warning: string | null } {
  const out = playerOrder(c, cmd);
  if ('refused' in out) return out;
  return { stage: out.stage, warning: autosaveCampaign(c) };
}

/**
 * Whether the units picked on the map are cleared after an order: once an
 * order sends them (an attack, a move, an escort, a relief) or the turn ends. A refused
 * order keeps them, so the player can change one thing and try again.
 */
export function clearsPick(cmd: CampaignCommand, accepted: boolean): boolean {
  return accepted && ['attack', 'move', 'askHelp', 'relief', 'endTurn'].includes(cmd.kind);
}

/**
 * Opens a campaign where the player can act, and saves it there. A campaign
 * resumed in a battle keeps its slot as it is: the slot holds the battle.
 */
export function beginCampaign(c: Campaign, inBattle: boolean): { stage: Stage; warning: string | null } {
  const stage = openingStage(c);
  return { stage, warning: inBattle ? null : autosaveCampaign(c) };
}
