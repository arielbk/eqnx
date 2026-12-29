import {
  DOC_POINTER_SUFFIX,
  resolveTaskDocsDir,
  type Task,
  type TaskDoc,
} from "@trace/core";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, isAbsolute, join, resolve, sep } from "node:path";
import {
  parseAddDocOptions,
  parseMoveDocOptions,
  moveDocUsage,
  parseTaskCaptureArgs,
  parseTaskCreateArgs,
  parseTaskListArgs,
  parseTaskUpdateArgs,
  parseUpdateDocOptions,
  taskArchiveUsage,
  taskCaptureUsage,
  taskCreateUsage,
  taskUpdateUsage,
} from "./parsers.ts";
import {
  formatProjectResolution,
  formatTask,
  formatTaskDocSummary,
  formatTaskSummary,
} from "./formatters.ts";
import { renderTaskDocManifest } from "./state-footer.ts";
import { requestAutomaticSync } from "./sync.ts";
import {
  attempt,
  failure,
  findProject,
  isHelpFlag,
  rejectFlagTitle,
  resolveProjectRoot,
  success,
  withStore,
  type CommandResult,
  type Env,
} from "./seam.ts";

export type CommandContext = {
  env: Env;
  cwd: string;
  stdin: string;
  triggerSync?: (env: Env) => void;
};

export function slugify(title: string): string {
  return (
    title
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "task"
  );
}

export function linkRepoDocs(projectRoot: string, title: string, docsDir: string): void {
  const linkPath = join(projectRoot, "docs", slugify(title));
  mkdirSync(join(projectRoot, "docs"), { recursive: true });

  let existing: ReturnType<typeof lstatSync> | null = null;
  try {
    existing = lstatSync(linkPath);
  } catch {
    existing = null;
  }

  if (existing?.isSymbolicLink()) {
    if (realpathSync(linkPath) === realpathSync(docsDir)) return;
    rmSync(linkPath);
  } else if (existing) {
    throw new Error(`docs path already exists and is not a symlink: ${linkPath}`);
  }

  symlinkSync(docsDir, linkPath);
}

export function taskCreateOperation(
  rawArgs: string[],
  ctx: CommandContext,
): CommandResult {
  if (isHelpFlag(rawArgs[0])) return success(`${taskCreateUsage()}\n`);
  const titleError = rejectFlagTitle(rawArgs[0], "task create");
  if (titleError) return titleError;

  const parsedAttempt = attempt(() => parseTaskCreateArgs(rawArgs));
  if (!parsedAttempt.ok) return parsedAttempt.result;
  const parsed = parsedAttempt.value;

  const result = withStore(ctx.env, (store) => {
    const projectRootAttempt = resolveProjectRoot(parsed.project, ctx.cwd, store);
    if (!projectRootAttempt.ok) return projectRootAttempt.result;
    const projectRoot = projectRootAttempt.value;
    const resolution = store.resolveProject(projectRoot);
    const task = store.createTask(parsed.title, projectRoot, parsed.description);
    return {
      exitCode: 0,
      stdout: `${task.slug}\n`,
      stderr: formatProjectResolution(resolution),
    };
  });
  if (result.exitCode === 0) (ctx.triggerSync ?? requestAutomaticSync)(ctx.env);
  return result;
}

export function taskUpdateOperation(
  rawArgs: string[],
  ctx: CommandContext,
): CommandResult {
  if (isHelpFlag(rawArgs[0])) return success(`${taskUpdateUsage()}\n`);

  const parsedAttempt = attempt(() => parseTaskUpdateArgs(rawArgs));
  if (!parsedAttempt.ok) return parsedAttempt.result;
  const parsed = parsedAttempt.value;

  const result = withStore(ctx.env, (store) => {
    const taskAttempt = attempt(() => {
      // The parser guarantees at least one flag. Title first, so a combined
      // call returns the retitled task from the description update's fresh
      // read.
      let task: Task | null =
        parsed.title !== undefined
          ? store.updateTaskTitle(parsed.ref, parsed.title)
          : null;
      if (parsed.description !== undefined) {
        task = store.updateTaskDescription(parsed.ref, parsed.description);
      }
      if (!task) throw new Error(taskUpdateUsage());
      return task;
    }, 1);
    if (!taskAttempt.ok) return taskAttempt.result;
    const task = taskAttempt.value;
    return success(
      formatTask(task, store.listSessionsForTask(task.id), store.listDocsForTask(task.id)),
    );
  });
  if (result.exitCode === 0) (ctx.triggerSync ?? requestAutomaticSync)(ctx.env);
  return result;
}

