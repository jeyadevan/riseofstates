import { useEffect, useRef, useState } from 'react';
import { FixedStepLoop, RateCounter } from '../game/loop';
import { Camera } from '../render/camera';
import { MAP_HEIGHT, MAP_WIDTH, MAX_TICKS_PER_FRAME, MAX_ZOOM, MIN_ZOOM, TICK_MS, TILE_PX } from '../sim/config';

/** Phase 0 shell: canvas, camera, fixed loop, counters. */
export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [stats, setStats] = useState({ fps: 0, tps: 0 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const camera = new Camera(MAP_WIDTH * TILE_PX, MAP_HEIGHT * TILE_PX, MIN_ZOOM, MAX_ZOOM);
    const fps = new RateCounter();
    const tps = new RateCounter();
    let tick = 0;
    const loop = new FixedStepLoop({ tickMs: TICK_MS, maxTicksPerFrame: MAX_TICKS_PER_FRAME }, () => tick++);
    const keys = new Set<string>();
    let raf = 0;
    let dragging = false;

    const resize = () => {
      canvas.width = canvas.clientWidth;
      canvas.height = canvas.clientHeight;
      camera.setViewport(canvas.width, canvas.height);
    };
    resize();
    camera.centerOn((MAP_WIDTH * TILE_PX) / 2, (MAP_HEIGHT * TILE_PX) / 2);

    const frame = (now: number) => {
      const ran = loop.frame(now);
      tps.mark(now, ran);
      fps.mark(now);
      const pan = 12;
      if (keys.has('ArrowLeft')) camera.pan(-pan, 0);
      if (keys.has('ArrowRight')) camera.pan(pan, 0);
      if (keys.has('ArrowUp')) camera.pan(0, -pan);
      if (keys.has('ArrowDown')) camera.pan(0, pan);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#111';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(camera.zoom, 0, 0, camera.zoom, -camera.x * camera.zoom, -camera.y * camera.zoom);
      for (let y = 0; y < MAP_HEIGHT; y++)
        for (let x = 0; x < MAP_WIDTH; x++) {
          ctx.fillStyle = (x + y) % 2 ? '#3d5a3a' : '#456542';
          ctx.fillRect(x * TILE_PX, y * TILE_PX, TILE_PX, TILE_PX);
        }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    const statTimer = window.setInterval(() => {
      const now = performance.now();
      setStats({ fps: fps.rate(now), tps: tps.rate(now) });
    }, 250);

    const onKey = (e: KeyboardEvent) => (e.type === 'keydown' ? keys.add(e.key) : keys.delete(e.key));
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      camera.zoomAt(e.offsetX, e.offsetY, e.deltaY < 0 ? 1.1 : 1 / 1.1);
    };
    const onDown = () => (dragging = true);
    const onUp = () => (dragging = false);
    const onMove = (e: MouseEvent) => dragging && camera.pan(-e.movementX, -e.movementY);
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    window.addEventListener('resize', resize);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('mousedown', onDown);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('mousemove', onMove);
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(statTimer);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('mousedown', onDown);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('mousemove', onMove);
    };
  }, []);

  return (
    <div className="game-root">
      <canvas ref={canvasRef} className="game-canvas" />
      <div className="perf">
        {stats.fps} FPS · {stats.tps} TPS
      </div>
    </div>
  );
}
