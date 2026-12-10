/**
 * 12.25: run a piece of work in the page's idle time, a slice at a time, until it says it is done.
 *
 * `step` is handed a `hasTime` to ask between its units and answers true when nothing is left. With
 * `requestIdleCallback` a slice lasts while the browser reports idle time; a page that is never idle
 * still gets a short slice every `IDLE_TIMEOUT_MS`, so the work ends. Without it (a browser that has
 * no idle callbacks) a slice is `TIMER_SLICE_MS` of a timer. Answers a function that stops the work.
 *
 * A host with neither (the bare `window` of a Node test) runs nothing: idle work is only ever an early
 * start on what its owner does later anyway, so not starting it changes no result.
 */
export interface FrameXmlIdleHost {
  readonly requestIdleCallback?: (
    callback: (deadline: { timeRemaining(): number }) => void,
    options?: { timeout?: number },
  ) => number;
  readonly cancelIdleCallback?: (handle: number) => void;
  readonly setTimeout?: (callback: () => void, ms: number) => unknown;
  readonly clearTimeout?: (handle: never) => void;
}

/** A slice with less idle time left than this is ended. */
const IDLE_MARGIN_MS = 1;
/** A page with no idle time gets a slice this long … */
const BUSY_SLICE_MS = 2;
/** … at least this often. */
const IDLE_TIMEOUT_MS = 1000;
const TIMER_SLICE_MS = 4;
const TIMER_GAP_MS = 16;

export function runFrameXmlIdleWork(
  host: FrameXmlIdleHost,
  step: (hasTime: () => boolean) => boolean,
  now: () => number = () => performance.now(),
): () => void {
  let stopped = false;
  let idle: number | undefined;
  let timer: unknown;
  const slice = (hasTime: () => boolean): void => {
    if (stopped) return;
    if (!step(hasTime)) schedule();
  };
  const timed = (ms: number): void => {
    const until = now() + ms;
    slice(() => now() < until);
  };
  const schedule = (): void => {
    if (typeof host.requestIdleCallback === "function") {
      idle = host.requestIdleCallback((deadline) => {
        idle = undefined;
        if (deadline.timeRemaining() > IDLE_MARGIN_MS) slice(() => deadline.timeRemaining() > IDLE_MARGIN_MS);
        else timed(BUSY_SLICE_MS);
      }, { timeout: IDLE_TIMEOUT_MS });
      return;
    }
    timer = host.setTimeout?.(() => {
      timer = undefined;
      timed(TIMER_SLICE_MS);
    }, TIMER_GAP_MS);
  };
  schedule();
  return () => {
    stopped = true;
    if (idle !== undefined) host.cancelIdleCallback?.(idle);
    if (timer !== undefined) host.clearTimeout?.(timer as never);
    idle = undefined;
    timer = undefined;
  };
}