export function taskArchiveOperation(
  rawArgs: string[],
  ctx: CommandContext,
): CommandResult {
  return setTaskArchived("archive", rawArgs, ctx);
}

export function taskUnarchiveOperation(
  rawArgs: string[],
  ctx: CommandContext,
): CommandResult {
  return setTaskArchived("unarchive", rawArgs, ctx);
}

function setTaskArchived(
  verb: "archive" | "unarchive",
  rawArgs: string[],
  ctx: CommandContext,
): CommandResult {
  const usage = taskArchiveUsage(verb);
  if (rawArgs.some(isHelpFlag)) return success(`${usage}\n`);
  const [ref] = rawArgs;
  if (!ref || ref.startsWith("-") || rawArgs.length > 1) return failure(usage);

  let changed = false;
  const result = withStore(ctx.env, (store) => {
    const task = store.getTaskByRef(ref);
    if (!task) return failure(`Task not found: ${ref}`, 1);
    // Repeating the command is harmless: it keeps the original archive date.
    if ((task.archivedAt !== null) === (verb === "archive")) {
      return success(
        verb === "archive"
          ? `${task.slug} is already archived.\n`
          : `${task.slug} is not archived.\n`,
      );
    }
    if (verb === "archive") store.archiveTask(task.id);
    else store.unarchiveTask(task.id);
    changed = true;
    return success(
      verb === "archive"
        ? `Archived ${task.slug}. Undo with \`eqnx task unarchive ${task.slug}\`.\n`
        : `Unarchived ${task.slug}.\n`,
    );
  });
  if (changed) (ctx.triggerSync ?? requestAutomaticSync)(ctx.env);
  return result;
}

export function taskCaptureOperation(
  rawArgs: string[],
  ctx: CommandContext,
): CommandResult {
  if (isHelpFlag(rawArgs[0])) return success(`${taskCaptureUsage()}\n`);
  const titleError = rejectFlagTitle(rawArgs[0], "task capture");
  if (titleError) return titleError;

  const parsedAttempt = attempt(() => parseTaskCaptureArgs(rawArgs));
  if (!parsedAttempt.ok) return parsedAttempt.result;
  const parsed = parsedAttempt.value;

  const result = withStore(ctx.env, (store, databasePath) => {
    const projectRootAttempt = resolveProjectRoot(parsed.project, ctx.cwd, store);
    if (!projectRootAttempt.ok) return projectRootAttempt.result;
    const projectRoot = projectRootAttempt.value;
    const resolution = store.resolveProject(projectRoot);
    const contents = parsed.docPath
      ? readFileSync(parsed.docPath, "utf8")
      : ctx.stdin || readFileSync(0, "utf8");
    const docFileName = parsed.docPath ? basename(parsed.docPath) : "capture.md";

    const task = store.createTask(
      parsed.title,
      projectRoot,
      parsed.description,
    );
    const docsDir = resolveTaskDocsDir(databasePath, task.slug);
    mkdirSync(docsDir, { recursive: true });
    const docPath = join(docsDir, docFileName);
    if (parsed.docPath) {
      copyFileSync(parsed.docPath, docPath);
    } else {
      writeFileSync(docPath, contents);
    }

    const docDescription = parsed.docDescription ?? parsed.description;
    store.addTaskDoc(task.id, docPath, {
      title: parsed.docTitle ?? parsed.title,
      description: docDescription,
    });

    if (parsed.link) {
      linkRepoDocs(projectRoot, parsed.title, docsDir);
    }

    if (parsed.description === undefined) {
      const docReminder =
        docDescription === undefined
          ? `, and its doc with \`eqnx task update-doc ${task.slug} "${docPath}" --description "<text>"\``
          : "";
      return {
        exitCode: 0,
        stdout: `${task.id}\n`,
        stderr: `${formatProjectResolution(resolution)}Reminder: no --description given; describe the task with \`eqnx task update ${task.slug} --description "<text>"\`${docReminder}.\n`,
      };
    }

    return {
      exitCode: 0,
      stdout: `${task.id}\n`,
      stderr: formatProjectResolution(resolution),
    };
  });
  if (result.exitCode === 0) (ctx.triggerSync ?? requestAutomaticSync)(ctx.env);
  return result;
}

