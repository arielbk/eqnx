import { m, useReducedMotion } from "motion/react";
import {
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { cn } from "../../src/lib/utils.ts";
import { Swap } from "./Swap.tsx";

/**
 * A piece of the app that shows one view at a time. The new view pushes the old
 * one out of the layout and they crossfade, while the panel glides to the new
 * height. On a desktop every view has the same height, so there it holds still.
 *
 * After https://buildui.com/recipes/resizable-panel
 */
export function ResizablePanel({
  view,
  from,
  className,
  children,
  ...rest
}: Omit<ComponentProps<typeof m.div>, "children"> & {
  /** Names what is shown. A new name is a new view. */
  view: string;
  /** The side a new view comes in from: deeper is right, back is left. */
  from: "left" | "right";
  children: ReactNode;
}) {
  const content = useRef<HTMLDivElement>(null);
  const size = useSize(content);
  const still = useReducedMotion();

  return (
    <m.div
      {...rest}
      className={cn("piece app-piece @container", className)}
      initial={false}
      animate={{ height: size?.height ?? "auto" }}
      transition={
        // Text that wraps differently is not a change of view.
        still || size?.widthChanged
          ? { duration: 0 }
          : { type: "spring", bounce: 0, duration: 0.45 }
      }
    >
      <div ref={content} className="piece-content">
        <Swap view={view} from={from}>
          {children}
        </Swap>
      </div>
    </m.div>
  );
}

type Size = { height: number; width: number; widthChanged: boolean };

/** The element's size, in the pixels its styles are in, whatever its zoom. */
function useSize(ref: { current: HTMLElement | null }) {
  const [size, setSize] = useState<Size>();
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const { blockSize: height, inlineSize: width } = entry!.borderBoxSize[0]!;
      setSize((last) => ({
        height,
        width,
        widthChanged: last !== undefined && last.width !== width,
      }));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}
