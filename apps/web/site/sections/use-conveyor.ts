import { useEffect, useLayoutEffect, useRef } from "react";
import { easeOut, motionMs, prefersReducedMotion } from "../../src/lib/motion.ts";
import { demoTask } from "../demo/task-store.ts";

type Before = {
  runs: number;
  /** Where each row is drawn, from the top of the panel, in screen pixels. */
  rows: Map<HTMLElement, number>;
  listBottom: number;
  panelHeight: number;
};

type Moving = { animations: Animation[]; leaving: HTMLElement };

/** Rows reach a little past the list, with their highlight. */
const SIDE = "-20px";

/**
 * Moves a new session onto the top of the app's session list. The whole list
 * travels as one strip: the new row comes out from under the list's header, the
 * others make room, and the last one leaves past the bottom edge. Layout commits
 * at once and one transform runs over it, so a second run can start from
 * wherever the first has got to.
 *
 * The rows belong to the app's component, so this works on what it rendered.
 */
export function useConveyor(runs: number) {
  const panel = useRef<HTMLDivElement>(null);
  const before = useRef<Before | null>(null);
  const moving = useRef<Moving | null>(null);

  // The store tells its listeners before React has touched the page.
  useEffect(
    () =>
      demoTask.subscribe(() => {
        const element = panel.current;
        const list = element?.querySelector("ol");
        if (!element || !list || before.current) return;
        const top = element.getBoundingClientRect().top;
        const offset = translateY(list);
        before.current = {
          runs: demoTask.get().runs.length,
          rows: new Map(
            ([...list.children] as HTMLElement[]).map((row) => [
              row,
              row.getBoundingClientRect().top - top,
            ]),
          ),
          listBottom:
            list.getBoundingClientRect().bottom - offset * scaleOf(list) - top,
          panelHeight: element.getBoundingClientRect().height,
        };
      }),
    [],
  );

  useLayoutEffect(() => {
    const element = panel.current;
    const list = element?.querySelector("ol");
    const was = before.current;
    before.current = null;
    if (!element || !list || !was) return;

    const previous = moving.current;
    const ghosts = previous ? [...previous.leaving.children] : [];
    stop(moving);

    const duration = motionMs("--row-collapse-dur");
    if (!duration || typeof list.animate !== "function") return;
    const survivor = [...was.rows.keys()].find((row) => row.isConnected);
    if (runs === 0 || !survivor || prefersReducedMotion()) {
      // Starting over is not a step back through the work, so nothing travels.
      list.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: motionMs("--dur-reveal"),
        easing: easeOut(),
      });
      return;
    }

    const scale = scaleOf(list);
    const top = element.getBoundingClientRect().top;
    const offset =
      (was.rows.get(survivor)! -
        (survivor.getBoundingClientRect().top - top)) /
      scale;
    const box = list.getBoundingClientRect();
    const height = box.height / scale;
    const visible = (was.listBottom - (box.top - top)) / scale;

    const leaving = list.cloneNode(false) as HTMLElement;
    leaving.setAttribute("aria-hidden", "true");
    leaving.inert = true;
    leaving.dataset.leaving = "";
    leaving.append(
      ...[...was.rows.keys()]
        .filter((row) => !row.isConnected)
        .map((row) => row.cloneNode(true)),
      ...ghosts,
    );
    list.after(leaving);
    leaving.style.top = `${list.offsetTop + list.offsetHeight}px`;

    const timing = { duration, easing: easeOut() };
    const slide = (clipFrom: string, clipTo: string) => [
      { transform: `translateY(${offset}px)`, clipPath: clipFrom },
      { transform: "translateY(0)", clipPath: clipTo },
    ];
    // Each clip runs against the slide, so the list's edges stay where they are.
    const leavingHeight = leaving.getBoundingClientRect().height / scale;
    const animations = [
      list.animate(
        slide(
          `inset(${-offset}px ${SIDE} ${height - visible + offset}px)`,
          `inset(0px ${SIDE} 0px)`,
        ),
        timing,
      ),
      leaving.animate(
        slide(
          `inset(0px ${SIDE} ${leavingHeight + height - visible + offset}px)`,
          `inset(0px ${SIDE} ${leavingHeight}px)`,
        ),
        timing,
      ),
    ];
    // An open row that leaves, or a list shown in full, changes the height.
    const panelHeight = element.getBoundingClientRect().height;
    if (Math.abs(panelHeight - was.panelHeight) > 1)
      animations.push(
        element.animate(
          [{ height: `${was.panelHeight}px` }, { height: `${panelHeight}px` }],
          timing,
        ),
      );
    moving.current = { animations, leaving };
    animations[0]!.onfinish = () => stop(moving);
  }, [runs]);

  useEffect(() => () => stop(moving), []);

  return panel;
}

function stop(moving: { current: Moving | null }) {
  if (!moving.current) return;
  for (const animation of moving.current.animations) animation.cancel();
  moving.current.leaving.remove();
  moving.current = null;
}

/** Screen pixels per CSS pixel inside a zoomed piece of the app. */
function scaleOf(element: HTMLElement): number {
  return (
    element.getBoundingClientRect().width /
    parseFloat(getComputedStyle(element).width)
  );
}

function translateY(element: HTMLElement): number {
  const { transform } = getComputedStyle(element);
  return transform === "none" ? 0 : new DOMMatrixReadOnly(transform).m42;
}
