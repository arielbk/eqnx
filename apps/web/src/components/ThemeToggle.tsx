import { Moon, Sun } from "lucide-react";
import { cn } from "../lib/utils.ts";
import { nextTheme, useThemePreference, type Theme } from "../theme.ts";

/**
 * One-button light/dark toggle. It shares the theme store with the account
 * menu's `ThemeSwitch`, so the two never disagree; toggling always sets an
 * explicit theme (leaving "system").
 *
 * `variant="bare"` is the borderless 32x32 icon button the no-tasks corner pill
 * uses; the default keeps the bordered round button.
 */
export function ThemeToggle({ variant = "default" }: { variant?: "default" | "bare" }) {
  const { resolved, setPreference } = useThemePreference();

  function handleToggle() {
    // What is on screen is the truth: the root's data-theme was set before
    // first paint and by every change since.
    const shown = document.documentElement.dataset.theme;
    const current: Theme = shown === "light" || shown === "dark" ? shown : resolved;
    setPreference(nextTheme(current));
  }

  const isDark = resolved === "dark";
  const iconSize = variant === "bare" ? 15 : 14;

  return (
    <button
      type="button"
      className={cn(
        "t-control inline-flex items-center justify-center size-8 cursor-pointer",
        variant === "bare"
          ? "rounded-md border-0 bg-transparent text-subtle hover:text-heading"
          : "rounded-full border border-border bg-surface text-text hover:text-accent hover:border-border-strong",
      )}
      aria-label="Toggle color theme"
      aria-pressed={isDark}
      title={isDark ? "Switch to light theme" : "Switch to dark theme"}
      onClick={handleToggle}
    >
      {/* The default button shows where a click takes you; the bare pill
          button shows the theme you are in (moon in dark), per the design. */}
      <span
        className="t-icon-swap place-items-center"
        data-state={(variant === "bare" ? isDark : !isDark) ? "b" : "a"}
        aria-hidden="true"
      >
        <span className="t-icon inline-flex" data-icon="a">
          <Sun size={iconSize} />
        </span>
        <span className="t-icon inline-flex" data-icon="b">
          <Moon size={iconSize} />
        </span>
      </span>
    </button>
  );
}
