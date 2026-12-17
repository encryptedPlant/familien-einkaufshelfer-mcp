// When the open page refreshes itself (SPEC §6.7, AC-U15). Framework-free, so
// the timing rules can be tested without a browser; the React side is in
// app/_components/auto-refresh.tsx.

export const AUTO_REFRESH_INTERVAL_MS = 10_000;

/**
 * Focus and visibility events usually arrive together. Anything closer than
 * this to the start of the last refresh counts as the same occasion.
 */
export const MIN_REFRESH_GAP_MS = 1_000;

export type AutoRefresh = {
  /** Starts the interval; has no effect if it is already running. */
  start(): void;
  /** Removes the timer; later events are ignored until `start`. */
  stop(): void;
  /** The window got the focus, or the page's visibility changed. */
  trigger(): void;
  /** The refresh started by `refresh` has completed. */
  finished(): void;
  /**
   * Pauses refreshing until the returned function is called. Releasing does
   * not refresh by itself; the next timer or event does.
   */
  block(): () => void;
};

export function createAutoRefresh(options: {
  /** Starts a refresh; the caller reports its end through `finished`. */
  readonly refresh: () => void;
  readonly isVisible: () => boolean;
  /**
   * Checked before every refresh: refreshing against a stopped server would
   * replace the open page with the browser's error page.
   */
  readonly isReachable: () => Promise<boolean>;
}): AutoRefresh {
  let started = false;
  let refreshing = false;
  let lastStart = Number.NEGATIVE_INFINITY;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const blocks = new Set<symbol>();

  /** At most one timer; none while the page is hidden. */
  function schedule(): void {
    clearTimeout(timer);
    timer = undefined;
    if (!started || !options.isVisible()) return;
    timer = setTimeout(attempt, AUTO_REFRESH_INTERVAL_MS);
  }

  const allowed = () => started && options.isVisible() && blocks.size === 0;

  function attempt(): void {
    if (
      allowed() &&
      !refreshing &&
      Date.now() - lastStart >= MIN_REFRESH_GAP_MS
    ) {
      refreshing = true;
      lastStart = Date.now();
      void run();
    }
    schedule();
  }

  async function run(): Promise<void> {
    const reachable = await options.isReachable();
    // The situation may have changed while the check ran.
    if (reachable && allowed()) options.refresh();
    else refreshing = false;
  }

  return {
    start() {
      if (started) return;
      started = true;
      schedule();
    },
    stop() {
      started = false;
      schedule();
    },
    trigger() {
      if (started) attempt();
    },
    finished() {
      refreshing = false;
    },
    block() {
      const block = Symbol("block");
      blocks.add(block);
      return () => {
        blocks.delete(block);
      };
    },
  };
}
