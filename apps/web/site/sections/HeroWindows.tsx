import { useRef, useState, type ReactNode } from "react";
import { CopyPromptButton } from "../../src/components/CopyPromptButton.tsx";
import { TextSwapLabel } from "../../src/components/TextSwapLabel.tsx";
import { buildReEnterPrompt } from "../../src/format.ts";
import { SCENES } from "../demo/agent-run-script.ts";
import { useAgentRun } from "../demo/agent-run.ts";
import { demoTask, useDemoTask } from "../demo/task-store.ts";
import { Swap } from "./Swap.tsx";
import { Window } from "./Window.tsx";

/** Shorter than the task's own title, which the list below has in full. */
const TITLE = "Rework the checkout";

/**
 * A task, and the agent that picks it up. The prompt that Re-enter copies shows
 * up in the agent's window by itself; the rest is in `useAgentRun`.
 */
export function HeroWindows() {
  const { timeline, runs } = useDemoTask();
  const task = useRef<HTMLDivElement>(null);
  const { phase, press } = useAgentRun(demoTask);
  // A dot points at Re-enter until it is pressed. From then on the agent's
  // answers are also read out, to someone who asked for them.
  const [pressed, setPressed] = useState(false);
  const scene = SCENES[runs.length]!;
  const { title, slug } = timeline.task;
  const ended = phase === "ended" || phase === "copied";
  const planDone = demoTask.nextStep() === undefined;

  return (
    <div className="hero-windows">
      <Window ref={task} title="Example task" className="task-window">
        <div className="task-window-body">
          <div className="task-window-top">
            <h2>{TITLE}</h2>
            <div className="press-here" data-pressed={pressed || undefined}>
              <CopyPromptButton
                label="Re-enter"
                copyLabel="Copy re-enter prompt"
                value={buildReEnterPrompt(title, slug)}
                onPress={() => {
                  setPressed(true);
                  press();
                }}
              />
            </div>
            <p className="task-window-stands">
              <TextSwapLabel value={scene.stands} />
            </p>
          </div>
          <div className="task-window-next">
            <h3>Next</h3>
            <p>
              <TextSwapLabel value={scene.next} />
            </p>
          </div>
        </div>
      </Window>

      <Window
        title="Your coding agent"
        className="agent-window"
        action={
          planDone && (
            <button
              type="button"
              className="quiet"
              onClick={() => {
                demoTask.reset();
                // This button goes away, and Re-enter is what comes next.
                task.current?.querySelector("button")?.focus();
              }}
            >
              Start over
            </button>
          )
        }
      >
        <div
          className="agent-lines"
          aria-live={pressed ? "polite" : "off"}
          data-working={phase === "working" || undefined}
        >
          <Swap view={`${ended ? "ended" : "open"}-${runs.length}`}>
            {ended ? (
              <div className="agent-session">
                <p data-old={runs.length === 0 || undefined}>{scene.ended}</p>
                <Prompt>/exit</Prompt>
              </div>
            ) : (
              <div className="agent-session" data-new>
                <Prompt>
                  Re-enter the eqnx task{" "}
                  <span className="whitespace-nowrap">{`"${TITLE}"`}</span>
                </Prompt>
                {(phase === "answer" || phase === "working") && (
                  <p>
                    {scene.answer[0]}
                    <br />
                    <span className="agent-doing">{scene.answer[1]}</span>
                  </p>
                )}
              </div>
            )}
          </Swap>
        </div>
      </Window>
    </div>
  );
}

function Prompt({ children }: { children: ReactNode }) {
  return (
    <p className="agent-prompt">
      <span className="text-highlight" aria-hidden="true">
        &gt;{" "}
      </span>
      {children}
    </p>
  );
}
