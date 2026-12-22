import {
  useEffect,
  useId,
  useLayoutEffect,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import type { Hint, Spot } from "../demo/guide.ts";
import "./beacon.css";
import { StartOver } from "./StartOver.tsx";

/** A dot that pulses where something can be explained, and the explanation. */
export function Beacon({
  hint,
  pointed = false,
  style,
  onStartOver,
}: {
  hint: Hint;
  /** The thing it explains is itself being pointed at. */
  pointed?: boolean;
  style?: CSSProperties;
  onStartOver: () => void;
}) {
  const [asked, setAsked] = useState(false);
  const open = Boolean(hint.auto) || pointed || asked;
  const id = useId();

  useEffect(() => {
    if (!asked) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAsked(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [asked]);

  return (
    <div
      className="beacon"
      data-spot={hint.spot}
      data-open={open || undefined}
      style={style}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") setAsked(true);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse") setAsked(false);
      }}
      onFocus={() => setAsked(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setAsked(false);
      }}
    >
      <button
        type="button"
        className="beacon-dot"
        aria-label="What is this?"
        aria-expanded={open}
        aria-controls={id}
      />
      <div id={id} className="beacon-card" inert={!open}>
        <p className="beacon-title">{hint.title}</p>
        <p className="beacon-text">{hint.text}</p>
        {hint.startOver && <StartOver onClick={onStartOver} />}
      </div>
    </div>
  );
}

type Place = { spot: Spot; dot: [number, number]; card: [number, number] };

/**
 * Finds a spot among the app's own elements, from the top left of `column`, in
 * its pixels. The column holds the beacon, so the two move together.
 */
export function useSpot(
  column: RefObject<HTMLElement | null>,
  spot: Spot,
  find: (spot: Spot) => Element | null | undefined,
): CSSProperties | undefined {
  const [place, setPlace] = useState<Place>();

  function measure() {
    const element = column.current;
    const target = element && find(spot);
    if (!element || !target) {
      setPlace(undefined);
      return;
    }
    const zoom = element.currentCSSZoom || 1;
    const from = element.getBoundingClientRect();
    const box = target.getBoundingClientRect();
    const x = (at: number) => Math.round((at - from.left) / zoom);
    const y = (at: number) => Math.round((at - from.top) / zoom);
    // Beside the words rather than the box they are in; for the next step, beside
    // its heading.
    const words = document.createRange();
    words.selectNodeContents(
      spot === "next" ? (target.previousElementSibling ?? target) : target,
    );
    const label = words.getClientRects()[0] ?? box;
    const next: Place =
      spot === "re-enter"
        ? {
            spot,
            dot: [x(box.right), y(box.top)],
            card: [x(box.right), y(box.bottom) + 12],
          }
        : {
            spot,
            dot: [x(label.right) + 14, y((label.top + label.bottom) / 2)],
            card: [x(box.left), y(box.bottom) + 12],
          };
    setPlace((now) =>
      now && JSON.stringify(now) === JSON.stringify(next) ? now : next,
    );
  }

  // Every commit: the app's text decides where things are.
  useLayoutEffect(measure);
  useEffect(() => {
    if (!column.current) return;
    const observer = new ResizeObserver(measure);
    observer.observe(column.current);
    return () => observer.disconnect();
  });

  if (place?.spot !== spot) return undefined;
  return {
    "--x": `${place.dot[0]}px`,
    "--y": `${place.dot[1]}px`,
    "--card-x": `${place.card[0] - place.dot[0]}px`,
    "--card-y": `${place.card[1] - place.dot[1]}px`,
  } as CSSProperties;
}
