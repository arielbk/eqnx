import type { Session, TaskStore } from "./types.ts";

// The line a coordinating agent writes in a subagent's prompt to say which
// task it was handed. It must stand alone, so prose that merely mentions the
// convention (or shows it with a `<slug>` placeholder) names nothing.
const TASK_LINE = /^[\s>*-]*EQNX task:[\s*`]*([a-z0-9][a-z0-9-]*)[\s*`.]*$/im;

/** The task slug (or id) a subagent's prompt names, if any. */
export function taskRefFromPrompt(
  prompt: string | null | undefined,
): string | null {
  return prompt ? (TASK_LINE.exec(prompt)?.[1] ?? null) : null;
}

/**
 * Bind a discovered subagent: to the task its prompt names, otherwise to its
 * parent's. One session can hand several tasks to several subagents, so the
 * parent's binding (or lack of one) is only the default.
 *
 * Discovery re-runs over the same children, so a child already on some other
 * task stays there: that binding was named or assigned by hand. A child on the
 * parent's task may only have inherited it, so its prompt is still consulted.
 * A name that matches no task falls back to the parent's.
 */
export function bindSubagentToTask(
  store: TaskStore,
  child: Session,
  parent: Session,
  prompt: string | null | undefined,
): Session {
  if (child.taskId && child.taskId !== parent.taskId) return child;

  const ref = taskRefFromPrompt(prompt);
  const taskId = (ref && store.getTaskByRef(ref)?.id) || parent.taskId;
  return taskId && taskId !== child.taskId
    ? store.assignSession(child.id, taskId)
    : child;
}
