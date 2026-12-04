import { describe, expect, it } from 'vitest';
import { FixedStepLoop, RateCounter } from '../src/game/loop';
import { MAX_TICKS_PER_FRAME, TICK_MS } from '../src/sim/config';
import { createRng, nextFloat } from '../src/sim/rng';

function makeLoop() {
  let ticks = 0;
  const loop = new FixedStepLoop({ tickMs: TICK_MS, maxTicksPerFrame: MAX_TICKS_PER_FRAME }, () => ticks++);
  return { loop, ticks: () => ticks };
}

describe('fixed-timestep loop', () => {
  it('holds 20.0 ± 0.1 TPS over 60 s at 60 Hz', () => {
    const { loop, ticks } = makeLoop();
    let now = 0;
    loop.frame(now);
    while (now < 60_000) {
      now += 1000 / 60;
      loop.frame(now);
    }
    const tps = ticks() / 60;
    expect(Math.abs(tps - 20)).toBeLessThanOrEqual(0.1);
  });

  it('holds 20.0 ± 0.1 TPS over 60 s with jittery frame times (8–40 ms)', () => {
    const { loop, ticks } = makeLoop();
    const rng = createRng(7);
    let now = 0;
    loop.frame(now);
    while (now < 60_000) {
      now += 8 + nextFloat(rng) * 32;
      loop.frame(now);
    }
    expect(Math.abs(ticks() / (now / 1000) - 20)).toBeLessThanOrEqual(0.1);
  });

  it('does not fast-forward more than 5 ticks after a 10 s background', () => {
    const { loop, ticks } = makeLoop();
    let now = 0;
    loop.frame(now);
    for (let i = 0; i < 60; i++) loop.frame((now += 1000 / 60));
    const before = ticks();
    now += 10_000; // tab hidden: no frames for 10 s
    const ran = loop.frame(now);
    expect(ran).toBeLessThanOrEqual(5);
    // ...and the backlog is gone: the next normal frames run at normal speed.
    let after = 0;
    for (let i = 0; i < 6; i++) after += loop.frame((now += 1000 / 60));
    expect(after).toBeLessThanOrEqual(3);
    expect(ticks() - before).toBeLessThanOrEqual(5 + 3);
  });

  it('exposes an interpolation alpha in [0, 1)', () => {
    const { loop } = makeLoop();
    loop.frame(0);
    loop.frame(75);
    expect(loop.alpha).toBeCloseTo(0.5, 5);
  });

  it('rate counter reports events in the last second', () => {
    const c = new RateCounter();
    for (let t = 0; t <= 2000; t += 50) c.mark(t);
    expect(c.rate(2000)).toBe(20);
  });
});
