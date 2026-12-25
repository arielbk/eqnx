import type { ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { Check, ChevronDown } from "lucide-react";
import type { TaskSummary } from "@trace/core/browser";
import { Dropdown, DropdownContent, DropdownTrigger } from "./ui/Dropdown.tsx";
import "./project-menu.css";

/** The task list's menu: all projects, one project, or the archive. */
export function ProjectMenu({
  tasks,
  archivedCount,
}: {
  /** Active tasks only: an archived-only project would open an empty list. */
  tasks: TaskSummary[];
  archivedCount: number;
}) {
  const { pathname, search } = useLocation();
  const params = new URLSearchParams(pathname === "/tasks" ? search : "");
  const selected = params.get("project");
  /** Keeps the list's grouping when only the project changes. */
  function listHref(project: string | null): string {
    const next = new URLSearchParams(params);
    if (project) next.set("project", project);
    else next.delete("project");
    const query = next.toString();
    return query ? `/tasks?${query}` : "/tasks";
  }
  const archived = pathname === "/archived";
  const projects = [...new Set(tasks.map((task) => task.projectSlug).filter(Boolean))].sort(
    (a, b) => a.localeCompare(b),
  );
  const label = archived ? "Archived" : (selected ?? "All projects");

  return (
    <Dropdown>
      <DropdownTrigger className="project-menu-trigger" onClick={releaseHeld}>
        <span className="project-menu-value">{label}</span>
        <ChevronDown size={10} aria-hidden="true" />
      </DropdownTrigger>
      <DropdownContent
        aria-label="Projects"
        side="bottom"
        align="end"
        sideOffset={6}
        className="project-menu"
      >
        {({ close }) => {
          const item = (
            to: string,
            checked: boolean,
            text: ReactNode,
            trailing?: ReactNode,
          ) => (
            <Link
              key={to}
              to={to}
              className="project-menu-item"
              aria-current={checked ? "page" : undefined}
              onClick={(event) => {
                holdInPlace(event.currentTarget);
                close();
              }}
            >
              <span className="project-menu-check">
                {checked && <Check size={14} aria-hidden="true" />}
              </span>
              <span className="project-menu-label">{text}</span>{" "}
              {trailing !== undefined && (
                <span className="project-menu-trailing">{trailing}</span>
              )}
            </Link>
          );
          return (
            <>
              {item(
                listHref(null),
                pathname === "/tasks" && selected === null,
                "All projects",
              )}
              {projects.map((slug) =>
                item(listHref(slug), selected === slug, slug),
              )}
              <div role="separator" className="project-menu-separator" />
              {item("/archived", archived, "Archived", archivedCount)}
            </>
          );
        }}
      </DropdownContent>
    </Dropdown>
  );
}

/**
 * Choosing a project hides the view toggle, which moves the trigger. Radix
 * would drag the closing menu along with it; the stylesheet keeps it here.
 */
function holdInPlace(item: HTMLElement) {
  const wrapper = item.closest<HTMLElement>(
    "[data-radix-popper-content-wrapper]",
  );
  wrapper?.style.setProperty("--held-at", wrapper.style.transform);
}

/** Reopened before it had gone, the menu belongs under its trigger again. */
function releaseHeld() {
  document
    .querySelector(".project-menu")
    ?.closest<HTMLElement>("[data-radix-popper-content-wrapper]")
    ?.style.removeProperty("--held-at");
}
