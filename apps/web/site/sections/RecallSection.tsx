import { useEffect, useRef, useState } from "react";
import { TextSwapLabel } from "../../src/components/TextSwapLabel.tsx";
import { matchTask, RECALL_TASKS, type RecallTask } from "../demo/recall.ts";
import { findDemoTask, useDemoTask } from "../demo/task-store.ts";
import {
  DEFAULT_PROMPT,
  RecallPhrases,
  RecallPrompt,
} from "./RecallPrompt.tsx";
import { BODY } from "./type.ts";
import { useSwap } from "./use-swap.ts";
import { useTypedEntrance } from "./use-typed-entrance.ts";
import "./recall.css";

const FOUND_AFTER = 180;
/** Half a word matches nothing, so wait for a real pause before saying so. */
const NOT_FOUND_AFTER = 900;

const NO_MATCH = "Nothing in this demo matches that.";

export function RecallSection() {
  const [value, setValue] = useState(DEFAULT_PROMPT);
  const [task, setTask] = useState<RecallTask>(RECALL_TASKS[0]!);
  const { timeline } = useDemoTask(findDemoTask(task.slug));
  const [matched, setMatched] = useState(true);
  const [engaged, setEngaged] = useState(false);
  const section = useRef<HTMLDivElement>(null);
  const swap = useRef<HTMLDivElement>(null);
  const { typed, skip } = useTypedEntrance(DEFAULT_PROMPT, section);

  const answer = (text: string) => {
    const found = matchTask(text);
    if (found) setTask(found);
    setMatched(Boolean(found));
  };

  const ask = (text: string) => {
    if (!text.trim()) return;
    setValue(text);
    setEngaged(true);
    answer(text);
  };

  useEffect(() => {
    if (!engaged) return;
    // An emptied field is not a question, so the last answer stands.
    if (!value.trim()) return;
    const timer = window.setTimeout(
      () => answer(value),
      matchTask(value) ? FOUND_AFTER : NOT_FOUND_AFTER,
    );
    return () => window.clearTimeout(timer);
  }, [value, engaged]);

  const html = timeline.state?.nextStep ?? "";
  const next = useSwap(html, swap);
  const waiting = typed !== undefined && typed < DEFAULT_PROMPT.length;

  return (
    <section className="recall-band">
      <div ref={section} className="recall-inner">
        <h2 className="sr-only">Pick up where you left off.</h2>
        <div className="recall-ask">
          <RecallPrompt
            value={value}
            typed={typed}
            onStepIn={skip}
            onChange={(text) => {
              setValue(text);
              setEngaged(true);
            }}
            onSubmit={ask}
          />
          <p className={`${BODY} recall-copy-text`}>
            Say it however you remember it. Your agent finds the task, reads
            where things stand and starts on what’s next.
          </p>
        </div>
        <div
          className="recall-next"
          data-waiting={waiting || undefined}
          data-unmatched={!matched || undefined}
        >
          <div className="recall-found">
            <p className="recall-label">Task</p>
            <p role="status" className="recall-title">
              <TextSwapLabel value={matched ? task.title : NO_MATCH} />
            </p>
            <p className="recall-project">
              {matched ? timeline.task.projectSlug : ""}
            </p>
          </div>
          <div className="recall-step">
            <h3 className="recall-label">Next</h3>
            <div
              ref={swap}
              className={`recall-prose ${next.className}`}
              dangerouslySetInnerHTML={{ __html: next.shown }}
            />
          </div>
        </div>
        <RecallPhrases
          value={value}
          onPick={(phrase) => {
            skip();
            ask(phrase);
          }}
        />
      </div>
    </section>
  );
}
