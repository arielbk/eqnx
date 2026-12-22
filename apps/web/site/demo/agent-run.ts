import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { agentAfter, BEATS, type Beat, type Run } from "./agent-run-script.ts";
import { swapState } from "./agent-run-swap.ts";
import { demoTask } from "./task-store.ts";

/**
 * One agent picking the task up, from the pasted prompt to the updated page.
 * The store only changes at one point, so a run dismissed before it leaves the
 * task as it was, and one dismissed after it leaves the task a step further.
 * When another section moves the task on, what the run says is no longer true,
 * so it leaves.
 */
export function useAgentRun(root: RefObject<HTMLElement | null>) {
  // The run stays after it closes, for the pane to show on its way out.
  const [run, setRun] = useState<Run | null>(null);
  const [beat, setBeat] = useState<Beat>("open");
  const [open, setOpen] = useState(false);
  const finishSwap = useRef<() => void>(undefined);
  /** How many steps are done, as far as this run knows. */
  const finished = useRef(0);

  useEffect(
    () =>
      demoTask.subscribe(() => {
        if (demoTask.get().runs.length !== finished.current) setOpen(false);
      }),
    [],
  );

  const change = useCallback(
    (commit: () => void) => {
      finishSwap.current?.();
      if (root.current) finishSwap.current = swapState(root.current, commit);
      else commit();
    },
    [root],
  );

  useEffect(() => {
    if (!open || !run) return;
    const at = BEATS.findIndex(({ name }) => name === beat);
    const timer = window.setTimeout(() => {
      const next = BEATS[at + 1];
      if (!next) return setOpen(false);
      setBeat(next.name);
      if (next.name === "updated")
        change(() => {
          // Something else on the page may have moved the task on meanwhile.
          if (demoTask.nextStep() !== run.step) return;
          finished.current += 1;
          demoTask.runNext(run.tool);
        });
    }, BEATS[at]!.hold);
    return () => window.clearTimeout(timer);
  }, [open, run, beat, change]);

  function start() {
    finishSwap.current?.();
    const step = demoTask.nextStep();
    // Pressed again mid-run, the button copies as usual and the run carries on.
    if (!step || (open && run?.step === step)) return;
    const { runs } = demoTask.get();
    finished.current = runs.length;
    const previous = runs.at(-1);
    setRun({ step, tool: agentAfter(previous), previous });
    setBeat("open");
    setOpen(true);
  }

  return {
    run,
    beat,
    open,
    start,
    dismiss: () => setOpen(false),
    startOver() {
      setOpen(false);
      change(demoTask.reset);
    },
  };
}