export function taskShowOperation(
  rawArgs: string[],
  ctx: CommandContext,
): CommandResult {
  const id = rawArgs[0];
  if (!id) return failure("Task id is required");

  return withStore(ctx.env, (store) => {
    const task = store.getTaskByRef(id);
    if (!task) return failure(`Task not found: ${id}`, 1);
    return success(
      formatTask(task, store.listSessionsForTask(task.id), store.listDocsForTask(task.id)),
    );
  });
}

export function taskListOperation(
  rawArgs: string[],
  ctx: CommandContext,
): CommandResult {
  const parsedAttempt = attempt(() => parseTaskListArgs(rawArgs));
  if (!parsedAttempt.ok) return parsedAttempt.result;
  const { project, allProjects, archived, json } = parsedAttempt.value;

  return withStore(ctx.env, (store) => {
    let tasks = store.listTasks();
    let note = "";

    if (!allProjects) {
      const projectAttempt = findProject(project, ctx.cwd, store);
      if (!projectAttempt.ok) return projectAttempt.result;
      const found = projectAttempt.value;
      if (!found) {
        note = `No EQNX project found for ${project ?? ctx.cwd}. Use --project <slug|dir> or --all-projects.\n`;
      }
      // A task started away from any checkout belongs to no project yet, so no
      // project's list would show it. Every one does, until a session takes it.
      tasks = tasks.filter(
        (task) => !task.projectRoot || task.projectId === found?.id,
      );
    }
    if (!archived) tasks = tasks.filter((task) => !task.archivedAt);

    const projectSlugs = new Map<string, string | null>();
    const rows = tasks.map((task) => {
      if (!task.projectRoot) return { task, project: null };
      let slug = projectSlugs.get(task.projectId);
      if (slug === undefined) {
        slug = store.getProject(task.projectId)?.slug ?? null;
        projectSlugs.set(task.projectId, slug);
      }
      return { task, project: slug };
    });

    const stdout = json
      ? `${JSON.stringify(
          rows.map(({ task, project: projectSlug }) => ({
            slug: task.slug,
            title: task.title,
            description: task.description ?? null,
            project: projectSlug,
            archivedAt: task.archivedAt ?? null,
          })),
        )}\n`
      : rows
          .map(({ task, project: projectSlug }) =>
            formatTaskSummary(
              task,
              !task.projectRoot
                ? "no project"
                : allProjects
                  ? projectSlug
                  : undefined,
            ),
          )
          .join("");
    return { exitCode: 0, stdout, stderr: note };
  });
}

export function taskTimelineOperation(
  rawArgs: string[],
  ctx: CommandContext,
): CommandResult {
  const id = rawArgs[0];
  const format = rawArgs[1];

  if (!id) return failure("Task id is required");
  if (format !== "--json") return failure("Task timeline currently requires --json");

  return withStore(ctx.env, (store) => {
    const timeline = store.getTaskTimeline(id);
    if (!timeline) return failure(`Task not found: ${id}`, 1);
    return success(`${JSON.stringify(timeline)}\n`);
  });
}

export function taskAddDocOperation(
  rawArgs: string[],
  ctx: CommandContext,
): CommandResult {
  const taskId = rawArgs[0];
  const path = rawArgs[1];

  if (!taskId) return failure("Task id is required");
  if (!path) return failure("Task doc path is required");

  const optionsAttempt = attempt(() => parseAddDocOptions(rawArgs.slice(2)));
  if (!optionsAttempt.ok) return optionsAttempt.result;
  const options = optionsAttempt.value;

  const result = withStore(ctx.env, (store, databasePath) => {
    const task = store.getTaskByRef(taskId);
    if (!task) return failure(`Task not found: ${taskId}`, 1);
    // Canonicalize before storing: the filesystem scan reports absolute
    // paths, so a relative registration of the same file would list twice.
    const doc = store.addTaskDoc(task.id, resolve(ctx.cwd, path), options);
    renderTaskDocManifest(store, databasePath, task);
    return success(formatTaskDocSummary(task.slug, doc));
  });
  if (result.exitCode === 0) (ctx.triggerSync ?? requestAutomaticSync)(ctx.env);
  return result;
}

