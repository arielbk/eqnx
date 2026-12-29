import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type RefObject,
} from "react";
import { TextSwapLabel } from "../../src/components/TextSwapLabel.tsx";
import { ToolMark } from "../../src/components/ToolMark.tsx";
import { buildReEnterPrompt } from "../../src/format.ts";
import { LeftOffPanel, TaskHeader } from "../../src/pages/TaskPage.tsx";
import { captionFor } from "../demo/agent-run-script.ts";
import { useAgentRun } from "../demo/agent-run.ts";
import { demoTask, useDemoTask } from "../demo/task-store.ts";
import "./hero-task.css";
import { shortState } from "./short-state.ts";

/**
 * One example task, live. Re-enter copies its prompt as in the app, and then an
 * agent does the next step: the caption tells it, and the task moves on.
 */
export function HeroTask() {
  const { timeline, archived } = useDemoTask();
  const card = useRef<HTMLDivElement>(null);
  useKeptHeight(card);
  const { run, beat, open, start, startOver } = useAgentRun(card, demoTask);
  const [atReEnter, setAtReEnter] = useState(false);
  const done = demoTask.nextStep() === undefined;
  const running = open && run !== null;
  const working = running && beat !== "updated";

  const caption = running
    ? captionFor(run, beat, done)
    : archived
      ? "Archived. Re-enter brings it back."
      : done
        ? "The plan is done."
        : atReEnter
          ? "Re-enter copies a prompt for any agent. Press it and watch."
          : "An example task in EQNX.";

  return (
    <section className="hero-task">
      <div
        ref={card}
        className="hero-card app-piece @container"
        onClickCapture={(event) => {
          // The project's page is not part of this one.
          if ((event.target as Element).closest("a")) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
        onClick={(event) => isReEnter(event) && start()}
        onPointerOver={(event) =>
          setAtReEnter(event.pointerType === "mouse" && isReEnter(event))
        }
        onPointerLeave={() => setAtReEnter(false)}
      >
        <TaskHeader
          titleAs="h2"
          timeline={timeline}
          isArchived={archived}
          onArchive={() => demoTask.setArchived(true)}
          onUnarchive={() => demoTask.setArchived(false)}
        />
        <LeftOffPanel
          task={timeline.task}
          state={shortState(timeline.state)}
          updatedAt={timeline.stateUpdatedAt}
          stateAuthor={timeline.stateAuthor}
        />
      </div>
      <p className="hero-caption" role="status">
        {running && (
          <span
            key={run.tool}
            className="hero-caption-mark"
            data-working={working || undefined}
            aria-hidden="true"
          >
            <ToolMark tool={run.tool} size={16} />
          </span>
        )}
        <TextSwapLabel value={caption} />
        {done && !working && (
          <button type="button" className="quiet underline" onClick={startOver}>
            Start over
          </button>
        )}
      </p>
    </section>
  );
}

/**
 * A run can leave the card with fewer lines, on a phone above all. It keeps the
 * height it had, so the page below does not move up. Only a new width measures
 * again: phones also resize when their address bar goes.
 */
function useKeptHeight(card: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const element = card.current;
    if (!element) return;
    let width = 0;
    function keep() {
      if (window.innerWidth === width) return;
      width = window.innerWidth;
      element!.style.minHeight = "";
      element!.style.minHeight = `${element!.offsetHeight}px`;
    }
    keep();
    window.addEventListener("resize", keep);
    return () => window.removeEventListener("resize", keep);
  }, [card]);
}

/** The app's own button, known by the prompt it copies. */
function isReEnter({ target }: MouseEvent): boolean {
  const { title, slug } = demoTask.get().timeline.task;
  return (
    (target as Element).closest("button")?.title ===
    buildReEnterPrompt(title, slug)
  );
}
