import { join } from "node:path";
import {
  INVALID_SESSION_TOOL,
  isSessionTool,
  SESSION_TOOL_CHOICES,
  type SessionOrigin,
  type SessionTool,
  type SetSessionParentInput,
  type TokenTotals,
} from "@trace/core";
import { inferCliSessionIdentity } from "./identity.ts";
import { looksLikeFlag, type Env } from "./seam.ts";

export function taskCreateUsage(): string {
  return "Usage: eqnx task create <title> [--description <text>] [--project <slug|dir>]";
}

export function parseTaskCreateArgs(args: string[]): {
  title: string;
  description?: string;
  project?: string;
} {
  const titleWords: string[] = [];
  let description: string | undefined;
  let project: string | undefined;

  let index = 0;
  while (index < args.length && !looksLikeFlag(args[index])) {
    titleWords.push(args[index] as string);
    index += 1;
  }
  while (index < args.length) {
    const flag = args[index];
    if (flag === "--description") {
      const value = args[index + 1];
      if (!value) throw new Error(taskCreateUsage());
      description = value;
      index += 2;
    } else if (flag === "--project") {
      const value = args[index + 1];
      if (!value) throw new Error(taskCreateUsage());
      project = value;
      index += 2;
    } else {
      throw new Error(`Unknown option: ${flag}`);
    }
  }

  const title = titleWords.join(" ");
  if (title.length === 0) throw new Error(taskCreateUsage());
  return { title, description, project };
}

export function taskListUsage(): string {
  return "Usage: eqnx task list [--project <slug|dir> | --all-projects] [--archived] [--json]";
}

export function parseTaskListArgs(args: string[]): {
  project?: string;
  allProjects: boolean;
  archived: boolean;
  json: boolean;
} {
  let project: string | undefined;
  let allProjects = false;
  let archived = false;
  let json = false;

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--project") {
      const value = args[index + 1];
      if (!value || looksLikeFlag(value)) throw new Error(taskListUsage());
      project = value;
      index += 1;
    } else if (arg === "--all-projects") allProjects = true;
    else if (arg === "--archived") archived = true;
    else if (arg === "--json") json = true;
    else if (looksLikeFlag(arg)) {
      throw new Error(`Unknown option: ${arg}\n${taskListUsage()}`);
    } else throw new Error(taskListUsage());
  }

  if (project !== undefined && allProjects) throw new Error(taskListUsage());
  return { project, allProjects, archived, json };
}

export function taskArchiveUsage(verb: "archive" | "unarchive"): string {
  return `Usage: eqnx task ${verb} <ref>`;
}

export function taskUpdateUsage(): string {
  return "Usage: eqnx task update <ref> [--title <text>] [--description <text>]";
}

export function parseTaskUpdateArgs(args: string[]): {
  ref: string;
  title?: string;
  description?: string;
} {
  const refWords: string[] = [];
  let title: string | undefined;
  let description: string | undefined;

  let index = 0;
  while (index < args.length && !looksLikeFlag(args[index])) {
    refWords.push(args[index] as string);
    index += 1;
  }
  while (index < args.length) {
    const flag = args[index];
    if (flag === "--title") {
      const value = args[index + 1];
      if (value === undefined) throw new Error(taskUpdateUsage());
      title = value;
      index += 2;
    } else if (flag === "--description") {
      const value = args[index + 1];
      if (value === undefined) throw new Error(taskUpdateUsage());
      description = value;
      index += 2;
    } else {
      throw new Error(`Unknown option: ${flag}`);
    }
  }

  const ref = refWords.join(" ");
  // Nothing to change is a usage error, not a silent no-op.
  if (ref.length === 0 || (title === undefined && description === undefined)) {
    throw new Error(taskUpdateUsage());
  }
  return { ref, title, description };
}

export function taskCaptureUsage(): string {
  return "Usage: eqnx task capture <title> [--doc <path>] [--title <doc-title>] [--description <text>] [--doc-description <text>] [--link] [--project <slug|dir>]";
}

