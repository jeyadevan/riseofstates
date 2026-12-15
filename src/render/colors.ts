/** Player palette and shared render colours. */
export interface PlayerPalette {
  fill: string;
  dark: string;
  light: string;
  tint: string; // territory fill
  line: string; // border outline
}

export const PLAYER_COLORS: readonly PlayerPalette[] = [
  { fill: '#3b7dd8', dark: '#1d3f70', light: '#9cc3f5', tint: 'rgba(59,125,216,0.20)', line: '#8cbeff' },
  { fill: '#d0453a', dark: '#6e1f19', light: '#f3a49c', tint: 'rgba(208,69,58,0.20)', line: '#ff968c' },
  { fill: '#d6a531', dark: '#6b5214', light: '#f3d98e', tint: 'rgba(214,165,49,0.20)', line: '#ffdc82' },
  { fill: '#41a65a', dark: '#1f5229', light: '#a5e0b2', tint: 'rgba(65,166,90,0.20)', line: '#96f0aa' },
];

/** The World Campaign's powers: the battle colours first (you are blue), then three more. */
const CAMPAIGN_EXTRA: readonly PlayerPalette[] = [
  { fill: '#8a5bd0', dark: '#43286e', light: '#cdb5f2', tint: 'rgba(138,91,208,0.20)', line: '#c8a8ff' },
  { fill: '#2f9e9e', dark: '#164d4d', light: '#9fdede', tint: 'rgba(47,158,158,0.20)', line: '#8cf0f0' },
  { fill: '#d9782f', dark: '#6e3a12', light: '#f3c094', tint: 'rgba(217,120,47,0.20)', line: '#ffb87a' },
];

/** Free land and its militia: no power's colour. */
const FREE_LAND: PlayerPalette = { fill: '#a89f8a', dark: '#4e493d', light: '#ddd6c6', tint: 'rgba(168,159,138,0.20)', line: '#e6dfcf' };

/** A campaign power's colour; -1 for free land. */
export function powerColor(power: number): PlayerPalette {
  if (power < 0) return FREE_LAND;
  return PLAYER_COLORS[power] ?? CAMPAIGN_EXTRA[power - PLAYER_COLORS.length] ?? palette(-1);
}

export function palette(owner: number): PlayerPalette {
  return PLAYER_COLORS[owner] ?? { fill: '#999', dark: '#444', light: '#ddd', tint: 'rgba(0,0,0,0)', line: '#fff' };
}

export const SELECT_COLOR = '#f2f0a0';
export const HP_GOOD = '#5fd35f';
export const HP_MID = '#e2c53c';
export const HP_LOW = '#e2543c';
