/**
 * Shared pieces for modelled buildings: the per-age material set, the build
 * context handed to every layout, and small props (banner poles, yards,
 * chimneys) that both the early-age and late-age layouts use.
 */
import type * as THREE from 'three';
import * as M from './materials';
import type { Surface } from './materials';
import { block, cone, cylinder } from './kit';

export type Parts = THREE.Object3D[];

export interface Age3 {
  wall: Surface;
  wallAlt: Surface;
  roof: Surface;
  roofAlt: Surface;
  pitch: number;
  stone: Surface;
  tower: Surface;
  trim: Surface;
  ground: Surface;
  framed: boolean;
  /** Weathered variants for houses, so a town is not one colour. */
  roofs: Surface[];
  walls: Surface[];
}

export interface B {
  st: Age3;
  age: number;
  team: Surface;
  teamDark: Surface;
  seed: number;
  /** A look within the kind (a farm's grain, paddy, poultry or cattle); '' for the usual one. */
  variant: string;
  /** World points (x, z, y) of banner tops and chimneys, handed to the renderer for animation. */
  flags: [number, number, number, number][];
  smoke: [number, number, number][];
}

export type Builder = (b: B, n: number, tier: number) => Parts;

export const COPPER = M.flat('#5f9e8a', 0.55, 0.25);
export const GOLD = M.flat('#c9a243', 0.4, 0.6);
export const HAY = M.thatch('#d4b768');
export const DARK = M.flat('#2a2018', 0.9);
export const POLE = M.flat('#5a4a3a', 0.7);

/** A banner pole; the cloth itself is drawn live by the renderer so it can wave. */
export function banner(b: B, x: number, z: number, y: number, pole = 0.55, size = 0.24): Parts {
  b.flags.push([x, z, y + pole - 0.01, size]);
  return [cylinder(POLE, x, z, 0.012, y, y + pole, 6), cone(GOLD, x, z, 0.02, y + pole, 0.04, 6)];
}

/** A team-coloured awning over a door on the +z face. */
export function awning(b: B, x: number, zf: number, w: number, y: number): Parts {
  const a = block(b.team, x - w / 2, zf, x + w / 2, zf + 0.09, y, y + 0.012);
  a.geometry.rotateX(0.35);
  a.geometry.translate(0, -0.03, 0.03);
  return [a];
}

/** A trodden (or paved) yard under the building. */
export function yard(b: B, n: number, inset = 0.06): Parts {
  return [block(b.st.ground, inset, inset, n - inset, n - inset, 0, 0.012)];
}

/** A smoking chimney stack, square or round, from y0 to y1. */
export function stack(b: B, s: Surface, x: number, z: number, y0: number, y1: number, r: number, round = false): Parts {
  b.smoke.push([x, z, y1 + 0.02]);
  if (round) return [cylinder(s, x, z, r, y0, y1, 12, r * 0.8), cylinder(M.flat('#2a2622', 0.9), x, z, r * 0.82, y1, y1 + 0.02, 12)];
  return [block(s, x - r, z - r, x + r, z + r, y0, y1), block(M.flat('#3a3330', 0.9), x - r * 1.15, z - r * 1.15, x + r * 1.15, z + r * 1.15, y1 - 0.025, y1)];
}
