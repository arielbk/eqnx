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
import { BODY, HEADING } from "./type.ts";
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
  const step = demoTask.nextStep();
  const done = !step;
  const [pointed, setPointed] = useState<SessionTool>();
  const panel = useConveyor(runs.length);
  const firstAgent = useRef<HTMLButtonElement>(null);
  // Only for what was started here; other sections speak for themselves.
  const [said, setSaid] = useState("");

  function run(tool: SessionTool) {
    if (!step) return;
    demoTask.runNext(tool);
    setSaid(`${TOOL_LABELS[tool]} finished “${step.sessionTitle}”.`);
  }

  return (
    <section className="sessions-showcase">
      <div className="sessions-copy flex flex-col gap-4">
        <h2 className={HEADING}>Start in one agent,{" "}
          <br className="md:hidden" />
          finish in another.</h2>
        <p className={BODY}>
          Every session is recorded on the task, so the next one knows what the
          last one did.
        </p>
        <div className="handoff">
          <div
            className="agents"
            role="group"
            aria-label="Who does the next step"
            onPointerLeave={() => setPointed(undefined)}
          >
            {AGENTS.map(({ tool, size }, i) => (
              <button
                key={tool}
                ref={i === 0 ? firstAgent : undefined}
                type="button"
                data-agent={tool}
                aria-label={`Let ${TOOL_LABELS[tool]} do the next step`}
                aria-disabled={done}
                style={{ "--i": i, zIndex: AGENTS.length - i }}
                onClick={() => run(tool)}
                onPointerEnter={() => setPointed(tool)}
                onFocus={() => setPointed(tool)}
                onBlur={() => setPointed(undefined)}
                className="agent t-control"
              >
                <span className="agent-mark flex" aria-hidden="true">
                  <ToolMark tool={tool} size={size} />
                </span>
              </button>
            ))}
          </div>
          <div className="handoff-label">
            <p className="m-0 text-[15px] leading-[22px] font-semibold text-heading">
              {step
                ? pointed
                  ? `Hand it to ${TOOL_LABELS[pointed]}`
                  : "Hand over the next step"
                : "That’s the whole plan"}
            </p>
            <p className="m-0 text-[14px] leading-5 text-secondary">
              {step ? (
                step.sessionTitle
              ) : (
                <StartOver
                  onClick={() => {
                    demoTask.reset();
                    setSaid("Started over.");
                    // This button leaves with the line it is in.
                    firstAgent.current?.focus({ preventScroll: true });
                  }}
                />
              )}
            </p>
          </div>
          <span className="sr-only" role="status">
            {said}
          </span>
        </div>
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
