import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { TextSwapLabel } from "../../src/components/TextSwapLabel.tsx";
import { TOOL_LABELS } from "../../src/components/ToolMark.tsx";
import { buildReEnterPrompt } from "../../src/format.ts";
import { useExit } from "../../src/lib/motion.ts";
import { LeftOffPanel, TaskHeader } from "../../src/pages/TaskPage.tsx";
import { AgentRunPane } from "../demo/agent-run-pane.tsx";
import { agentAfter, captionFor } from "../demo/agent-run-script.ts";
import { useAgentRun } from "../demo/agent-run.ts";
import { demoTask, useDemoTask } from "../demo/task-store.ts";
import { StartOver } from "./StartOver.tsx";
import "./task-demo.css";
import { CAPTION } from "./type.ts";

export function TaskDemo() {
  const { timeline, archived, runs } = useDemoTask();
  const { task } = timeline;
  const prompt = buildReEnterPrompt(task.title, task.slug);

  const panel = useRef<HTMLDivElement>(null);
  const { run, beat, open, start, dismiss, startOver } = useAgentRun(panel);
  const pane = useExit(open, "--dur-panel-close");
  const [askedForProject, setAskedForProject] = useState(false);

  const done = demoTask.nextStep() === undefined;
  let caption = "Press Re-enter to hand this task to an agent.";
  if (open && run) caption = captionFor(run, beat);
  else if (askedForProject)
    caption = `In the app, this opens every task in ${task.projectSlug}.`;
  else if (archived)
    caption = "Archived. The same menu brings the task back.";
  else if (done)
    caption = "The plan is done. Every step is on the task.";
  else if (runs.length > 0)
    caption = `Press Re-enter again and ${TOOL_LABELS[agentAfter(runs.at(-1))]} picks it up from here.`;

  /** The app's own button, known by the prompt it copies. */
  const reEnterButton = () =>
    Array.from(panel.current?.querySelectorAll("button") ?? []).find(
      (button) => button.title === prompt,
    );

  // A pane that leaves with the focus in it hands it back to the button.
  useLayoutEffect(() => {
    if (!open && document.activeElement?.closest(".agent-pane"))
      reEnterButton()?.focus({ preventScroll: true });
  });

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      // An open menu takes the first Escape.
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // Pressed in another section, it is meant for that one.
      const { activeElement } = document;
      if (
        activeElement === document.body ||
        panel.current?.contains(activeElement)
      )
        dismiss();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  });

  function onClick(event: MouseEvent) {
    const button = (event.target as Element).closest("button");
    setAskedForProject(false);
    if (button && button === reEnterButton()) start();
  }

  // The app's link leads to a list this page does not have.
  function onLink(event: MouseEvent) {
    if (!(event.target as Element).closest("a")) return;
    event.preventDefault();
    event.stopPropagation();
    setAskedForProject(true);
  }

  return (
    // Above the next section, whose padding the caption hangs into.
    <section className="relative z-1 px-(--site-gutter)">
      <div
        ref={panel}
        onClick={onClick}
        onClickCapture={onLink}
        onAuxClickCapture={onLink}
        className="task-demo relative flex justify-center overflow-clip rounded-[12px] border border-line bg-bg md:pt-8"
      >
        <div className="app-piece @container w-full max-w-[924px] min-[1200px]:[--app-zoom:1.2]">
          <div className="flex flex-col gap-8 px-5 pt-6 md:gap-10 md:px-8">
            <TaskHeader
              titleAs="h2"
              timeline={timeline}
              isArchived={archived}
              onArchive={() => demoTask.setArchived(true)}
              onUnarchive={() => demoTask.setArchived(false)}
            />
            <LeftOffPanel task={task} state={timeline.state} />
          </div>
        </div>
        <div className="app-fade task-demo-fade" />
        {pane.mounted && run && (
          <AgentRunPane
            run={run}
            beat={beat}
            prompt={prompt}
            closing={pane.closing}
            onClose={dismiss}
          />
        )}
      </div>
      <p className={`${CAPTION} absolute inset-x-(--site-gutter) top-full pt-4`}>
        <TextSwapLabel value={caption} />
        {done && !open && (
          <>
            {" "}
            <StartOver
              onClick={() => {
                reEnterButton()?.focus({ preventScroll: true });
                startOver();
              }}
            />
          </>
        )}
      </p>
      {/* Only what was asked for here: the caption also follows other sections. */}
      <span className="sr-only" role="status">
        {open || askedForProject ? caption : ""}
      </span>
    </section>
  );
}
