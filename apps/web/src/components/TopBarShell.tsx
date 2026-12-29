import type { ReactNode } from "react";
import "./top-bar.css";
import { Wordmark } from "./Wordmark.tsx";

/**
 * The bar's fixed layout. The connect screens use it bare: there is nowhere to
 * go and no account yet.
 */
export function TopBarShell({
  wordmark = (
    <span className="top-bar-wordmark">
      <Wordmark />
    </span>
  ),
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
      <div className="top-bar-tools">{account}</div>
    </header>
  );
}
