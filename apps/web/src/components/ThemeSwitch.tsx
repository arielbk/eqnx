import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { useRef, type KeyboardEvent } from "react";
import { cn } from "../lib/utils.ts";
import { THEME_PREFERENCES, useThemePreference, type ThemePreference } from "../theme.ts";

const OPTIONS: Record<ThemePreference, { label: string; Icon: LucideIcon }> = {
  light: { label: "Light", Icon: Sun },
  dark: { label: "Dark", Icon: Moon },
  system: { label: "System", Icon: Monitor },
};

/**
 * Segmented Light / Dark / System theme control for the account menu. A
 * radiogroup with roving focus: arrow keys move and select, as native radios do.
 * Shares the theme store with `ThemeToggle`.
 */
export function ThemeSwitch() {
  const { preference, setPreference } = useThemePreference();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? -1
          : 0;
    let index: number;
    if (step !== 0) {
      const current = THEME_PREFERENCES.indexOf(preference);
      index = (current + step + THEME_PREFERENCES.length) % THEME_PREFERENCES.length;
    } else if (event.key === "Home") {
      index = 0;
    } else if (event.key === "End") {
      index = THEME_PREFERENCES.length - 1;
    } else {
      return;
    }
    const next = THEME_PREFERENCES[index];
    if (!next) return;
    event.preventDefault();
    setPreference(next);
    refs.current[index]?.focus();
  }

  return (
    <div
      role="radiogroup"
      aria-label="Theme"
      className="flex gap-0.5 p-0.5 rounded-[7px] border border-rail-border bg-segment-track"
      onKeyDown={handleKeyDown}
    >
      {THEME_PREFERENCES.map((value, index) => {
        const { label, Icon } = OPTIONS[value];
        const checked = value === preference;
        return (
          <button
            key={value}
            ref={(node) => {
              refs.current[index] = node;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            data-state={checked ? "checked" : "unchecked"}
            className={cn(
              "flex flex-1 items-center justify-center gap-[5px] h-[26px] rounded-[5px] border-0 px-1.5 text-[12px] leading-4 font-medium cursor-pointer",
              checked
                ? "bg-segment-active text-heading shadow-[inset_0_1px_0_var(--color-segment-highlight)]"
                : "bg-transparent text-subtle hover:text-heading",
            )}
            onClick={() => setPreference(value)}
          >
            <Icon size={12} aria-hidden="true" />
            {label}
          </button>
        );
      })}
    </div>
  );
}