export function taskUpdateDocOperation(
  rawArgs: string[],
  ctx: CommandContext,
): CommandResult {
  const taskId = rawArgs[0];
  const path = rawArgs[1];

  if (!taskId) return failure("Task id is required");
  if (!path) return failure("Task doc path is required");

  const optionsAttempt = attempt(() => parseUpdateDocOptions(rawArgs.slice(2)));
  if (!optionsAttempt.ok) return optionsAttempt.result;
  const options = optionsAttempt.value;

  const result = withStore(ctx.env, (store, databasePath) => {
    const task = store.getTaskByRef(taskId);
    if (!task) return failure(`Task not found: ${taskId}`, 1);
    const docsDir = resolveTaskDocsDir(databasePath, task.slug);
    const docs = store.listDocsForTask(task.id);
    const docPath = findDocToUpdate(docs, docsDir, ctx.cwd, path);
    if (!docPath) {
      return failure(
        `Doc not found: ${resolve(ctx.cwd, path)}${isAbsolute(path) ? "" : ` (also looked in ${docsDir})`}`,
        1,
      );
    }
    const doc = store.updateTaskDoc(task.id, docPath, options);
    renderTaskDocManifest(store, databasePath, task);
    return success(formatTaskDocSummary(task.slug, doc));
  });
  if (result.exitCode === 0) (ctx.triggerSync ?? requestAutomaticSync)(ctx.env);
  return result;
}

/** The existing doc `path` names, from the current folder or else from the
 * task's docs folder. A doc moved to the repository counts even while its file
 * is not on this machine: the task still holds its title and description. */
function findDocToUpdate(
  docs: TaskDoc[],
  docsDir: string,
  cwd: string,
  path: string,
): string | undefined {
  const inDocs = resolve(docsDir, path);
  const candidates = [resolve(cwd, path)];
  if (inDocs.startsWith(docsDir + sep)) candidates.push(inDocs);
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
    const moved = docs.find(
      ({ path: repoPath, promoted }) =>
        promoted &&
        (repoPath === candidate ||
          promoted.pointerPath === `${candidate}${DOC_POINTER_SUFFIX}`),
    );
    if (moved) return moved.path;
  }
  return undefined;
}

export function taskMoveDocOperation(
  rawArgs: string[],
  ctx: CommandContext,
): CommandResult {
  if (isHelpFlag(rawArgs[0])) return success(`${moveDocUsage()}\n`);
  const taskId = rawArgs[0];
  const path = rawArgs[1];

  if (!taskId) return failure(moveDocUsage());
  if (!path) return failure(moveDocUsage());

  const optionsAttempt = attempt(() => parseMoveDocOptions(rawArgs.slice(2)));
  if (!optionsAttempt.ok) return optionsAttempt.result;
  const options = optionsAttempt.value;

  const result = withStore(ctx.env, (store, databasePath) => {
    const task = store.getTaskByRef(taskId);
    if (!task) return failure(`Task not found: ${taskId}`, 1);
    // A path that names a file from here is taken as given; otherwise it is
    // read as a name inside the task's docs dir, which is where promotable
    // docs live.
    const fromCwd = resolve(ctx.cwd, path);
    const docPath = isAbsolute(path) || existsSync(fromCwd) ? fromCwd : path;
    const promotedAttempt = attempt(
      () => store.moveTaskDoc(task.id, docPath, options),
      1,
    );
    if (!promotedAttempt.ok) return promotedAttempt.result;
    const doc = promotedAttempt.value;
    renderTaskDocManifest(store, databasePath, task);
    return {
      exitCode: 0,
      stdout: formatTaskDocSummary(task.slug, doc),
      stderr:
        options.to === "repo"
          ? `Moved to ${doc.promoted?.repoPath ?? doc.path} in the project repository; the task keeps a pointer to it.\n`
          : `Moved to task storage at ${doc.path}; the repository file was removed. Git will show a deletion if it was tracked.\n`,
    };
  });
  if (result.exitCode === 0) (ctx.triggerSync ?? requestAutomaticSync)(ctx.env);
  return result;
}
