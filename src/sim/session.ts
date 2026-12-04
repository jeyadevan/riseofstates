/**
 * A running match: the world plus the command queue and the full command log.
 * Commands issued between ticks are drained, in issue order, by the next tick.
 * Replaying the log against a fresh world from the same setup reproduces the
 * match exactly.
 */
import { type Command, type Validation, validateCommand } from './commands';
import { runAi } from './ai/brain';
import { tick } from './tick';
import type { PlayerId } from './types';
import { createWorld, type World, type WorldSetup } from './world';

export interface LoggedCommand {
  tick: number;
  player: PlayerId;
  cmd: Command;
}

export class Session {
  readonly log: LoggedCommand[] = [];
  private pending: LoggedCommand[] = [];

  constructor(
    readonly setup: WorldSetup,
    readonly world: World = createWorld(setup),
  ) {}

  /** Validate now; queue for the next tick if valid. */
  issue(player: PlayerId, cmd: Command): Validation {
    const v = validateCommand(this.world, player, cmd);
    if (v.ok) this.pending.push({ tick: this.world.tick, player, cmd });
    return v;
  }

  /** AI players decide before the tick; their commands are logged like anyone's. */
  runAis(): void {
    for (const p of this.world.players) if (p.ai) runAi(this.world, p.id, (cmd) => this.issue(p.id, cmd));
  }

  step(): void {
    this.runAis();
    const batch = this.pending;
    this.pending = [];
    for (const c of batch) {
      c.tick = this.world.tick;
      this.log.push(c);
    }
    tick(this.world, batch);
  }

  run(ticks: number): void {
    for (let i = 0; i < ticks; i++) this.step();
  }
}

/** Rebuild a world by replaying a command log from the setup. */
export function replay(setup: WorldSetup, log: readonly LoggedCommand[], toTick: number): World {
  const world = createWorld(setup);
  let k = 0;
  while (world.tick < toTick) {
    const batch = [];
    while (k < log.length && (log[k] as LoggedCommand).tick === world.tick) batch.push(log[k++] as LoggedCommand);
    tick(world, batch);
  }
  return world;
}
