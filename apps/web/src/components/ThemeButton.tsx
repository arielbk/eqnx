import { Moon, Sun } from "lucide-react";
import { cn } from "../lib/utils.ts";
import { useThemePreference } from "../theme.ts";

/**
 * Switches between light and dark. Switching back to what the system uses goes
 * back to following it, so one button is enough where the full choice isn't.
 */
export function ThemeButton({
  variant = "default",
}: {
  variant?: "default" | "bare";
}) {
  const { resolved, system, setPreference } = useThemePreference();
  const next = resolved === "dark" ? "light" : "dark";
  const Icon = resolved === "dark" ? Moon : Sun;
  const label = `Use ${next} theme`;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => setPreference(next === system ? "system" : next)}
      className={cn(
        "t-control inline-flex shrink-0 cursor-pointer items-center justify-center",
        variant === "bare"
          ? "size-7 rounded-md border-0 bg-transparent text-subtle hover:text-heading"
          : "size-8 rounded-full border border-border bg-surface text-text hover:border-border-strong hover:text-accent",
      )}
    >
      <Icon size={variant === "bare" ? 15 : 16} aria-hidden="true" />
    </button>
  );
}
