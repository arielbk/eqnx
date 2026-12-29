import type { ReactNode } from "react";
import { useDesktopRail } from "../lib/use-desktop-rail.ts";
import { Link } from "react-router";
import { AccountControl } from "./AccountControl.tsx";
import { ThemeButton } from "./ThemeButton.tsx";
import { CloudFreshness } from "./CloudFreshness.tsx";
import { Wordmark } from "./Wordmark.tsx";

export function AppHeader({
  project,
  projectHref,
  context,
  bordered = true,
  aside,
  freshness = "always",
}: {
  project?: string;
  projectHref?: string;
  context?: string;
  bordered?: boolean;
  /** Optional content pinned to the right of the header. */
  aside?: ReactNode;
  /** Whether to say how old the page is; a page showing its own error needn't. */
  freshness?: "always" | "failures" | "never";
}) {
  // The desktop rail owns navigation and account controls at wider sizes.
  if (useDesktopRail()) return null;
  return (
    <>
      <header
        className={`flex items-center justify-between gap-4 py-header-y ${
          bordered ? "border-b border-border" : ""
        }`}
      >
        <nav className="flex items-center gap-2.5 min-w-0" aria-label="Primary">
          <Link to="/tasks" className="shrink-0 text-heading hover:text-accent">
            <Wordmark className="mt-[3.14px] block w-12" />
          </Link>
          {project ? (
            <>
              <span className="shrink-0 text-text-muted" aria-hidden="true">
                /
              </span>
              {projectHref ? (
                <Link
                  to={projectHref}
                  className={`min-w-0 ${context ? "max-w-[40%]" : ""} truncate font-mono text-crumb text-text-muted no-underline hover:text-accent`}
                >
                  {project}
                </Link>
              ) : (
                <span
                  className={`min-w-0 ${context ? "max-w-[40%]" : ""} truncate font-mono text-crumb text-text-muted`}
                >
                  {project}
                </span>
              )}
            </>
          ) : null}
          {context ? (
            <>
              <span className="shrink-0 text-text-muted" aria-hidden="true">
                /
              </span>
              <span className="min-w-0 truncate font-mono text-crumb text-text-muted">
                {context}
              </span>
            </>
          ) : null}
        </nav>
        {/* The project's name gives way to the buttons, never the reverse. */}
        <div
          className={`flex items-center gap-3 ${aside ? "min-w-0" : "shrink-0"}`}
        >
          {aside}
          {/* Account and sync state are machine-global, so they live in the
            shared header rather than being passed in per page. */}
          <AccountControl />
          <ThemeButton />
        </div>
      </header>
      {/* A failure turns up later, so it takes no room: it fits in the gap above
          the page. */}
      <div
        className={
          freshness === "failures" ? "relative -top-2 h-0" : "pb-3 empty:hidden"
        }
      >
        {freshness !== "never" && (
          <CloudFreshness failuresOnly={freshness === "failures"} />
        )}
      </div>
    </>
  );
}
