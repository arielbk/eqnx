import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { ThemeToggle } from "./ThemeToggle.tsx";

test("ThemeToggle renders an accessible toggle button", () => {
  const html = renderToStaticMarkup(<ThemeToggle />);

  expect(html).toContain('type="button"');
  expect(html).toContain('aria-label="Toggle color theme"');
  // aria-pressed must be present so assistive tech reports the toggle state.
  expect(html).toContain("aria-pressed=");
});

test("ThemeToggle does not throw when rendered without a DOM", () => {
  // The node test environment has no window/localStorage/matchMedia; the
  // component must render its initial markup without reaching for them.
  expect(() => renderToStaticMarkup(<ThemeToggle />)).not.toThrow();
});

test("the bare variant is a borderless 32px icon button in the subtle colour", () => {
  const html = renderToStaticMarkup(<ThemeToggle variant="bare" />);
  expect(html).toContain("size-8");
  expect(html).toContain("border-0");
  expect(html).toContain("text-subtle");
  expect(html).not.toContain("rounded-full");
});

test("the default variant keeps the bordered round button", () => {
  const html = renderToStaticMarkup(<ThemeToggle />);
  expect(html).toContain("rounded-full");
  expect(html).toContain("border-border");
});
