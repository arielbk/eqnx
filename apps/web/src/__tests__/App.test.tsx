// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { vi, test, expect, beforeEach, afterEach } from "vitest";
import { render, cleanup, screen } from "@testing-library/react";

vi.mock("@tanstack/react-query", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-query")>();
  return {
    ...actual,
    QueryClientProvider: vi.fn(actual.QueryClientProvider),
  };
});

import { QueryClientProvider } from "@tanstack/react-query";
import { App } from "../App.tsx";

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(new Response("[]", { status: 200 })),
  );
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
  window.history.replaceState({}, "", "/");
  cleanup();
});

test("App wraps routes in QueryClientProvider", () => {
  render(<App />);
  expect(vi.mocked(QueryClientProvider)).toHaveBeenCalled();
});

function stubDesktop(width: number) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation((query: string) => ({
      matches: Number(/min-width: (\d+)px/.exec(query)?.[1] ?? Infinity) <= width,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

test("an empty board on desktop shows the top bar without a sidebar", async () => {
  stubDesktop(1440);
  window.history.replaceState({}, "", "/tasks");
  render(<App />);

  expect(
    await screen.findByRole("heading", {
      name: "Start a task from your agent. It shows up here.",
    }),
  ).toBeVisible();
  const bar = screen.getByTestId("top-bar");
  expect(bar).toHaveTextContent("EQNX");
  expect(
    screen.queryByRole("button", { name: "Toggle sidebar" }),
  ).not.toBeInTheDocument();
});

test("an empty board on a phone keeps its header instead of the top bar", async () => {
  window.history.replaceState({}, "", "/tasks");
  render(<App />);

  expect(
    await screen.findByRole("heading", {
      name: "Start a task from your agent. It shows up here.",
    }),
  ).toBeVisible();
  expect(screen.queryByTestId("top-bar")).not.toBeInTheDocument();
  expect(screen.getByRole("navigation", { name: "Primary" })).toBeVisible();
});
