import { PanelLeft } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
} from "react";
import { Sidebar } from "../../src/components/Sidebar.tsx";
import { TopBarShell } from "../../src/components/TopBarShell.tsx";
import { buildReEnterPrompt } from "../../src/format.ts";
import "../../src/components/panels.css";
import {
  usePanel,
  usePanelPace,
  useSlideOnShift,
} from "../../src/lib/motion.ts";
import type { SidebarState } from "../../src/lib/use-sidebar.ts";
import { LeftOffPanel, TaskHeader } from "../../src/pages/TaskPage.tsx";
import { AgentTerminal } from "../demo/agent-terminal.tsx";
import { agentAfter } from "../demo/agent-run-script.ts";
import { useAgentRun } from "../demo/agent-run.ts";
import { hintFor } from "../demo/guide.ts";
import { sidebarTasks } from "../demo/sidebar-tasks.ts";
import {
  demoTask,
  findDemoTask,
  useDemoTask,
  useDemoTimelines,
} from "../demo/task-store.ts";
import { Beacon, useSpot } from "./Beacon.tsx";
import "./task-demo.css";
import { useMedia } from "./use-media.ts";

/** The app edge to edge, with the agent's terminal as a window in front of it. */
export function TaskDemo() {
  const [shown, setShown] = useState(demoTask);
  const { timeline, archived, runs } = useDemoTask(shown);
  const { task } = timeline;
  const prompt = buildReEnterPrompt(task.title, task.slug);
  const tasks = sidebarTasks(useDemoTimelines());

  const panel = useRef<HTMLDivElement>(null);
  const sidebarButton = useRef<HTMLButtonElement>(null);
  const { run, beat, open, start, leave, startOver } = useAgentRun(
    panel,
    shown,
  );
  // As in the app: beside the task where there is room, else a card over it. It
  // starts closed, so the task is all there is to look at.
  const overlay = useMedia("(width < 1400px)");
  const [pinnedOpen, setPinnedOpen] = useState(false);
  const [overlayOpen, setOverlayOpen] = useState(false);
  if (overlayOpen && !overlay) setOverlayOpen(false);
  const sidebarOpen = overlay ? overlayOpen : pinnedOpen;
  const closeOverlay = useCallback((restoreFocus: boolean) => {
    setOverlayOpen(false);
    if (restoreFocus) sidebarButton.current?.focus({ preventScroll: true });
  }, []);
  // The same motion as in the app: the sidebar slides, and the task with it.
  const sidebarPanel = usePanel(sidebarOpen, String(overlay));
  const pace = usePanelPace(false, sidebarOpen);
  const taskColumn = useRef<HTMLDivElement>(null);
  useSlideOnShift(taskColumn, String(sidebarOpen && !overlay), String(overlay));
  const [askedForProject, setAskedForProject] = useState(false);

  const [seen, setSeen] = useState(false);
  const [atReEnter, setAtReEnter] = useState(false);
  const done = shown.nextStep() === undefined;
  const nextAgent = agentAfter(runs.at(-1));
  const hint = hintFor({
    run: open ? run : null,
    beat,
    seen,
    done,
    archived,
    nextAgent,
    askedForProject: askedForProject ? task.projectSlug : undefined,
  });
  // The terminal is not among the app's elements: it holds its own beacon.
  const place = useSpot(taskColumn, hint.spot, (spot) => {
    if (spot === "terminal") return null;
    if (spot === "re-enter") return reEnterButton();
    return panel.current?.querySelector(
      spot === "next"
        ? '[data-testid="state-next-step"]'
        : 'a[href*="?project="]',
    );
  });

  // What explains itself leaves when the visitor moves on.
  const dismissible = hint.auto && hint.spot !== "terminal";
  useEffect(() => {
    if (!dismissible) return;
    function dismiss(event: Event) {
      if (event instanceof KeyboardEvent && event.key !== "Escape") return;
      if ((event.target as Element).closest?.(".beacon")) return;
      setSeen(true);
      setAskedForProject(false);
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", dismiss);
    };
  }, [dismissible]);

  /** The app's own button, known by the prompt it copies. */
  function reEnterButton() {
    return Array.from(panel.current?.querySelectorAll("button") ?? []).find(
      (button) => button.title === prompt,
    );
  }

  const isReEnter = (target: EventTarget) => {
    const button = (target as Element).closest("button");
    return button !== null && button === reEnterButton();
  };

  function onClick(event: MouseEvent) {
    if (!isReEnter(event.target)) return;
    setAskedForProject(false);
    setSeen(false);
    start();
  }

  const beacon = (
    <Beacon
      // A new spot is a new dot; it does not travel there.
      key={hint.spot}
      hint={hint}
      pointed={hint.spot === "re-enter" && atReEnter}
      style={place}
      onStartOver={() => {
        reEnterButton()?.focus({ preventScroll: true });
        startOver();
      }}
    />
  );

  // The sidebar's links switch the task. The others lead to pages this one does
  // not have.
  function onLink(event: MouseEvent) {
    const link = (event.target as Element).closest("a");
    if (!link) return;
    event.preventDefault();
    event.stopPropagation();
    const next = findDemoTask(link.pathname.split("/").pop()!);
    setAskedForProject(!next);
    if (!next) return;
    if (next !== shown) {
      leave();
      setSeen(false);
      setShown(next);
    }
    if (overlay) closeOverlay(true);
  }

  const sidebar: SidebarState = {
    open: sidebarOpen,
    overlay,
    pinsOnLeave: false,
    toggle: () =>
      overlay ? setOverlayOpen(!overlayOpen) : setPinnedOpen(!pinnedOpen),
    closeOverlay,
    buttonRef: sidebarButton,
  };

  return (
    <section className="demo-stage">
      <div className="demo-windows">
        <div
          ref={panel}
          onClick={onClick}
          onClickCapture={onLink}
          onAuxClickCapture={onLink}
          onPointerOver={(event) =>
            setAtReEnter(
              event.pointerType === "mouse" && isReEnter(event.target),
            )
          }
          onPointerLeave={() => setAtReEnter(false)}
          className="task-demo app-piece"
        >
          <TopBarShell
            sidebarButton={
              <button
                ref={sidebarButton}
                type="button"
                className="demo-sidebar-toggle top-bar-button t-control"
                aria-label="Toggle sidebar"
                aria-expanded={sidebarOpen}
                onClick={sidebar.toggle}
              >
                <PanelLeft size={15} aria-hidden="true" />
              </button>
            }
          />
          <div
            className="demo-body"
            style={{ "--panel-dur": pace } as CSSProperties}
          >
            {sidebarPanel.mounted && (
              <Sidebar
                state={sidebar}
                panel={sidebarPanel}
                tasks={tasks}
                current={tasks.find(({ id }) => id === task.id)}
              />
            )}
            <div className="demo-task @container">
              <div
                ref={taskColumn}
                className="relative mx-auto flex max-w-[924px] flex-col gap-8 px-5 pt-3 md:gap-10 md:px-8"
              >
                <TaskHeader
                  key={`header-${task.id}`}
                  titleAs="h2"
                  timeline={timeline}
                  isArchived={archived}
                  onArchive={() => shown.setArchived(true)}
                  onUnarchive={() => shown.setArchived(false)}
                />
                <LeftOffPanel
                  key={task.id}
                  task={task}
                  state={timeline.state}
                />
                {place && beacon}
              </div>
            </div>
          </div>
          <div className="app-fade task-demo-fade" />
        </div>
        <AgentTerminal
          tool={open && run ? run.tool : nextAgent}
          run={open ? run : null}
          beat={beat}
          prompt={prompt}
        >
          {hint.spot === "terminal" && beacon}
        </AgentTerminal>
      </div>
      {/* Only what was asked for here: the hint also follows other sections. */}
      <span className="sr-only" role="status">
        {open || askedForProject ? `${hint.title}. ${hint.text}` : ""}
      </span>
    </section>
  );
}
