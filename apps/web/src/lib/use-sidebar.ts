import { useCallback, useRef, useState } from "react";
import { readPreference, savePreference } from "./board-preferences.ts";
import { useWideSidebar } from "./use-desktop-rail.ts";

const openKey = "eqnx.sidebarPinned";

export const SIDEBAR_ID = "task-sidebar";

/**
 * Whether the task sidebar is open, shared by the top bar's button and the
 * sidebar itself. Wide windows remember the choice and push the page aside.
 * Narrower ones start closed and lay the sidebar over the page, so opening it
 * there is never remembered.
 */
export function useSidebar(available: boolean, forceOverlay = false) {
  // A split doc needs the whole width, so the list may only lie over it.
  const wide = useWideSidebar() && !forceOverlay;
  const [preference, setPreference] = useState(
    () => readPreference(openKey) !== "false",
  );
  const [overlayOpen, setOverlayOpen] = useState(false);
  // Leaving for the task list, or widening the window, closes the overlay so it
  // never comes back on its own.
  if (overlayOpen && (wide || !available)) setOverlayOpen(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const open = wide ? preference : overlayOpen;

  function toggle() {
    if (!wide) return setOverlayOpen(!overlayOpen);
    setPreference(!preference);
    savePreference(openKey, String(!preference));
  }

  const closeOverlay = useCallback((restoreFocus: boolean) => {
    setOverlayOpen(false);
    if (restoreFocus) buttonRef.current?.focus();
  }, []);

  return {
    open,
    overlay: !wide,
    /** Leaving the doc pins it again, so choosing a task must not close it. */
    pinsOnLeave: forceOverlay,
    toggle,
    closeOverlay,
    buttonRef,
  };
}

const docListKey = "eqnx.docListOpen";

/** The doc list that takes the sidebar's place beside an open doc. */
export function useDocList(): SidebarState {
  const [open, setOpen] = useState(
    () => readPreference(docListKey) !== "false",
  );
  const buttonRef = useRef<HTMLButtonElement>(null);
  function toggle() {
    setOpen(!open);
    savePreference(docListKey, String(!open));
  }
  return {
    open,
    overlay: false,
    pinsOnLeave: false,
    toggle,
    closeOverlay: () => {},
    buttonRef,
  };
}

export type SidebarState = ReturnType<typeof useSidebar>;
