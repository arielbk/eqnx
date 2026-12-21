import type { ReactNode } from "react";
import { ThemeToggle } from "./ThemeToggle.tsx";
import "./top-bar.css";

/**
 * The bar's fixed layout. The connect screens use it bare: there is nowhere to
 * go and no account yet. Theme comes last so it holds still without one.
 */
export function TopBarShell({
  wordmark = <span className="top-bar-wordmark">EQNX</span>,
  sidebarButton,
  account,
}: {
  wordmark?: ReactNode;
  sidebarButton?: ReactNode;
  account?: ReactNode;
}) {
  return (
    <header className="top-bar" data-testid="top-bar">
      <div className="top-bar-lead">
        {wordmark}
        {sidebarButton}
      </div>
      <div className="top-bar-tools">
        {account}
        <ThemeToggle variant="bare" />
      </div>
    </header>
  );
}
