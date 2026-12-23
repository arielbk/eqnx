import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { parseClaudeCodeTranscriptFile } from "./claude-code-adapter.ts";
import { readGitWorkContext } from "./git-context.ts";
import { bindSubagentToTask } from "./subagent-task.ts";
import type { Session, TaskStore } from "./types.ts";

export type DiscoverClaudeCodeSubagentSessionsInput = {
  store: TaskStore;
  parentSessionId: string;
  subagentsDir?: string;
  // The subagent that just finished: its branch is re-read even when one is
  // already recorded, since it may have been sampled before the work moved.
  finishedAgentId?: string;
};

export function discoverClaudeCodeSubagentSessions(
  input: DiscoverClaudeCodeSubagentSessionsInput,
): Session[] {
  const parent = input.store.getSession(input.parentSessionId);
  if (!parent) {
    throw new Error(`Parent session not found: ${input.parentSessionId}`);
  }

  const subagentsDir = input.subagentsDir ?? defaultSubagentsDir(parent);
  if (!existsSync(subagentsDir)) {
    return [];
  }

  const spawns = readSubagentSpawns(parent.transcriptPath);

  return readdirSync(subagentsDir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        entry.name.startsWith("agent-") &&
        entry.name.endsWith(".jsonl"),
    )
    .sort((left, right) => left.name.localeCompare(right.name))
    .map((entry) => {
      const transcriptPath = join(subagentsDir, entry.name);
      const agentId = agentIdFromFilename(entry.name);
      const parsed = parseClaudeCodeTranscriptFile(transcriptPath);
      const meta = readSubagentMeta(transcriptPath);
      const spawn =
        spawns.byAgentId.get(agentId) ??
        (meta.toolUseId ? spawns.byToolUseId.get(meta.toolUseId) : undefined);
      const subagentType = spawn?.subagentType ?? meta.agentType;
      const registered = input.store.registerSession({
        id: `${parent.id}:subagent:${agentId}`,
        transcriptPath,
        tool: "claude",
        model: parsed.model,
        parentSessionId: parent.id,
        origin: "subagent",
        subagentType,
        agentId,
        tokenTotals: parsed.tokenTotals,
      });

      // A nested subagent's spawn is not in this parent's transcript, so its
      // own opening message stands in. Not for a fork: that opens with the
      // parent's conversation rather than with what the fork was asked to do.
      const prompt =
        spawn?.prompt ??
        (subagentType === "fork" ? null : firstUserText(transcriptPath));
      const bound = bindSubagentToTask(input.store, registered, parent, prompt);

      return recordWorktree(
        input.store,
        bound,
        parent,
        meta.worktreePath,
        agentId === input.finishedAgentId,
      );
    });
}

// A subagent on its own task is where that task's work landed, so record its
// worktree for re-entry. One sharing the parent's task records nothing: its
// throwaway worktree must not displace the branch the parent is working on.
function recordWorktree(
  store: TaskStore,
  session: Session,
  parent: Session,
  worktreePath: string | null,
  finished: boolean,
): Session {
  if (!session.taskId || session.taskId === parent.taskId) return session;
  if (!worktreePath || !existsSync(worktreePath)) return session;
  if (session.gitBranch && !finished) return session;

  return (
    store.recordSessionWorkContext(
      session.id,
      readGitWorkContext(worktreePath),
    ) ?? session
  );
}

function defaultSubagentsDir(parent: Session): string {
  const transcriptDir = dirname(parent.transcriptPath);
  if (basename(transcriptDir) === parent.id) {
    return join(transcriptDir, "subagents");
  }

  return join(transcriptDir, parent.id, "subagents");
}

function agentIdFromFilename(filename: string): string {
  return basename(filename, ".jsonl").replace(/^agent-/, "");
}

type SubagentSpawn = { subagentType: string | null; prompt: string | null };

type SubagentSpawns = {
  byToolUseId: Map<string, SubagentSpawn>;
  byAgentId: Map<string, SubagentSpawn>;
};

