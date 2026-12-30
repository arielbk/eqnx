import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { ask, DEFAULT_PROMPT, type Job, type Reply } from "../demo/ask.ts";
import { demoTasks } from "../demo/task-store.ts";
import { Row } from "./Row.tsx";
import "./terminal.css";
import { Swap } from "./Swap.tsx";
import { Window } from "./Window.tsx";
import { useTypedEntrance } from "./use-typed-entrance.ts";

/** How long the first job takes, and how far apart they finish. */
const WORK_MS = 2200;
const NEXT_JOB_MS = 900;

export function TerminalSection() {
  return (
    <Row
      title={
        <>
          Your agents <br />
          see it too.
        </>
      }
      text="A new session already knows what to do. Point it at one task, or let it work through the list."
    >
      <Window title="Your coding agent">
        <Terminal />
      </Window>
    </Row>
  );
}

/**
 * An agent's prompt, and a real one: what is typed here finds the example tasks,
 * and the work it starts shows in the sections above.
 */
function Terminal() {
  const [value, setValue] = useState(DEFAULT_PROMPT);
  const [reply, setReply] = useState<Reply>(() => ask(DEFAULT_PROMPT));
  /** Zero is what the page came with: said, but not done. */
  const [turn, setTurn] = useState(0);
  const [finished, setFinished] = useState<readonly Job[]>([]);
  const [touched, setTouched] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const { typed, skip } = useTypedEntrance(DEFAULT_PROMPT, root);
  const typing = typed !== undefined;
  const waiting = typing && typed < DEFAULT_PROMPT.length;

  useEffect(() => {
    if (turn === 0) return;
    const timers = reply.jobs.map((job, i) =>
      window.setTimeout(
        () => {
          // Another part of the page may have done this step meanwhile.
          if (jobIsCurrent(job)) job.task.runNext("claude");
          setFinished((jobs) => [...jobs, job]);
        },
        WORK_MS + i * NEXT_JOB_MS,
      ),
    );
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [turn, reply]);

  function submit() {
    const text = value.trim();
    if (!text) return;
    const next = ask(text, reply.asks);
    if (next.startOver) demoTasks.forEach((task) => task.reset());
    setFinished([]);
    setReply(next);
    setTurn(turn + 1);
    // The next thing typed is a new prompt.
    field.current?.select();
    // On a phone the keyboard covers the answer.
    if (window.matchMedia("(pointer: coarse)").matches) field.current?.blur();
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  }

  function stepIn() {
    skip();
    setTouched(true);
  }

  let line = 0;
  const order = () => ({ "--i": line++ }) as CSSProperties;

  return (
    <div
      ref={root}
      className="terminal"
      onClick={(event) => {
        // A terminal takes the focus wherever it is clicked, but its text can
        // still be selected.
        if (event.target instanceof HTMLButtonElement) return;
        if (window.getSelection()?.isCollapsed) field.current?.focus();
      }}
    >
      <div className="terminal-prompt" data-typing={typing || undefined}>
        <span className="text-highlight" aria-hidden="true">
          &gt;{" "}
        </span>
        <div className="terminal-field">
          <div className="terminal-copy" aria-hidden="true">
            <span className="terminal-typed">{value.slice(0, typed)}</span>
            {typing && <span className="terminal-caret" />}
            {value.slice(typed ?? value.length)}
            {"\u200b"}
          </div>
          <textarea
            ref={field}
            rows={1}
            maxLength={90}
            aria-label="Ask the example agent"
            placeholder="ask about a task"
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            value={value}
            onChange={(event) =>
              setValue(event.target.value.replace(/\n/g, " "))
            }
            onKeyDown={onKeyDown}
            onPointerDown={stepIn}
            onFocus={() => {
              stepIn();
              if (!touched && value === DEFAULT_PROMPT) field.current?.select();
            }}
          />
        </div>
      </div>
      <div role="status">
        <Swap view={String(turn)}>
          <div
            className="terminal-reply"
            data-waiting={waiting || undefined}
            data-live={turn > 0 || typing || undefined}
          >
            {reply.did && (
              <p className="terminal-dim" style={order()}>
                {reply.did}
              </p>
            )}
            <div>
              {reply.says.map((says) => (
                <p key={says} style={order()}>
                  {says}
                </p>
              ))}
            </div>
            {reply.jobs.length > 0 && (
              <div>
                {reply.jobs.map((job) => {
                  const done = finished.includes(job);
                  return (
                    <p
                      key={job.name}
                      className="terminal-job"
                      data-done={done || undefined}
                      style={order()}
                    >
                      <span className="terminal-job-name">{job.name}</span>
                      {turn > 0 && (
                        <span className="terminal-job-note">
                          {done ? job.done : job.doing}
                        </span>
                      )}
                    </p>
                  );
                })}
              </div>
            )}
          </div>
        </Swap>
      </div>
      <button type="button" className="terminal-run quiet" onClick={submit}>
        Run <kbd aria-hidden="true">↵</kbd>
      </button>
    </div>
  );
}

const jobIsCurrent = ({ task, done }: Job) => {
  const step = task.nextStep();
  return step !== undefined && done.startsWith(`built ${step.what},`);
};