export function parseTaskCaptureArgs(args: string[]): {
  title: string;
  docPath?: string;
  docTitle?: string;
  description?: string;
  docDescription?: string;
  link: boolean;
  project?: string;
} {
  const titleWords: string[] = [];
  let docPath: string | undefined;
  let docTitle: string | undefined;
  let description: string | undefined;
  let docDescription: string | undefined;
  let link = false;
  let project: string | undefined;

  let index = 0;
  while (index < args.length && !looksLikeFlag(args[index])) {
    titleWords.push(args[index] as string);
    index += 1;
  }
  while (index < args.length) {
    const flag = args[index];
    if (flag === "--doc") {
      const value = args[index + 1];
      if (!value) throw new Error(taskCaptureUsage());
      docPath = value;
      index += 2;
    } else if (flag === "--title") {
      const value = args[index + 1];
      if (!value) throw new Error(taskCaptureUsage());
      docTitle = value;
      index += 2;
    } else if (flag === "--description") {
      const value = args[index + 1];
      if (!value) throw new Error(taskCaptureUsage());
      description = value;
      index += 2;
    } else if (flag === "--doc-description") {
      const value = args[index + 1];
      if (!value) throw new Error(taskCaptureUsage());
      docDescription = value;
      index += 2;
    } else if (flag === "--link") {
      link = true;
      index += 1;
    } else if (flag === "--project") {
      const value = args[index + 1];
      if (!value) throw new Error(taskCaptureUsage());
      project = value;
      index += 2;
    } else {
      throw new Error(`Unknown option: ${flag}`);
    }
  }

  const title = titleWords.join(" ");
  if (title.length === 0) throw new Error(taskCaptureUsage());
  return {
    title,
    docPath,
    docTitle,
    description,
    docDescription,
    link,
    project,
  };
}

export function addDocUsage(): string {
  return "Usage: eqnx task add-doc <ref> <path> [--title <text>] [--description <text>]";
}

export function parseAddDocOptions(flags: string[]): {
  title?: string;
  description?: string;
} {
  let title: string | undefined;
  let description: string | undefined;
  let index = 0;
  while (index < flags.length) {
    const flag = flags[index];
    if (flag === "--title") {
      const value = flags[index + 1];
      if (!value) throw new Error(addDocUsage());
      title = value;
      index += 2;
    } else if (flag === "--description") {
      const value = flags[index + 1];
      if (!value) throw new Error(addDocUsage());
      description = value;
      index += 2;
    } else {
      throw new Error(`Unknown option: ${flag}`);
    }
  }
  return { title, description };
}

export function moveDocUsage(): string {
  return "Usage: eqnx task move-doc <ref> <path> --to <repo|task> [--path <repo-path>]\n\nMoves a document between task storage and the project repository, keeping its task association. --to repo defaults to <repo>/docs/<name>; --path selects a repository file or directory (end with /). --to task restores the original task filename using the current repository contents and removes the repository file. Existing files are never overwritten.";
}

export function parseMoveDocOptions(flags: string[]): {
  to: "repo" | "task";
  repoPath?: string;
} {
  let to: "repo" | "task" | undefined;
  let repoPath: string | undefined;
  for (let index = 0; index < flags.length; index += 2) {
    const flag = flags[index];
    if (flag !== "--to" && flag !== "--path")
      throw new Error(`Unknown option: ${flag}`);
    const value = flags[index + 1];
    if (!value || value.startsWith("--")) throw new Error(moveDocUsage());
    if (flag === "--to") {
      if (value !== "repo" && value !== "task")
        throw new Error("--to must be repo or task");
      if (to !== undefined) throw new Error("--to can only be specified once");
      to = value;
    } else {
      if (repoPath !== undefined)
        throw new Error("--path can only be specified once");
      repoPath = value;
    }
  }
  if (!to) throw new Error(moveDocUsage());
  if (to === "task" && repoPath !== undefined)
    throw new Error("--path is only supported with --to repo");
  return { to, ...(repoPath === undefined ? {} : { repoPath }) };
}

export function updateDocUsage(): string {
  return "Usage: eqnx task update-doc <ref> <path> [--title <text>] [--description <text>]\n\nThe file must exist. A relative path is read from the current folder, then from the task's docs folder.";
}

export function removeDocUsage(): string {
  return "Usage: eqnx task remove-doc <ref> <path> [--delete-file]\n\nTakes a document off a task. A file outside the task's docs folder is left where it is. Every file in the docs folder is listed, so removing one needs --delete-file, which moves it to the trash folder in the EQNX home. If the task is synced, it is removed from your other machines too. The task's state.md cannot be removed.";
}

