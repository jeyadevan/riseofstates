/** Player palette and shared render colours. */
export interface PlayerPalette {
  fill: string;
  dark: string;
  light: string;
  tint: string; // territory fill
  line: string; // border outline
}

export const PLAYER_COLORS: readonly PlayerPalette[] = [
  { fill: '#3b7dd8', dark: '#1d3f70', light: '#9cc3f5', tint: 'rgba(59,125,216,0.20)', line: 'rgba(140,190,255,0.95)' },
  { fill: '#d0453a', dark: '#6e1f19', light: '#f3a49c', tint: 'rgba(208,69,58,0.20)', line: 'rgba(255,150,140,0.95)' },
  { fill: '#d6a531', dark: '#6b5214', light: '#f3d98e', tint: 'rgba(214,165,49,0.20)', line: 'rgba(255,220,130,0.95)' },
  { fill: '#41a65a', dark: '#1f5229', light: '#a5e0b2', tint: 'rgba(65,166,90,0.20)', line: 'rgba(150,240,170,0.95)' },
];

export function palette(owner: number): PlayerPalette {
  return PLAYER_COLORS[owner] ?? { fill: '#999', dark: '#444', light: '#ddd', tint: 'rgba(0,0,0,0)', line: '#fff' };
}

export const SELECT_COLOR = '#f2f0a0';
export const HP_GOOD = '#5fd35f';
export const HP_MID = '#e2c53c';
export const HP_LOW = '#e2543c';
