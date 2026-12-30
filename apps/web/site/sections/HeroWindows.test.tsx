// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { STEPS, demoTask } from "../demo/task-store.ts";
import { HeroWindows } from "./HeroWindows.tsx";

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
/** Long enough for any run, one state update at a time. */
const settle = () => {
  for (let i = 0; i < 12; i++) wait(1000);
};
const agent = () => screen.getByRole("group", { name: "Your coding agent" });
const task = () => screen.getByRole("group", { name: "Example task" });
const pressReEnter = () =>
  fireEvent.click(screen.getByRole("button", { name: /re-enter|copied/i }));

const writeText = vi.fn(() => Promise.resolve());

beforeEach(() => {
  vi.useFakeTimers();
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
});

afterEach(() => {
  cleanup();
  demoTask.reset();
  writeText.mockClear();
  vi.useRealTimers();
});

it("waits for a press", () => {
  render(<HeroWindows />);
  settle();
  expect(agent()).toHaveTextContent("Shipping is done.");
  expect(agent()).toHaveTextContent("/exit");
  expect(demoTask.get().runs).toHaveLength(0);
});

it("pastes the prompt on the first press, and rests on the answer", () => {
  render(<HeroWindows />);
  pressReEnter();
  expect(writeText).toHaveBeenCalledOnce();
  settle();
  expect(agent()).toHaveTextContent("Starting on payment.");
  expect(demoTask.get().runs).toHaveLength(0);
});

it("finishes the step on the second press", () => {
  render(<HeroWindows />);
  pressReEnter();
  settle();
  pressReEnter();
  settle();
  expect(agent()).toHaveTextContent("Payment works. I updated the task.");
  expect(task()).toHaveTextContent("Cart, shipping and payment are done.");
  expect(task()).toHaveTextContent("Build the confirmation step.");
  expect(demoTask.get().runs).toHaveLength(1);
});

it("carries on when it is pressed again halfway", () => {
  render(<HeroWindows />);
  pressReEnter();
  pressReEnter();
  settle();
  expect(agent()).toHaveTextContent("Starting on payment.");
  expect(demoTask.get().runs).toHaveLength(0);
});

it("closes the session when another section does the step", () => {
  render(<HeroWindows />);
  pressReEnter();
  wait(600);
  act(() => demoTask.runNext("claude"));
  expect(agent()).toHaveTextContent("Payment works.");
  settle();
  expect(demoTask.get().runs).toHaveLength(1);
});

it("offers to start over once the plan is done", () => {
  render(<HeroWindows />);
  for (let i = 0; i < STEPS.length * 2; i++) {
    pressReEnter();
    settle();
  }
  pressReEnter();
  settle();
  expect(agent()).toHaveTextContent("Everything in the plan is done.");
  fireEvent.click(screen.getByRole("button", { name: "Start over" }));
  expect(screen.getByRole("button", { name: /re-enter/i })).toHaveFocus();
  settle();
  expect(task()).toHaveTextContent("Build the payment step.");
});
