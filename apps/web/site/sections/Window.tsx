import type { ReactNode, Ref } from "react";
import { cn } from "../../src/lib/utils.ts";
import "./window.css";

/** The frame around every example on the page, so it reads as one. */
export function Window({
  title,
  action,
  className,
  ref,
  children,
}: {
  title: string;
  /** Sits at the right of the title bar. */
  action?: ReactNode;
  className?: string;
  ref?: Ref<HTMLDivElement>;
  children: ReactNode;
}) {
  return (
    <div
      ref={ref}
      className={cn("window", className)}
      role="group"
      aria-label={title}
    >
      <div className="window-bar">
        <span className="window-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span aria-hidden="true">{title}</span>
        {action && <span className="window-action">{action}</span>}
      </div>
      {children}
    </div>
  );
}