function readSubagentSpawns(transcriptPath: string): SubagentSpawns {
  const byToolUseId = new Map<string, SubagentSpawn>();
  const byAgentId = new Map<string, SubagentSpawn>();

  if (!existsSync(transcriptPath)) {
    return { byToolUseId, byAgentId };
  }

  for (const line of readFileSync(transcriptPath, "utf8").split(/\r?\n/)) {
    const event = parseJsonObject(line);
    if (!event) continue;

    for (const toolUse of toolUseEvents(event)) {
      byToolUseId.set(toolUse.id, {
        subagentType: stringValue(toolUse.input, [
          "subagent_type",
          "subagentType",
          "agent_type",
          "agentType",
        ]),
        prompt: stringValue(toolUse.input, ["prompt"]),
      });
    }

    for (const toolResult of toolResultEvents(event)) {
      const spawn = byToolUseId.get(toolResult.toolUseId);
      const agentId = toolResultAgentId(event, toolResult);
      if (spawn && agentId) {
        byAgentId.set(agentId, spawn);
      }
    }
  }

  return { byToolUseId, byAgentId };
}

type SubagentMeta = {
  agentType: string | null;
  toolUseId: string | null;
  worktreePath: string | null;
};

function readSubagentMeta(transcriptPath: string): SubagentMeta {
  const metaPath = transcriptPath.replace(/\.jsonl$/, ".meta.json");
  const meta = existsSync(metaPath)
    ? parseJsonObject(readFileSync(metaPath, "utf8"))
    : null;

  return {
    agentType: meta ? stringValue(meta, ["agentType", "subagent_type"]) : null,
    toolUseId: meta ? stringValue(meta, ["toolUseId"]) : null,
    worktreePath: meta ? stringValue(meta, ["worktreePath"]) : null,
  };
}

function firstUserText(transcriptPath: string): string | null {
  for (const line of readFileSync(transcriptPath, "utf8").split(/\r?\n/)) {
    const event = parseJsonObject(line);
    if (!event || !isObject(event.message)) continue;
    if (event.message.role !== "user") continue;

    const { content } = event.message;
    if (typeof content === "string") return content;
    return messageContent(event)
      .flatMap((block) =>
        isObject(block) && typeof block.text === "string" ? [block.text] : [],
      )
      .join("\n");
  }

  return null;
}

type JsonObject = Record<string, unknown>;

type ToolUseEvent = {
  id: string;
  input: JsonObject;
};

type ToolResultEvent = {
  toolUseId: string;
  content: unknown;
};

function parseJsonObject(value: string): JsonObject | null {
  try {
    const parsed = JSON.parse(value) as unknown;
    return isObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function toolUseEvents(event: JsonObject): ToolUseEvent[] {
  return messageContent(event)
    .filter(
      (content): content is JsonObject =>
        isObject(content) &&
        content.type === "tool_use" &&
        (content.name === "Task" || content.name === "Agent") &&
        typeof content.id === "string" &&
        isObject(content.input),
    )
    .map((content) => ({
      id: content.id as string,
      input: content.input as JsonObject,
    }));
}

function toolResultEvents(event: JsonObject): ToolResultEvent[] {
  return messageContent(event)
    .filter(
      (content): content is JsonObject =>
        isObject(content) &&
        content.type === "tool_result" &&
        typeof content.tool_use_id === "string",
    )
    .map((content) => ({
      toolUseId: content.tool_use_id as string,
      content: content.content,
    }));
}

function toolResultAgentId(
  event: JsonObject,
  toolResult: ToolResultEvent,
): string | null {
  const direct = isObject(event.toolUseResult)
    ? stringValue(event.toolUseResult, ["agentId", "agent_id"])
    : null;
  if (direct) {
    return direct;
  }

  return agentIdFromText(toolResult.content);
}

function agentIdFromText(content: unknown): string | null {
  const texts = Array.isArray(content)
    ? content.flatMap((item) =>
        isObject(item) && typeof item.text === "string" ? [item.text] : [],
      )
    : typeof content === "string"
      ? [content]
      : [];

  for (const text of texts) {
    const match = /agentId:\s*([A-Za-z0-9_-]+)/.exec(text);
    if (match?.[1]) {
      return match[1];
    }
  }

  return null;
}

function messageContent(event: JsonObject): unknown[] {
  const message = isObject(event.message) ? event.message : event;
  return Array.isArray(message.content) ? message.content : [];
}

function stringValue(object: JsonObject, keys: string[]): string | null {
  for (const key of keys) {
    const value = object[key];
    if (typeof value === "string" && value.trim().length > 0) {
      return value.trim();
    }
  }

  return null;
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
