import { atom, read, update } from "claude-code";
import type { EngineInterface, Register } from "claude-code";

import type { Label } from "../types";
import { CLI } from "./cli.ts";

const label = atom({ plugin: "eqnx-label", key: "label" } as const, null);

const MAX_TITLE = 40;

function shorten(title: string): string {
  const characters = [...title];
  return characters.length <= MAX_TITLE
    ? title
    : `${characters.slice(0, MAX_TITLE - 1).join("").trimEnd()}…`;
}

/** Asks EQNX about the session. Null on any failure, which draws nothing. */
async function lookUp(
  $: EngineInterface,
  sessionId: string,
): Promise<Label | null> {
  try {
    const { exitCode, stdout } = await $.process.run(
      [
        ...CLI,
        "session",
        "active-task",
        "--id",
        sessionId,
        "--project",
        await $.session.cwd(),
      ],
      { timeoutMs: 5000 },
    );
    if (exitCode !== 0) return null;
    const answer = JSON.parse(stdout) as {
      kind: string;
      task?: { title: string; url?: string };
    };
    if (answer.kind !== "bound" || !answer.task) {
      return { sessionId, task: null };
    }
    const { title, url } = answer.task;
    return { sessionId, task: url ? { title, url } : { title } };
  } catch {
    return null;
  }
}

async function refresh($: EngineInterface): Promise<void> {
  const sessionId = await $.session.id();
  const found = await lookUp($, sessionId);
  // A /clear may have started another session while EQNX was answering.
  if ((await $.session.id()) !== sessionId) return;
  await update($, label, () => found);
}

/** Waits for the session that replaces `ended`, then looks that one up. */
async function refreshAfter($: EngineInterface, ended: string): Promise<void> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await $.clock.sleep(250);
    if ((await $.session.id()) !== ended) return refresh($);
  }
}

export const register: Register = (on) => {
  on("session.start", ($, e, next) => {
    void refresh($);
    return next(e);
  });

  // /clear and /resume swap the session under a running process, and raise no
  // `session.start`. (`classic.SessionStart` would say so, but Claude Code
  // passes it over for mods a person installed.)
  on("session.end", ($, e, next) => {
    if (e.reason === "clear" || e.reason === "resume") {
      void refreshAfter($, e.sessionId);
    }
    return next(e);
  });

  // Binding usually happens mid-session, when the agent runs an EQNX skill.
  on("turn.complete", ($, e, next) => {
    if (e.agentId === undefined) void refresh($);
    return next(e);
  });

  on("ui.render", { component: "SessionMode" }, async ($, e, next) => {
    const current = await read($, label);
    if (current === null) return next(e);

    const { Box, Link, Text } = $.ui.resolve(e);
    const { task } = current;
    const title = task ? shorten(task.title) : "unbound";

    return (
      <Box gap={1}>
        {await next(e)}
        <Text>
          {task ? <Text color="success">EQNX</Text> : <Text dimColor>EQNX</Text>}
          <Text dimColor>
            {" · "}
            {task?.url ? <Link href={task.url}>{title}</Link> : title}
          </Text>
        </Text>
      </Box>
    );
  });
};
