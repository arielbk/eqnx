import { PanelLeft } from "lucide-react";
import { Link } from "react-router";
import { SIDEBAR_ID, type SidebarState } from "../lib/use-sidebar.ts";
import { AccountControl } from "./AccountControl.tsx";
import { CloudFreshness } from "./CloudFreshness.tsx";
import { ThemeButton } from "./ThemeButton.tsx";
import { TopBarShell } from "./TopBarShell.tsx";
import { Wordmark } from "./Wordmark.tsx";

/**
 * The board's desktop bar, the same on every screen: the wordmark goes to the
 * task list, the account sits on the right. Beside a task it also carries
 * the sidebar's button. Nothing else in it changes, so moving between the list
 * and a task never shifts it.
 */
export function TopBar({
  sidebar,
  taskRef,
}: {
  sidebar?: SidebarState;
  /** The task on screen, if there is one. */
  taskRef?: string;
}) {
  return (
    <TopBarShell
      wordmark={
        <Link className="top-bar-wordmark" to="/tasks">
          <Wordmark />
        </Link>
      }
      sidebarButton={
        sidebar && (
          <button
            ref={sidebar.buttonRef}
            type="button"
            className="top-bar-button t-control"
            aria-label="Toggle sidebar"
            title={sidebar.open ? "Close sidebar" : "Open sidebar"}
            aria-expanded={sidebar.open}
            aria-controls={sidebar.open ? SIDEBAR_ID : undefined}
            onClick={sidebar.toggle}
          >
            <PanelLeft size={15} aria-hidden="true" />
          </button>
        )
      }
      account={
        <>
          <CloudFreshness taskRef={taskRef} />
          <AccountControl variant="bare" />
          <ThemeButton variant="bare" />
        </>
      }
    />
  );
}
