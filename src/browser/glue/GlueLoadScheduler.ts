/** A safe load boundary: Lua chunks and individual widget declarations remain atomic. */
export type GlueLoadCheckpoint = () => void | Promise<void>;

/**
 * One turn of the browser's task queue. Not a resolved Promise (which would still starve paint and input), and
 * 12.19 (09.12) not `setTimeout(0)` either: nested timers are clamped to 4 ms, and a load that gives the thread back
 * a few hundred times paid a second of idle time for it. `scheduler.yield()` continues ahead of other queued tasks
 * once the browser has drawn and read input; a message port is the same turn without the priority.
 */
export function yieldToBrowserTask(): Promise<void> {
  const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (typeof scheduler?.yield === "function") return scheduler.yield();
  if (typeof MessageChannel === "function") {
    return new Promise((resolve) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        channel.port1.close(); // an open port keeps a Node process alive
        resolve();
      };
      channel.port2.postMessage(undefined);
    });
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Yield to a browser task after `milliseconds` of load work. */
export class GlueLoadScheduler {
  readonly #now: () => number;
  readonly #yieldTask: () => Promise<void>;
  readonly #milliseconds: () => number;
  #started: number;
  #pending: Promise<void> | undefined;

  constructor(options: {
    readonly now?: () => number;
    readonly yieldTask?: () => Promise<void>;
    /**
     * How long the load works before it gives the thread back; 8 ms by default. A function is asked at every
     * checkpoint: the browser draws a frame at each yield, so a load that nothing can be done without (the world's
     * interface at entry) takes longer turns than one that runs under play.
     */
    readonly milliseconds?: number | (() => number);
  } = {}) {
    this.#now = options.now ?? (() => performance.now());
    this.#yieldTask = options.yieldTask ?? yieldToBrowserTask;
    const milliseconds = options.milliseconds ?? 8;
    this.#milliseconds = typeof milliseconds === "function" ? milliseconds : () => milliseconds;
    this.#started = this.#now();
  }

  readonly checkpoint: GlueLoadCheckpoint = () => {
    if (this.#pending) return this.#pending;
    if (this.#now() - this.#started < this.#milliseconds()) return;
    this.#pending = this.#yieldTask().finally(() => {
      this.#started = this.#now();
      this.#pending = undefined;
    });
    return this.#pending;
  };
}
