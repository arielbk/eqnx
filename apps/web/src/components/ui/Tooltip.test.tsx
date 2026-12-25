// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, expect, test } from "vitest";
import { AuthorMark } from "../AuthorMark.tsx";
import { Tooltip } from "./Tooltip.tsx";

beforeAll(() => {
  Object.defineProperty(globalThis, "ResizeObserver", {
    configurable: true,
    value: class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  });
});

afterEach(cleanup);

test("the label shows on keyboard focus, describes its trigger, and leaves on Escape", async () => {
  const user = userEvent.setup();
  render(
    <Tooltip label="1,234 tokens">
      <button type="button">1K</button>
    </Tooltip>,
  );
  expect(screen.queryByRole("tooltip")).toBeNull();

  await user.tab();
  expect(await screen.findByRole("tooltip")).toHaveTextContent("1,234 tokens");
  expect(screen.getByRole("button")).toHaveAccessibleDescription("1,234 tokens");

  await user.keyboard("{Escape}");
  expect(screen.queryByRole("tooltip")).toBeNull();
});

test("without a label the child renders alone", async () => {
  const user = userEvent.setup();
  render(
    <Tooltip label={undefined}>
      <button type="button">Plain</button>
    </Tooltip>,
  );
  await user.tab();
  expect(screen.getByRole("button")).not.toHaveAttribute("data-state");
});

test("hovering a doc's author says who changed it and when", async () => {
  const user = userEvent.setup();
  render(
    <AuthorMark
      author={{ kind: "machine", label: "Ada’s Mac" }}
      changedAt="2026-06-03T12:00:00.000Z"
    />,
  );
  await user.hover(screen.getByRole("img", { name: "Last changed on Ada’s Mac" }));
  const tooltip = await screen.findByRole("tooltip");
  expect(tooltip).toHaveTextContent("Last changed on Ada’s Mac");
  expect(tooltip).toHaveTextContent(/Jun 3, 2026/);
});
