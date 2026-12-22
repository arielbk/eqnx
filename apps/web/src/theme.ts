/**
 * Theme resolution and application. The resolution logic is kept pure and
 * DOM-free so it can be unit-tested in the node test environment; the browser
 * wiring (localStorage, matchMedia, document) lives in `applyTheme` and the
 * `ThemeToggle` component, which only run in the real DOM.
 */

import { useSyncExternalStore } from "react";

export type Theme = "light" | "dark";

/** localStorage key holding an explicit user override of the OS preference. */
export const THEME_STORAGE_KEY = "trace.theme";

function isTheme(value: string | null): value is Theme {
  return value === "light" || value === "dark";
}

/**
 * Resolve the theme to show on load: an explicit stored override always wins;
 * otherwise the OS `prefers-color-scheme` decides.
 */
export function resolveInitialTheme(stored: string | null, prefersDark: boolean): Theme {
  if (isTheme(stored)) return stored;
  return prefersDark ? "dark" : "light";
}

/** The theme you get by toggling away from the current one. */
export function nextTheme(current: Theme): Theme {
  return current === "dark" ? "light" : "dark";
}

/**
 * Reflect the active theme on the document root via `data-theme`. The page
 * recolors in one frame: anything that eases its own colors, like a button,
 * would otherwise trail behind it.
 */
export function applyTheme(theme: Theme): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (root.dataset.theme === theme) return;
  root.dataset.themeSwitching = "";
  root.dataset.theme = theme;
  // Settles the new colors while none of them ease.
  void document.body?.offsetHeight;
  delete root.dataset.themeSwitching;
}

/**
 * What the user chose: an explicit theme, or "system" to follow the OS. Stored
 * under THEME_STORAGE_KEY as "light" | "dark"; "system" is stored as the key's
 * absence, so the pre-paint script in index.html needs no change.
 */
export type ThemePreference = Theme | "system";

export const THEME_PREFERENCES: readonly ThemePreference[] = ["light", "dark", "system"];

/** Read a stored value as a preference; anything unrecognised means "system". */
export function parseThemePreference(stored: string | null): ThemePreference {
  return isTheme(stored) ? stored : "system";
}

/** The theme a preference shows, given the OS preference. */
export function resolveTheme(preference: ThemePreference, prefersDark: boolean): Theme {
  if (preference !== "system") return preference;
  return prefersDark ? "dark" : "light";
}

/* ------------------------------------------------------------------------- *
 * Browser store. One module-level store backs every theme control, so the
 * account menu's switch and the one-button toggle can never disagree.
 * ------------------------------------------------------------------------- */

const DARK_QUERY = "(prefers-color-scheme: dark)";
const listeners = new Set<() => void>();
let detach: (() => void) | null = null;

function darkMedia(): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null;
  return window.matchMedia(DARK_QUERY);
}

function readStored(): string | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage.getItem(THEME_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function readThemePreference(): ThemePreference {
  return parseThemePreference(readStored());
}

function readPrefersDark(): boolean {
  return darkMedia()?.matches ?? false;
}

function notify(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    const media = darkMedia();
    const onMedia = () => {
      if (readThemePreference() === "system") {
        applyTheme(resolveTheme("system", readPrefersDark()));
      }
      notify();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== THEME_STORAGE_KEY) return;
      applyTheme(resolveTheme(readThemePreference(), readPrefersDark()));
      notify();
    };
    media?.addEventListener?.("change", onMedia);
    window.addEventListener("storage", onStorage);
    detach = () => {
      media?.removeEventListener?.("change", onMedia);
      window.removeEventListener("storage", onStorage);
    };
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      detach?.();
      detach = null;
    }
  };
}

/** Persist a preference, apply the theme it resolves to, and tell every control. */
export function setThemePreference(preference: ThemePreference): void {
  try {
    if (preference === "system") localStorage.removeItem(THEME_STORAGE_KEY);
    else localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Storage can be unavailable (private mode); the theme still applies.
  }
  applyTheme(resolveTheme(preference, readPrefersDark()));
  notify();
}

export interface ThemePreferenceState {
  preference: ThemePreference;
  resolved: Theme;
  setPreference: (preference: ThemePreference) => void;
}

/**
 * The shared theme preference. While on "system" it follows OS
 * `prefers-color-scheme` changes live. Server/no-DOM renders report
 * "system" resolving to light.
 */
export function useThemePreference(): ThemePreferenceState {
  const stored = useSyncExternalStore(subscribe, readStored, () => null);
  const prefersDark = useSyncExternalStore(subscribe, readPrefersDark, () => false);
  const preference = parseThemePreference(stored);
  return {
    preference,
    resolved: resolveTheme(preference, prefersDark),
    setPreference: setThemePreference,
  };
}
