// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { TextSwapLabel } from "./TextSwapLabel.tsx";

beforeEach(() => {
  vi.useFakeTimers();
  // Seconds, as the minified production stylesheet writes it.
  document.documentElement.style.setProperty("--text-swap-dur", ".15s");
});

afterEach(() => {
  vi.useRealTimers();
  document.documentElement.style.removeProperty("--text-swap-dur");
  cleanup();
});

test("the old label stays until it has faded out", () => {
  const { rerender } = render(<TextSwapLabel value="Copy" />);
  rerender(<TextSwapLabel value="Copied" />);

  act(() => vi.advanceTimersByTime(140));
  expect(screen.getByText("Copy")).toHaveClass("is-exit");
  act(() => vi.advanceTimersByTime(20));
  expect(screen.getByText("Copied")).toBeInTheDocument();
});

test("a value that changes back halfway does not leave the label hidden", () => {
  const { rerender } = render(<TextSwapLabel value="Copy" />);
  rerender(<TextSwapLabel value="Copied" />);
  act(() => vi.advanceTimersByTime(70));
  rerender(<TextSwapLabel value="Copy" />);

  expect(screen.getByText("Copy")).not.toHaveClass("is-exit");
  act(() => vi.advanceTimersByTime(500));
  expect(screen.getByText("Copy")).not.toHaveClass("is-exit");
});
