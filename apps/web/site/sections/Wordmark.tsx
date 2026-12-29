import { useId } from "react";

/** Where the X crosses itself, in the drawing's own units. */
const HORIZON = 350;
const WORDMARK = { width: 2450, height: 860 };

const LETTERS =
  "M0 0L420 0L420 105.6L120 105.6L120 297.2L388 297.2L388 402.8L120 402.8L120 594.4L420 594.4L420 700L0 700ZM775 0H875A205 205 0 0 1 1080 205V495A205 205 0 0 1 875 700H775A205 205 0 0 1 570 495V205A205 205 0 0 1 775 0ZM775 105.6A85 85 0 0 0 690 190.6V509.4A85 85 0 0 0 775 594.4H875A85 85 0 0 0 960 509.4V190.6A85 85 0 0 0 875 105.6ZM794.4 647.2L943.2 647.2L1058.2 860L909.4 860ZM1230 0L1374 0L1640 482.4L1640 0L1760 0L1760 700L1616 700L1350 217.6L1350 700L1230 700ZM1870 0L2018.8 0L2160 229.2L2301.2 0L2450 0L2234.4 350L2450 700L2301.2 700L2160 470.8L2018.8 700L1870 700L2085.6 350Z";

/**
 * The open-spaced wordmark, cut by a horizon: light above, `below` under it.
 * The lower letters are whole and the light ones lie over them, so no seam shows.
 */
export function Wordmark({
  className,
  below = "#8a95a2",
}: {
  className?: string;
  below?: string;
}) {
  const id = useId();
  return (
    <svg
      viewBox={`0 0 ${WORDMARK.width} ${WORDMARK.height}`}
      role="img"
      aria-label="EQNX"
      className={className}
    >
      <clipPath id={id}>
        <rect width={WORDMARK.width} height={HORIZON} />
      </clipPath>
      <path d={LETTERS} fill={below} />
      <path d={LETTERS} fill="#f1f3f5" clipPath={`url(#${id})`} />
    </svg>
  );
}
