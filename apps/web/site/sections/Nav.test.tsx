// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { Nav } from "./Nav.tsx";

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

test.each(["/", "/home"])("the logo on %s stays there", (path) => {
  window.history.replaceState(null, "", path);
  render(<Nav />);
  const logo = screen.getByLabelText<HTMLAnchorElement>("EQNX", {
    selector: "a",
  });
  expect(new URL(logo.href).pathname).toBe(path);
});