export function parseRemoveDocArgs(args: string[]): {
  ref: string;
  path: string;
  deleteFile: boolean;
} {
  const unknown = args.find(
    (arg) => arg.startsWith("-") && arg !== "--delete-file",
  );
  if (unknown) throw new Error(`Unknown option: ${unknown}`);
  const [ref, path, ...rest] = args.filter((arg) => arg !== "--delete-file");
  if (!ref || !path || rest.length > 0) throw new Error(removeDocUsage());
  return { ref, path, deleteFile: args.includes("--delete-file") };
}

export function parseUpdateDocOptions(flags: string[]): {
  title?: string | null;
  description?: string | null;
} {
  const result: { title?: string | null; description?: string | null } = {};
  let index = 0;
  while (index < flags.length) {
    const flag = flags[index];
    if (flag === "--title" || flag === "--description") {
      const value = flags[index + 1];
      if (value === undefined) throw new Error(updateDocUsage());
      // A present-but-empty (or whitespace) value clears the field; a non-empty
      // value sets the trimmed text. Absent flags never reach here, so they
      // stay omitted (untouched).
      const trimmed = value.trim();
      const normalized = trimmed.length === 0 ? null : trimmed;
      if (flag === "--title") result.title = normalized;
      else result.description = normalized;
      index += 2;
    } else {
      throw new Error(`Unknown option: ${flag}`);
    }
  }
  // Nothing to change is a usage error, not a silent no-op.
  if (result.title === undefined && result.description === undefined) {
    throw new Error(updateDocUsage());
  }
  return result;
}

export function parseNonNegativeInteger(value: string, flag: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`${flag} must be a non-negative integer`);
  }
  return parsed;
}

export function sessionRegisterUsage(): string {
  return "Session register requires --id, --transcript, and --tool";
}

export function parseSessionRegisterArgs(args: string[]): {
  id: string;
  transcriptPath: string;
  tool: SessionTool;
  tokenTotals: Partial<TokenTotals>;
  model?: string | null;
  parentSessionId?: string | null;
  origin?: SessionOrigin;
} {
  let id: string | undefined;
  let transcriptPath: string | undefined;
  let tool: string | undefined;
  let model: string | null | undefined;
  let parentSessionId: string | null | undefined;
  let origin: string | undefined;
  const tokenTotals: Partial<TokenTotals> = {};

  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index];
    const value = args[index + 1];

    if (!flag || !value) throw new Error(sessionRegisterUsage());

    if (flag === "--id") id = value;
    else if (flag === "--transcript") transcriptPath = value;
    else if (flag === "--tool") tool = value;
    else if (flag === "--model") model = value;
    else if (flag === "--parent-session") parentSessionId = value;
    else if (flag === "--origin") origin = value;
    else if (flag === "--input-tokens") tokenTotals.inputTokens = parseNonNegativeInteger(value, flag);
    else if (flag === "--output-tokens") tokenTotals.outputTokens = parseNonNegativeInteger(value, flag);
    else if (flag === "--cache-creation-input-tokens") tokenTotals.cacheCreationInputTokens = parseNonNegativeInteger(value, flag);
    else if (flag === "--cache-read-input-tokens") tokenTotals.cacheReadInputTokens = parseNonNegativeInteger(value, flag);
    else if (flag === "--total-tokens") tokenTotals.totalTokens = parseNonNegativeInteger(value, flag);
    else throw new Error(`Unknown option: ${flag}`);
  }

  if (!id || !transcriptPath || !tool) throw new Error(sessionRegisterUsage());
  if (!isSessionTool(tool)) {
    throw new Error(INVALID_SESSION_TOOL);
  }
  if (origin !== undefined && !isSessionOrigin(origin)) {
    throw new Error("Session origin must be root, subagent, or spawned");
  }

  return { id, transcriptPath, tool, model, parentSessionId, origin, tokenTotals };
}

export function sessionSetParentUsage(): string {
  return "Usage: eqnx session set-parent <child-session-id> --parent <parent-session-id> [--origin <origin>] [--tool <tool>] [--transcript <path>]";
}

