// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { motionMs, useExit } from "./motion.ts";

const root = document.documentElement;

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  root.style.removeProperty("--dur-test");
});

test("reads a duration in either unit, since the minifier rewrites 150ms as .15s", () => {
  root.style.setProperty("--dur-test", "150ms");
  expect(motionMs("--dur-test")).toBe(150);
  root.style.setProperty("--dur-test", ".15s");
  expect(motionMs("--dur-test")).toBe(150);
});

test("stays mounted while closing, and reopening halfway cancels the exit", () => {
  root.style.setProperty("--dur-test", ".1s");
  const { result, rerender } = renderHook(
    ({ open }) => useExit(open, "--dur-test"),
    { initialProps: { open: true } },
  );
  rerender({ open: false });
  expect(result.current).toEqual({ mounted: true, closing: true });

  act(() => vi.advanceTimersByTime(60));
  rerender({ open: true });
  act(() => vi.advanceTimersByTime(200));
  expect(result.current).toEqual({ mounted: true, closing: false });

  rerender({ open: false });
  act(() => vi.advanceTimersByTime(100));
  expect(result.current).toEqual({ mounted: false, closing: false });
});

test("unmounts at once where there is no stylesheet", () => {
  const { result, rerender } = renderHook(
    ({ open }) => useExit(open, "--dur-missing"),
    { initialProps: { open: true } },
  );
  rerender({ open: false });
  expect(result.current.mounted).toBe(false);
});
