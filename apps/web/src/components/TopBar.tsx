import { PanelLeft } from "lucide-react";
import { Link } from "react-router";
import { useTraceDataSource } from "../lib/trace-data-source.ts";
import { SIDEBAR_ID, type SidebarState } from "../lib/use-sidebar.ts";
import { AccountMenu } from "./AccountMenu.tsx";
import { LocalConnectionBadge } from "./LocalTraceConnection.tsx";
import { TopBarShell } from "./TopBarShell.tsx";

/**
 * The board's desktop bar, the same on every screen: the wordmark goes to the
 * task list, account and theme sit on the right. Beside a task it also carries
 * the sidebar's button. Nothing else in it changes, so moving between the list
 * and a task never shifts it.
 */
export function TopBar({ sidebar }: { sidebar?: SidebarState }) {
  const { capabilities } = useTraceDataSource();
  return (
    <TopBarShell
      wordmark={
        <Link className="top-bar-wordmark" to="/tasks">
          EQNX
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
        capabilities.account ? (
          <AccountMenu variant="bare" />
        ) : (
          <LocalConnectionBadge />
        )
      }
    />
  );
}
