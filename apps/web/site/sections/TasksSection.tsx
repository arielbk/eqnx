import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { TaskRow } from "../../src/components/TaskRow.tsx";
import { useRowShift } from "../../src/lib/use-row-shift.ts";
import { LeftOffPanel, TaskHeader } from "../../src/pages/TaskPage.tsx";
import { summarize } from "../demo/summaries.ts";
import {
  demoTasks,
  findDemoTask,
  useDemoTask,
  useDemoTimelines,
  type DemoTask,
} from "../demo/task-store.ts";
import { ResizablePanel } from "./ResizablePanel.tsx";
import { Row } from "./Row.tsx";
import { Window } from "./Window.tsx";
import { shortState } from "./short-state.ts";
import "./tasks-section.css";

export function TasksSection() {
  const [shown, setShown] = useState<DemoTask>();
  const panel = useRef<HTMLDivElement>(null);
  const focusNext = useRef<string>(undefined);

  // The view that had the focus is gone, so its counterpart takes it.
  useEffect(() => {
    if (!focusNext.current) return;
    panel.current
      ?.querySelector<HTMLElement>(focusNext.current)
      ?.focus({ preventScroll: true });
    focusNext.current = undefined;
  }, [shown]);

  function open(task: DemoTask) {
    focusNext.current = "[data-back]";
    setShown(task);
  }

  return (
    <Row
      title={
        <>
          See everything <br />
          you’re working on.
        </>
      }
      text="Every task, and what’s next on it. Come back after a week and you’ll know where you were."
    >
      <Window title="Example tasks">
        <ResizablePanel
          ref={panel}
          view={shown?.slug ?? "list"}
          from={shown ? "right" : "left"}
          className="tasks-piece"
          onClickCapture={(event) => {
            const link = (event.target as Element).closest("a");
            if (!link) return;
            event.preventDefault();
            event.stopPropagation();
            const task = findDemoTask(link.pathname.split("/").pop()!);
            if (task) open(task);
          }}
        >
          {shown ? (
            <OpenTask
              key={shown.slug}
              task={shown}
              onBack={() => {
                focusNext.current = `a[href$="${shown.slug}"]`;
                setShown(undefined);
              }}
            />
          ) : (
            <List />
          )}
        </ResizablePanel>
      </Window>
    </Row>
  );
}

function List() {
  const all = summarize(useDemoTimelines());
  const tasks = all.filter(({ archivedAt }) => archivedAt === null);
  const archived = all.length - tasks.length;
  const list = useRef<HTMLUListElement>(null);
  const shiftAfter = useRowShift(list, tasks);
  const change = (id: string) =>
    demoTasks.find((task) => task.get().timeline.task.id === id)!;
  // The app's rows measure the window, which the prerendered page doesn't have.
  const inBrowser = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  return (
    <div>
      <div className="flex items-baseline gap-3.5 pb-[18px]">
        <h3 className="m-0 text-page-title leading-[34px] font-bold tracking-[-0.02em] text-heading">
          Tasks
        </h3>
        <span className="text-[13px] leading-[18px] text-subtle">
          {tasks.length} open
        </span>
        {archived > 0 && (
          <button
            type="button"
            className="quiet ml-auto text-[13px]!"
            onClick={() => demoTasks.forEach((task) => task.setArchived(false))}
          >
            Bring back {archived} archived
          </button>
        )}
      </div>
      <ul ref={list} className="m-0 flex list-none flex-col p-0">
        {inBrowser &&
          tasks.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              showProject={false}
              showPinnedTag
              onArchive={({ id }) => change(id).setArchived(true)}
              onPin={shiftAfter(({ id }) => change(id).setPinned(true))}
              onUnpin={shiftAfter(({ id }) => change(id).setPinned(false))}
            />
          ))}
      </ul>
    </div>
  );
}

/** A task as its own page has it, in the list's place. */
function OpenTask({ task, onBack }: { task: DemoTask; onBack: () => void }) {
  const { timeline, archived } = useDemoTask(task);
  return (
    <div className="open-task flex flex-col gap-5">
      <button
        type="button"
        data-back
        className="quiet self-start text-[13px]! leading-[18px]!"
        onClick={onBack}
      >
        ← Tasks
      </button>
      <TaskHeader
        titleAs="h2"
        timeline={timeline}
        isArchived={archived}
        onArchive={() => task.setArchived(true)}
        onUnarchive={() => task.setArchived(false)}
      />
      <LeftOffPanel task={timeline.task} state={shortState(timeline.state)} />
    </div>
  );
}