export function parseSessionSetParentArgs(args: string[]): SetSessionParentInput {
  const id = args[0];
  if (!id || looksLikeFlag(id)) throw new Error(sessionSetParentUsage());

  let parentSessionId: string | undefined;
  let origin: string = "spawned";
  let tool: string | undefined;
  let transcriptPath: string | undefined;

  let index = 1;
  while (index < args.length) {
    const flag = args[index];
    const value = args[index + 1];
    if (!flag || !value) throw new Error(sessionSetParentUsage());

    if (flag === "--parent") {
      parentSessionId = value;
      index += 2;
    } else if (flag === "--origin") {
      origin = value;
      index += 2;
    } else if (flag === "--tool") {
      tool = value;
      index += 2;
    } else if (flag === "--transcript") {
      transcriptPath = value;
      index += 2;
    } else {
      throw new Error(`Unknown option: ${flag}`);
    }
  }

  if (!parentSessionId) throw new Error(sessionSetParentUsage());
  if (!isSessionOrigin(origin)) {
    throw new Error("Session origin must be root, subagent, or spawned");
  }
  if (tool !== undefined && !isSessionTool(tool)) {
    throw new Error(INVALID_SESSION_TOOL);
  }

  return {
    id,
    parentSessionId,
    origin,
    ...(tool !== undefined ? { tool } : {}),
    ...(transcriptPath !== undefined ? { transcriptPath } : {}),
  };
}

export function isSessionOrigin(value: string): value is SessionOrigin {
  return value === "root" || value === "subagent" || value === "spawned";
}

export function sessionActiveTaskUsage(): string {
  return "Usage: eqnx session active-task --id <session-id> [--project <slug|dir>]";
}

export function parseSessionActiveTaskArgs(args: string[]): {
  id: string;
  project?: string;
} {
  let id: string | undefined;
  let project: string | undefined;

  let index = 0;
  while (index < args.length) {
    const flag = args[index];
    if (flag === "--id") {
      const value = args[index + 1];
      if (!value) throw new Error(sessionActiveTaskUsage());
      id = value;
      index += 2;
    } else if (flag === "--project") {
      const value = args[index + 1];
      if (!value) throw new Error(sessionActiveTaskUsage());
      project = value;
      index += 2;
    } else {
      throw new Error(`Unknown option: ${flag}`);
    }
  }

  if (!id) throw new Error(sessionActiveTaskUsage());
  return { id, project };
}

export function parseSessionTailLimit(args: string[]): number | undefined {
  if (args.length === 0) return undefined;
  if (args.length !== 2 || args[0] !== "--limit") throw new Error("Session tail accepts --limit <count>");
  return parseNonNegativeInteger(args[1] ?? "", "--limit");
}

export function sessionRefreshTokensUsage(): string {
  return `Usage: eqnx session refresh-tokens [--tool <${SESSION_TOOL_CHOICES}>] [--dry-run]`;
}

export function parseSessionRefreshTokensArgs(args: string[]): {
  tool?: SessionTool;
  dryRun?: boolean;
} {
  let tool: string | undefined;
  let dryRun = false;

  let index = 0;
  while (index < args.length) {
    const flag = args[index];
    if (flag === "--dry-run") {
      dryRun = true;
      index += 1;
      continue;
    }
    const value = args[index + 1];
    if (!flag || !value) throw new Error(sessionRefreshTokensUsage());
    if (flag === "--tool") tool = value;
    else throw new Error(`Unknown option: ${flag}`);
    index += 2;
  }

  if (tool === undefined) {
    return dryRun ? { dryRun: true } : {};
  }
  if (!isSessionTool(tool)) throw new Error(INVALID_SESSION_TOOL);
  return { tool, ...(dryRun ? { dryRun: true } : {}) };
}

export function codexScanUsage(): string {
  return "Codex scan accepts --codex-home <path>";
}

export function parseCodexScanArgs(args: string[], env: Env): string {
  let codexHome = env.CODEX_HOME;

  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index];
    const value = args[index + 1];
    if (!flag || !value) throw new Error(codexScanUsage());
    if (flag === "--codex-home") codexHome = value;
    else throw new Error(`Unknown option: ${flag}`);
  }

  if (codexHome) return codexHome;
  const home = env.HOME || env.USERPROFILE;
  if (!home)
    throw new Error(
      "Codex scan requires --codex-home when HOME/USERPROFILE is not set",
    );
  return join(home, ".codex");
}

export function claudeScanUsage(): string {
  return "Claude scan accepts --projects-root <path>";
}

