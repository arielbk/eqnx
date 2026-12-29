import type { ReactNode } from "react";
import { cn } from "../../src/lib/utils.ts";
import { BODY, HEADING } from "./type.ts";
import "./row.css";

/**
 * Words and what they are about, side by side: a narrow and a wide column that
 * can swap places. Stacked, the words always come first.
 */
export function Row({
  title,
  text,
  flip = false,
  top = false,
  children,
}: {
  title: ReactNode;
  text?: ReactNode;
  /** The wide column on the left. */
  flip?: boolean;
  /** Lined up at the top, where the wide column is words too. */
  top?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      className="row"
      data-flip={flip || undefined}
      data-top={top || undefined}
    >
      <div className="flex flex-col gap-3.5 md:gap-[18px]">
        <h2 className={HEADING}>{title}</h2>
        {text && <p className={cn(BODY, "max-w-[560px]")}>{text}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}
