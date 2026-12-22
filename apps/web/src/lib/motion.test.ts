// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { motionMs, useExit, usePanel } from "./motion.ts";

const root = document.documentElement;

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  root.style.removeProperty("--dur-test");
  root.style.removeProperty("--dur-panel");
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

test("a panel animates when toggled, not when the page around it changes", () => {
  root.style.setProperty("--dur-panel", "100ms");
  const { result, rerender } = renderHook(
    ({ open, context }) => usePanel(open, context),
    { initialProps: { open: true, context: "wide" } },
  );
  expect(result.current.entering).toBe(false);

  rerender({ open: false, context: "narrow" });
  expect(result.current.mounted).toBe(false);
  rerender({ open: true, context: "wide" });
  expect(result.current.entering).toBe(false);

  rerender({ open: false, context: "wide" });
  expect(result.current).toMatchObject({ mounted: true, closing: true });
  // Choosing a task closes the overlay and then changes the page under it.
  rerender({ open: false, context: "other task" });
  expect(result.current.closing).toBe(true);
  act(() => vi.advanceTimersByTime(100));
  expect(result.current.mounted).toBe(false);

  rerender({ open: true, context: "other task" });
  expect(result.current.entering).toBe(true);
});