export function parseClaudeScanArgs(args: string[], env: Env): string {
  let projectsRoot: string | undefined;

  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index];
    const value = args[index + 1];
    if (!flag || !value) throw new Error(claudeScanUsage());
    if (flag === "--projects-root") projectsRoot = value;
    else throw new Error(`Unknown option: ${flag}`);
  }

  if (projectsRoot) return projectsRoot;
  if (env.CLAUDE_CONFIG_DIR) return join(env.CLAUDE_CONFIG_DIR, "projects");
  const home = env.HOME || env.USERPROFILE;
  if (!home)
    throw new Error(
      "Claude scan requires --projects-root when HOME/USERPROFILE is not set",
    );
  return join(home, ".claude", "projects");
}

export function skillWorkOnTaskUsage(): string {
  return `Usage: eqnx skill work-on-task <title> [--id <id>] [--transcript <path>] [--tool <${SESSION_TOOL_CHOICES}>] [--model <name>] [--description <text>] [--project <slug|dir>]`;
}

export function skillReEnterUsage(): string {
  return "Usage: eqnx skill re-enter <ref>";
}

export function skillDocsDirUsage(): string {
  return "Usage: eqnx skill docs-dir [--id <session>] [--project <slug|dir>]";
}

export function exportUsage(): string {
  return "Usage: eqnx export [task] [--include-transcripts] [--out <path>]";
}

export function parseExportArgs(args: string[]): {
  ref?: string;
  out?: string;
  includeTranscripts: boolean;
} {
  const refWords: string[] = [];
  let out: string | undefined;
  let includeTranscripts = false;

  let index = 0;
  while (index < args.length && !looksLikeFlag(args[index])) {
    refWords.push(args[index] as string);
    index += 1;
  }
  while (index < args.length) {
    const flag = args[index];
    if (flag === "--out") {
      const value = args[index + 1];
      if (!value) throw new Error(exportUsage());
      out = value;
      index += 2;
    } else if (flag === "--include-transcripts") {
      includeTranscripts = true;
      index += 1;
    } else {
      throw new Error(`Unknown option: ${flag}`);
    }
  }

  const ref = refWords.join(" ").trim();
  return { ...(ref.length > 0 ? { ref } : {}), out, includeTranscripts };
}

export function parseSkillWorkOnTaskArgs(
  args: string[],
  env: Env,
  cwd: string,
): {
  id: string;
  transcriptPath: string;
  tool: SessionTool;
  model?: string;
  tokenTotals: Partial<TokenTotals>;
  description?: string;
  project?: string;
} {
  let id: string | undefined;
  let transcriptPath: string | undefined;
  let tool: string | undefined;
  let model: string | undefined;
  let description: string | undefined;
  let project: string | undefined;

  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index];
    const value = args[index + 1];

    if (!flag || !value) {
      throw new Error(
        "Skill work-on-task accepts --id, --transcript, --tool, --model, --description, and --project",
      );
    }

    if (flag === "--id") id = value;
    else if (flag === "--transcript") transcriptPath = value;
    else if (flag === "--tool") tool = value;
    else if (flag === "--model") model = value;
    else if (flag === "--description") description = value;
    else if (flag === "--project") project = value;
    else throw new Error(`Unknown option: ${flag}`);
  }

  let toolOverride: SessionTool | undefined;
  if (tool === undefined) {
    toolOverride = undefined;
  } else if (isSessionTool(tool)) {
    toolOverride = tool;
  } else {
    throw new Error(INVALID_SESSION_TOOL);
  }

  const identity = inferCliSessionIdentity(env, cwd, {
    tool: toolOverride,
    id,
    transcriptPath,
  });

  if (identity.id === undefined || identity.transcriptPath === undefined) {
    throw new Error(
      "Skill work-on-task requires --id or a current session env var",
    );
  }

  return {
    id: identity.id,
    transcriptPath: identity.transcriptPath,
    tool: identity.tool,
    model,
    tokenTotals: {},
    description,
    project,
  };
}

export function parseSkillDocsDirArgs(args: string[]): {
  id?: string;
  project?: string;
} {
  let id: string | undefined;
  let project: string | undefined;

  let index = 0;
  while (index < args.length) {
    const flag = args[index];
    if (flag === "--id") {
      const value = args[index + 1];
      if (!value) throw new Error(skillDocsDirUsage());
      id = value;
      index += 2;
    } else if (flag === "--project") {
      const value = args[index + 1];
      if (!value) throw new Error(skillDocsDirUsage());
      project = value;
      index += 2;
    } else {
      throw new Error(`Unknown option: ${flag}`);
    }
  }

  return { id, project };
}
