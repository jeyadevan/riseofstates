/**
 * Fixed-timestep loop with an accumulator. Logic advances in whole ticks;
 * rendering interpolates between the last two sim states using `alpha`.
 *
 * The clock is injected (`frame(now)`), so the loop is testable without a browser.
 */
export interface LoopOptions {
  tickMs: number;
  maxTicksPerFrame: number;
}

export class FixedStepLoop {
  private accumulator = 0;
  private last: number | null = null;
  /** Fraction of a tick elapsed since the last tick, in [0, 1). */
  alpha = 0;
  totalTicks = 0;
  /** Ticks dropped because a frame exceeded the catch-up cap. */
  droppedMs = 0;

  constructor(
    private readonly opts: LoopOptions,
    private readonly onTick: () => void,
  ) {}

  /** Advance to wall-clock time `now` (ms). Returns ticks run this frame. */
  frame(now: number): number {
    if (this.last === null) {
      this.last = now;
      return 0;
    }
    const elapsed = Math.max(0, now - this.last);
    this.last = now;
    this.accumulator += elapsed;

    let ran = 0;
    while (this.accumulator >= this.opts.tickMs && ran < this.opts.maxTicksPerFrame) {
      this.onTick();
      this.accumulator -= this.opts.tickMs;
      ran++;
    }
    if (this.accumulator >= this.opts.tickMs) {
      // Hit the catch-up cap (e.g. after a backgrounded tab): drop the backlog
      // instead of fast-forwarding through it on later frames.
      const keep = this.accumulator % this.opts.tickMs;
      this.droppedMs += this.accumulator - keep;
      this.accumulator = keep;
    }
    this.totalTicks += ran;
    this.alpha = this.accumulator / this.opts.tickMs;
    return ran;
  }

  /** Forget the previous frame time, e.g. when un-pausing. */
  resetClock(): void {
    this.last = null;
    this.accumulator = 0;
  }
}

/** Counts events per second over a sliding one-second window. */
export class RateCounter {
  private stamps: number[] = [];
  mark(now: number, count = 1): void {
    for (let i = 0; i < count; i++) this.stamps.push(now);
    this.trim(now);
  }
  rate(now: number): number {
    this.trim(now);
    return this.stamps.length;
  }
  private trim(now: number): void {
    let drop = 0;
    while (drop < this.stamps.length && (this.stamps[drop] as number) <= now - 1000) drop++;
    if (drop > 0) this.stamps.splice(0, drop);
  }
}
