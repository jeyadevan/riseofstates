import { useEffect, useRef } from 'react';
import type { Campaign } from '../campaign/types';
import { humanPower } from '../campaign/diplomacy';
import { mapBadges, mapLabels, provinceAt, type Mark } from '../campaign/view';
import { drawCampaignMap } from '../render/campaignMap';
import { fitLand, panBy, pinchView, screenToCell, zoomAt, type MapView } from './campaignMapView';

/** A press that moves less than this (px) is a click, not a drag. */
const CLICK_SLOP = 4;

/**
 * The campaign's world map: fills its box, fits the world on open, pans by
 * dragging and zooms with the wheel at the pointer. A click picks the
 * province under it (-1 for sea).
 */
export function CampaignMap({
  c,
  version,
  selected,
  targets,
  onPick,
}: {
  c: Campaign;
  /** Changes whenever the campaign does, to redraw. */
  version: number;
  selected: number;
  targets: Map<number, Mark>;
  onPick: (province: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const view = useRef<MapView | null>(null);
  const fit = useRef<MapView | null>(null);
  const size = useRef({ w: 0, h: 0 });
  const frame = useRef(0);
  const props = useRef({ c, selected, targets });
  props.current = { c, selected, targets };
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;

  const draw = () => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      const v = view.current;
      if (!canvas || !ctx || !v) return;
      const dpr = window.devicePixelRatio || 1;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const p = props.current;
      drawCampaignMap(ctx, p.c, v, size.current.w, size.current.h, { selected: p.selected, targets: p.targets, badges: mapBadges(p.c, humanPower(p.c)), labels: mapLabels(p.c, humanPower(p.c)) });
    });
  };

  useEffect(draw, [c, version, selected, targets]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const r = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(r.width * dpr);
      canvas.height = Math.round(r.height * dpr);
      size.current = { w: r.width, h: r.height };
      fit.current = fitLand(props.current.c.grid, r.width, r.height);
      if (!view.current) view.current = fit.current;
      draw();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();

    let press: { x: number; y: number; dragged: boolean } | null = null;
    // every finger (or the mouse) down: two fingers pinch to zoom
    const fingers = new Map<number, { x: number; y: number }>();
    const local = (e: { clientX: number; clientY: number }) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      const at = local(e);
      fingers.set(e.pointerId, at);
      if (fingers.size > 1) {
        // a pinch never picks a province
        if (press) press.dragged = true;
        return;
      }
      press = { ...at, dragged: false };
    };
    const move = (e: PointerEvent) => {
      const finger = fingers.get(e.pointerId);
      if (finger && fingers.size > 1) {
        const [a, b] = [...fingers.values()];
        if (!a || !b || (finger !== a && finger !== b) || !view.current || !fit.current) return;
        const a0 = { ...a };
        const b0 = { ...b };
        Object.assign(finger, local(e));
        view.current = pinchView(view.current, a0, b0, a, b, fit.current);
        draw();
        return;
      }
      if (finger) Object.assign(finger, local(e));
      if (!press || !view.current) return;
      const at = local(e);
      const dx = at.x - press.x;
      const dy = at.y - press.y;
      if (!press.dragged && Math.hypot(dx, dy) < CLICK_SLOP) return;
      press.dragged = true;
      view.current = panBy(view.current, dx, dy);
      press.x = at.x;
      press.y = at.y;
      draw();
    };
    const up = (e: PointerEvent) => {
      fingers.delete(e.pointerId);
      const [rest] = [...fingers.values()];
      if (rest) {
        // one finger left after a pinch drags on from where it is
        if (fingers.size === 1) press = { x: rest.x, y: rest.y, dragged: true };
        return;
      }
      if (!press) return;
      const clicked = !press.dragged;
      press = null;
      if (!clicked || !view.current) return;
      const at = local(e);
      const cell = screenToCell(view.current, at.x, at.y);
      onPickRef.current(provinceAt(props.current.c, cell.x, cell.y));
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      if (!view.current || !fit.current) return;
      const at = local(e);
      view.current = zoomAt(view.current, at.x, at.y, e.deltaY < 0 ? 1.15 : 1 / 1.15, fit.current);
      draw();
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    const cancel = (e: PointerEvent) => {
      fingers.delete(e.pointerId);
      if (fingers.size === 0) press = null;
    };
    canvas.addEventListener('pointercancel', cancel);
    canvas.addEventListener('wheel', wheel, { passive: false });
    return () => {
      ro.disconnect();
      cancelAnimationFrame(frame.current);
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', cancel);
      canvas.removeEventListener('wheel', wheel);
    };
    // the listeners read the latest props through refs
  }, []);

  return <canvas ref={canvasRef} className="campaign-map" aria-label="World map. Click or tap a province to select it; drag to pan; scroll or pinch to zoom." />;
}
