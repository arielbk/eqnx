// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import type { ReactNode } from "react";
import { afterEach, beforeAll, describe, expect, test } from "vitest";
import { AppHeader } from "./AppHeader.tsx";

beforeAll(() => {
  // jsdom does not implement matchMedia; the header reads its breakpoint from it
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
});

function renderHeader(
  props: { project?: string; context?: string; aside?: ReactNode } = {},
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AppHeader {...props} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.theme;
});

describe("AppHeader", () => {
  test("renders the EQNX wordmark", () => {
    renderHeader();
    expect(screen.getByText("EQNX")).toBeInTheDocument();
  });

  test("wordmark opens the task browser on mobile", () => {
    renderHeader();
    const link = screen.getByRole("link", { name: "EQNX" });
    expect(link).toHaveAttribute("href", "/tasks");
  });

  test("renders the project crumb when project is provided", () => {
    renderHeader({ project: "trace-v2" });
    expect(screen.getByText("trace-v2")).toBeInTheDocument();
  });

  test("does not render a project crumb when project is omitted", () => {
    renderHeader();
    expect(screen.queryByText("/")).not.toBeInTheDocument();
  });

  test("renders the context crumb when both project and context are provided", () => {
    renderHeader({ project: "trace-v2", context: "My Task" });
    expect(screen.getByText("My Task")).toBeInTheDocument();
  });

  test("renders the aside slot content when provided", () => {
    renderHeader({ aside: <span>synced 2m ago</span> });
    expect(screen.getByText("synced 2m ago")).toBeInTheDocument();
  });

  test("carries the account control and the theme button", () => {
    renderHeader();
    // Global machine state belongs to the shared header, so every page that
    // uses it gets the account menu without opting in.
    expect(screen.getByRole("button", { name: /account/i })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Use dark theme" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    // What the system uses anyway is followed, not pinned.
    fireEvent.click(screen.getByRole("button", { name: "Use light theme" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(localStorage.getItem("trace.theme")).toBeNull();
  });
});
