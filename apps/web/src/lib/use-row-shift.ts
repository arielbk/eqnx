import { useLayoutEffect, useRef, type RefObject } from "react";
import type { TaskSummary } from "@trace/core/browser";
import { motionMs } from "./motion.ts";

type RowAction = (task: TaskSummary) => void | Promise<void>;
type Move = { id: string; wasPinned: boolean; before: Map<string, number> };

/**
 * Pinning sends a row to another group and every row between shifts by one.
 * This slides those rows to their new places and fades the pinned one in.
 *
 * Only a wrapped action arms it, for the one commit where that task's pin
 * changes, so the polling refetch never moves anything by itself.
 */
export function useRowShift(
  listRef: RefObject<HTMLElement | null>,
  tasks: TaskSummary[],
) {
  const move = useRef<Move | null>(null);
  const running = useRef<Animation[]>([]);

  useLayoutEffect(() => {
    const list = listRef.current;
    const armed = move.current;
    if (!armed) return;
    const task = tasks.find(({ id }) => id === armed.id);
    if (!list || !task) {
      move.current = null;
      return;
    }
    if ((task.pinnedAt !== null) === armed.wasPinned) {
      armed.before = measure(list);
      return;
    }
    move.current = null;

    for (const animation of running.current) animation.cancel();
    running.current = [];
    if (typeof list.animate !== "function") return;

    const styles = getComputedStyle(document.documentElement);
    const timing = {
      duration: motionMs("--dur-reveal"),
      easing: styles.getPropertyValue("--ease-out").trim() || "ease-out",
    };
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const listTop = list.getBoundingClientRect().top;
    const onScreen = (top: number) =>
      top + listTop > -100 && top + listTop < window.innerHeight;

    const after = measure(list);
    for (const element of shiftable(list)) {
      const key = element.dataset.shiftKey ?? "";
      const from = armed.before.get(key);
      const to = after.get(key) ?? 0;
      if (from === to || !(onScreen(to) || onScreen(from ?? to))) continue;
      if (from === undefined || key === armed.id) {
        running.current.push(
          element.animate([{ opacity: 0 }, { opacity: 1 }], timing),
        );
      } else if (!still) {
        running.current.push(
          element.animate(
            [
              { transform: `translateY(${from - to}px)` },
              { transform: "none" },
            ],
            timing,
          ),
        );
      }
    }
  }, [listRef, tasks]);

  return (action: RowAction | undefined): RowAction | undefined =>
    action &&
    (async (task) => {
      const list = listRef.current;
      if (list) {
        move.current = {
          id: task.id,
          wasPinned: task.pinnedAt !== null,
          before: measure(list),
        };
      }
      try {
        await action(task);
      } catch (error) {
        move.current = null;
        throw error;
      }
    });
}

function shiftable(list: HTMLElement): HTMLElement[] {
  return [...list.querySelectorAll<HTMLElement>("[data-shift-key]")];
}

/** Where each row is on screen, from the top of the list so scrolling is moot. */
function measure(list: HTMLElement): Map<string, number> {
  const top = list.getBoundingClientRect().top;
  return new Map(
    shiftable(list).map((element) => [
      element.dataset.shiftKey ?? "",
      element.getBoundingClientRect().top - top,
    ]),
  );
}
