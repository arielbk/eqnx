import type { SessionTool } from "@trace/core/browser";
import { useRef, useState } from "react";
import { TOOL_LABELS, ToolMark } from "../../src/components/ToolMark.tsx";
import {
  buildTimelineTree,
  SessionsSection,
  type SessionRoot,
} from "../../src/pages/TaskPage.tsx";
import { demoTask, useDemoTask } from "../demo/task-store.ts";
import "./sessions-showcase.css";
import { StartOver } from "./StartOver.tsx";
import { BODY, CAPTION, HEADING } from "./type.ts";
import { useConveyor } from "./use-conveyor.ts";

const AGENTS: readonly { tool: SessionTool; size: number }[] = [
  { tool: "claude", size: 24 },
  { tool: "codex", size: 24 },
  { tool: "cursor", size: 26 },
];

export function SessionsShowcase() {
  const { timeline, runs } = useDemoTask();
  const sessions = buildTimelineTree(timeline.items.slice().reverse()).filter(
    (root): root is SessionRoot => root.kind === "session",
  );
  const done = !demoTask.nextStep();
  const panel = useConveyor(runs.length);
  const firstAgent = useRef<HTMLButtonElement>(null);
  // Only for what was started here; other sections speak for themselves.
  const [said, setSaid] = useState("");

  function run(tool: SessionTool) {
    const step = demoTask.nextStep();
    if (!step) return;
    demoTask.runNext(tool);
    setSaid(`${TOOL_LABELS[tool]} finished “${step.sessionTitle}”.`);
  }

  return (
    <section className="sessions-showcase">
      <div className="sessions-copy flex flex-col gap-4">
        <div className="flex items-center gap-3 pb-4">
          {AGENTS.map(({ tool, size }, i) => (
            <button
              key={tool}
              ref={i === 0 ? firstAgent : undefined}
              type="button"
              data-agent={tool}
              aria-label={`Let ${TOOL_LABELS[tool]} do the next step`}
              aria-disabled={done}
              onClick={() => run(tool)}
              className="agent t-control flex size-[52px] shrink-0 items-center justify-center rounded-full border border-[#35404b] bg-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <span className="agent-mark flex" aria-hidden="true">
                <ToolMark tool={tool} size={size} />
              </span>
            </button>
          ))}
          <p
            key={String(done)}
            className={`${CAPTION} agent-hint pl-1`}
          >
            {done ? (
              <>
                That’s the whole plan.{" "}
                <StartOver
                  onClick={() => {
                    demoTask.reset();
                    setSaid("Started over.");
                    // This button leaves with the line it is in.
                    firstAgent.current?.focus({ preventScroll: true });
                  }}
                />
              </>
            ) : (
              "Pick an agent to do the next step."
            )}
          </p>
          <span className="sr-only" role="status">
            {said}
          </span>
        </div>
        <h2 className={HEADING}>Start in one agent, finish in another.</h2>
        <p className={BODY}>
          Every session is recorded on the task, so the next one knows what the
          last one did.
        </p>
      </div>
      <div
        ref={panel}
        className="sessions-panel rounded-r-[12px] border border-l-0 border-line bg-bg"
      >
        <div className="app-piece @container w-full pt-5">
          <SessionsSection sessions={sessions} />
        </div>
      </div>
    </section>
  );
}
