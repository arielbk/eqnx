// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test } from "vitest";
import { THEME_STORAGE_KEY } from "../theme.ts";
import { ThemeSwitch } from "./ThemeSwitch.tsx";
import { ThemeToggle } from "./ThemeToggle.tsx";

let osDark = false;
let mediaListeners: (() => void)[] = [];

function setOsDark(value: boolean) {
  osDark = value;
  act(() => {
    for (const listener of mediaListeners) listener();
  });
}

beforeEach(() => {
  osDark = false;
  mediaListeners = [];
  localStorage.clear();
  document.documentElement.dataset.theme = "light";
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      get matches() {
        return osDark;
      },
      media: query,
      addEventListener: (_: string, listener: () => void) => {
        mediaListeners.push(listener);
      },
      removeEventListener: (_: string, listener: () => void) => {
        mediaListeners = mediaListeners.filter((l) => l !== listener);
      },
    }),
  });
});

afterEach(cleanup);

test("is a labelled radiogroup of Light, Dark and System, defaulting to System", () => {
  render(<ThemeSwitch />);
  const group = screen.getByRole("radiogroup", { name: "Theme" });
  expect(group).toBeInTheDocument();
  expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual([
    "Light",
    "Dark",
    "System",
  ]);
  expect(screen.getByRole("radio", { name: "System" })).toBeChecked();
  // Roving focus: only the checked option is in the tab order.
  expect(screen.getByRole("radio", { name: "System" })).toHaveAttribute("tabindex", "0");
  expect(screen.getByRole("radio", { name: "Light" })).toHaveAttribute("tabindex", "-1");
});

test("reflects a stored explicit theme", () => {
  localStorage.setItem(THEME_STORAGE_KEY, "dark");
  render(<ThemeSwitch />);
  expect(screen.getByRole("radio", { name: "Dark" })).toBeChecked();
});

test("choosing a theme persists it and applies it to the document", async () => {
  const user = userEvent.setup();
  render(<ThemeSwitch />);
  await user.click(screen.getByRole("radio", { name: "Dark" }));
  expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(screen.getByRole("radio", { name: "Dark" })).toBeChecked();

  await user.click(screen.getByRole("radio", { name: "System" }));
  expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  expect(document.documentElement.dataset.theme).toBe("light");
});

test("arrow keys move the selection and focus, wrapping at the ends", () => {
  render(<ThemeSwitch />);
  const system = screen.getByRole("radio", { name: "System" });
  system.focus();
  fireEvent.keyDown(system, { key: "ArrowRight" });
  expect(screen.getByRole("radio", { name: "Light" })).toBeChecked();
  expect(screen.getByRole("radio", { name: "Light" })).toHaveFocus();
  fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
  expect(screen.getByRole("radio", { name: "System" })).toBeChecked();
  fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
  expect(screen.getByRole("radio", { name: "Dark" })).toBeChecked();
  expect(document.documentElement.dataset.theme).toBe("dark");
});

test("on System, an OS colour-scheme change applies live", () => {
  render(<ThemeSwitch />);
  setOsDark(true);
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(screen.getByRole("radio", { name: "System" })).toBeChecked();
});

test("an explicit theme ignores OS colour-scheme changes", async () => {
  const user = userEvent.setup();
  render(<ThemeSwitch />);
  await user.click(screen.getByRole("radio", { name: "Light" }));
  setOsDark(true);
  expect(document.documentElement.dataset.theme).toBe("light");
});

test("the switch and the one-button toggle never disagree", async () => {
  const user = userEvent.setup();
  render(
    <>
      <ThemeSwitch />
      <ThemeToggle />
    </>,
  );
  const toggle = screen.getByRole("button", { name: /toggle color theme/i });
  expect(toggle).toHaveAttribute("aria-pressed", "false");

  await user.click(toggle);
  expect(screen.getByRole("radio", { name: "Dark" })).toBeChecked();
  expect(toggle).toHaveAttribute("aria-pressed", "true");

  await user.click(screen.getByRole("radio", { name: "Light" }));
  expect(toggle).toHaveAttribute("aria-pressed", "false");
});
