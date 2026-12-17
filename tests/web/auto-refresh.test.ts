import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  AUTO_REFRESH_INTERVAL_MS,
  createAutoRefresh,
  MIN_REFRESH_GAP_MS,
} from "../../src/web/auto-refresh";

function setup() {
  const page = { visible: true, reachable: true };
  const refresh = vi.fn();
  const auto = createAutoRefresh({
    refresh,
    isVisible: () => page.visible,
    isReachable: async () => page.reachable,
  });
  return { page, refresh, auto };
}

/** Lets the reachability check finish without moving the clock. */
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-02-01T10:00:00.000Z") });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("AC-U15: automatic refresh", () => {
  test("refreshes every 10 seconds while visible, not at start", async () => {
    const { refresh, auto } = setup();
    auto.start();
    expect(refresh).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(AUTO_REFRESH_INTERVAL_MS - 1);
    expect(refresh).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(refresh).toHaveBeenCalledTimes(1);
    auto.finished();
    await vi.advanceTimersByTimeAsync(AUTO_REFRESH_INTERVAL_MS);
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(AUTO_REFRESH_INTERVAL_MS).toBe(10_000);
  });

  test("never runs two refreshes at once", async () => {
    const { refresh, auto } = setup();
    auto.start();
    await vi.advanceTimersByTimeAsync(AUTO_REFRESH_INTERVAL_MS * 3);
    auto.trigger();
    await settle();
    expect(refresh).toHaveBeenCalledTimes(1);
    auto.finished();
    await vi.advanceTimersByTimeAsync(AUTO_REFRESH_INTERVAL_MS);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  test("focus and visibility events together cause one refresh and one timer", async () => {
    const { refresh, auto } = setup();
    auto.start();
    await vi.advanceTimersByTimeAsync(5_000);
    auto.trigger();
    await settle();
    auto.finished();
    auto.trigger();
    await settle();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(1);
    // The interval counts from the last refresh.
    await vi.advanceTimersByTimeAsync(AUTO_REFRESH_INTERVAL_MS - 1);
    expect(refresh).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  test("a later focus event refreshes again", async () => {
    const { refresh, auto } = setup();
    auto.start();
    auto.trigger();
    await settle();
    auto.finished();
    await vi.advanceTimersByTimeAsync(MIN_REFRESH_GAP_MS);
    auto.trigger();
    await settle();
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  test("a hidden page has no timer; becoming visible refreshes at once", async () => {
    const { page, refresh, auto } = setup();
    auto.start();
    page.visible = false;
    auto.trigger();
    await settle();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(AUTO_REFRESH_INTERVAL_MS * 5);
    expect(refresh).not.toHaveBeenCalled();
    page.visible = true;
    auto.trigger();
    await settle();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(1);
  });

  test("a page that starts hidden refreshes only once it is visible", async () => {
    const { page, refresh, auto } = setup();
    page.visible = false;
    auto.start();
    await vi.advanceTimersByTimeAsync(AUTO_REFRESH_INTERVAL_MS * 2);
    expect(refresh).not.toHaveBeenCalled();
    page.visible = true;
    auto.trigger();
    await settle();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  test("pauses while any block is held and resumes at the next regular occasion", async () => {
    const { refresh, auto } = setup();
    auto.start();
    const releaseA = auto.block();
    const releaseB = auto.block();
    await vi.advanceTimersByTimeAsync(AUTO_REFRESH_INTERVAL_MS * 2);
    auto.trigger();
    await settle();
    expect(refresh).not.toHaveBeenCalled();
    releaseA();
    releaseA(); // releasing twice must not lift the other block
    await vi.advanceTimersByTimeAsync(AUTO_REFRESH_INTERVAL_MS);
    expect(refresh).not.toHaveBeenCalled();
    releaseB();
    expect(refresh).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(AUTO_REFRESH_INTERVAL_MS);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  test("stop removes the timer; later events do nothing; it can start again", async () => {
    const { refresh, auto } = setup();
    auto.start();
    auto.stop();
    expect(vi.getTimerCount()).toBe(0);
    auto.trigger();
    await settle();
    expect(refresh).not.toHaveBeenCalled();
    auto.start();
    auto.start();
    expect(vi.getTimerCount()).toBe(1);
  });

  test("an unreachable server is not asked to refresh; the interval goes on", async () => {
    const { page, refresh, auto } = setup();
    auto.start();
    page.reachable = false;
    await vi.advanceTimersByTimeAsync(AUTO_REFRESH_INTERVAL_MS * 2);
    expect(refresh).not.toHaveBeenCalled();
    page.reachable = true;
    await vi.advanceTimersByTimeAsync(AUTO_REFRESH_INTERVAL_MS);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  test("a block, a hidden page or a stop during the reachability check prevents the refresh", async () => {
    const { page, refresh, auto } = setup();
    auto.start();
    auto.trigger();
    const release = auto.block();
    await settle();
    expect(refresh).not.toHaveBeenCalled();
    release();

    await vi.advanceTimersByTimeAsync(MIN_REFRESH_GAP_MS);
    auto.trigger();
    page.visible = false;
    await settle();
    expect(refresh).not.toHaveBeenCalled();
    page.visible = true;

    await vi.advanceTimersByTimeAsync(MIN_REFRESH_GAP_MS);
    auto.trigger();
    auto.stop();
    await settle();
    expect(refresh).not.toHaveBeenCalled();

    // None of these leaves the refresh stuck.
    auto.start();
    await vi.advanceTimersByTimeAsync(AUTO_REFRESH_INTERVAL_MS);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
