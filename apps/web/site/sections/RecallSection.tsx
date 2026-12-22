import { useEffect, useRef, useState } from "react";
import { matchTask, RECALL_TASKS, type RecallTask } from "../demo/recall.ts";
import { useDemoTask } from "../demo/task-store.ts";
import { NextStep } from "./NextStep.tsx";
import { DEFAULT_PROMPT, RecallPhrases, RecallPrompt } from "./RecallPrompt.tsx";
import { BODY } from "./type.ts";
import { useSwap } from "./use-swap.ts";
import { useTypedEntrance } from "./use-typed-entrance.ts";
import "./recall.css";

const FOUND_AFTER = 180;
/** Half a word matches nothing, so wait for a real pause before saying so. */
const NOT_FOUND_AFTER = 900;

const NO_MATCH = "Nothing in this demo matches that.";

export function RecallSection() {
  const { timeline } = useDemoTask();
  const [value, setValue] = useState(DEFAULT_PROMPT);
  const [task, setTask] = useState<RecallTask>(RECALL_TASKS[0]!);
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

  const html = task.nextStep ?? timeline.state?.nextStep ?? "";
  const next = useSwap(html, swap);
  const status = matched ? task.title : NO_MATCH;
  const waiting = typed !== undefined && typed < DEFAULT_PROMPT.length;

  return (
    <section className="px-(--site-gutter) pt-32 md:pt-44 lg:pt-52">
      <h2 className="sr-only">Pick up where you left off.</h2>
      <div
        ref={section}
        className="flex flex-col gap-28 lg:flex-row lg:items-end lg:justify-between lg:gap-10"
      >
        <div className="recall-ask flex min-w-0 max-w-[780px] flex-col gap-9 lg:flex-1">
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
          <p className={`${BODY} max-w-[490px] md:ml-(--prompt-indent)`}>
            Say it however you remember it. Your agent finds the task, reads
            where things stand and starts on what’s next.
          </p>
          <RecallPhrases
            value={value}
            engaged={engaged}
            onPick={(phrase) => {
              skip();
              ask(phrase);
            }}
          />
        </div>
        <div className="relative w-full max-w-[400px] shrink-0 lg:w-[360px] xl:w-[400px]">
          <p
            role="status"
            className="recall-found absolute bottom-full left-0 m-0 pb-3 text-[14px] leading-5 text-secondary"
          >
            {engaged && (
              <span key={status} className="recall-status">
                {status}
              </span>
            )}
          </p>
          <div
            className="recall-next flex min-h-[200px] justify-center rounded-[12px] border border-line bg-bg py-5 md:h-[267px]"
            data-waiting={waiting || undefined}
            data-unmatched={!matched || undefined}
          >
            <div
              className="app-piece w-full px-5 md:w-[282px] md:pt-[7px] md:pr-[18px] md:pl-2 md:[--app-zoom:1.25] lg:[--app-zoom:1.12] xl:[--app-zoom:1.25]"
            >
              <NextStep html={next.shown} proseRef={swap} className={next.className} />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
