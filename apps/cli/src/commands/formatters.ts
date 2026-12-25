import {
  hasReadableTranscript,
  resolveSessionName,
  resolveTaskDocsDir,
  type ActiveTask,
  type ProjectResolution,
  type ReEntryManifest,
  type Session,
  type Task,
  type TaskDoc,
  type TaskDocConflict,
} from "@trace/core";

export function formatProjectResolution(
  resolution: ProjectResolution,
): string {
  const lines = [
    resolution.kind === "created"
      ? `created new project ${resolution.project.slug}`
      : `linked to existing project ${resolution.project.slug}`,
  ];
  if (resolution.collisionHint) {
    lines.push(
      `possible duplicate project; repair with: eqnx project merge ${resolution.collisionHint.duplicateSlug} ${resolution.collisionHint.canonicalSlug}`,
    );
  }
  return `${lines.join("\n")}\n`;
}

export function formatTask(task: Task, sessions: Session[] = [], docs: TaskDoc[] = []): string {
  const lines = [
    `slug: ${task.slug}`,
    `id: ${task.id}`,
    `title: ${task.title}`,
    ...(task.description ? [`description: ${task.description}`] : []),
    `createdAt: ${task.createdAt}`,
    ...(task.archivedAt ? [`archivedAt: ${task.archivedAt}`] : []),
    `projectRoot: ${task.projectRoot}`,
  ];

  if (sessions.length > 0) {
    lines.push(
      "sessions:",
      ...sessions.map((session) => `- ${formatSessionSummary(session).trimEnd()}`),
    );
  }

  if (docs.length > 0) {
    lines.push("docs:", ...docs.map((doc) => `- ${doc.path}`));
  }

  return [...lines, ""].join("\n");
}

export function formatTaskSummary(task: Task, projectSlug?: string | null): string {
  const columns = [task.slug, task.title];
  if (projectSlug) columns.push(projectSlug);
  if (task.archivedAt) columns.push("archived");
  return `${columns.join("\t")}\n`;
}

export function formatSessionSummary(session: Session): string {
  // The resolved conversation name (stored title, else first-line synthesis)
  // rides as a trailing column so the leading id/tool/transcript fields other
  // tooling reads stay put; it is omitted entirely when no name resolves.
  const name = resolveSessionName(session);
  const base = `${session.id}\t${session.tool}\t${session.transcriptPath}`;
  return name ? `${base}\t${name}\n` : `${base}\n`;
}

export function formatTaskDocSummary(taskRef: string, doc: TaskDoc): string {
  return `${taskRef}\t${doc.path}\n`;
}

export function formatActiveTask(
  activeTask: ActiveTask,
  taskUrl: (slug: string) => string | undefined,
):
  | { kind: "none" }
  | {
      kind: "bound" | "re-enter";
      task: { title: string; slug: string; url?: string };
    } {
  if (activeTask.kind === "none") return { kind: "none" };
  const { title, slug } = activeTask.task;
  const url = taskUrl(slug);
  return {
    kind: activeTask.kind,
    task: { title, slug, ...(url ? { url } : {}) },
  };
}

export function resolveSkillTaskRef(
  tasks: Task[],
  ref: string,
  getById: (id: string) => Task | null,
): Task | null {
  const trimmed = ref.trim();
  if (trimmed.length === 0) return null;

  const byId = getById(trimmed);
  if (byId) return byId;

  const bySlug = tasks.find((task) => task.slug === trimmed);
  if (bySlug) return bySlug;

  const normalized = trimmed.toLowerCase();
  const byTitle = tasks.find(
    (task) => task.title.trim().toLowerCase() === normalized,
  );
  return byTitle ?? null;
}

export function taskNotFoundMessage(tasks: Task[], ref: string): string {
  const needle = ref.trim().toLowerCase();
  const near = tasks
    .filter(
      (task) =>
        needle.length > 0 &&
        (task.slug.includes(needle) || task.title.toLowerCase().includes(needle)),
    )
    .slice(0, 5);

  const lines = [`Task not found: ${ref}`];
  if (near.length > 0) {
    lines.push("Near candidates:");
    for (const task of near) {
      lines.push(`  ${task.slug} — ${task.title}`);
    }
  }
  return lines.join("\n");
}

export function formatSkillWorkOnTaskResult(
  session: Session,
  task: Task,
  databasePath: string,
): string {
  if (!session.taskId) {
    return formatSessionSummary(session);
  }

  return [
    formatSessionSummary(session).trimEnd(),
    `taskDocsDir: ${resolveTaskDocsDir(databasePath, task.slug)}`,
    "",
  ].join("\n");
}

export function formatReEntryManifest(
  manifest: ReEntryManifest,
  options: { hasTranscriptCopy?: boolean } = {},
): string {
  const lines = [
    "task:",
    `  id: ${manifest.task.id}`,
    `  title: ${manifest.task.title}`,
    ...(manifest.task.description
      ? [`  description: ${manifest.task.description}`]
      : []),
    `  projectRoot: ${manifest.task.projectRoot}`,
  ];

  if (manifest.state) {
    lines.push("state:", `  path: ${manifest.state.path}`);
  }

  lines.push(`taskDocsDir: ${manifest.taskDocsDir}`);

  if (manifest.lastWorkedOn) {
    lines.push(
      "lastWorkedOn:",
      ...(manifest.lastWorkedOn.branch
        ? [`  branch: ${manifest.lastWorkedOn.branch}`]
        : []),
      ...(manifest.lastWorkedOn.worktree
        ? [`  worktree: ${manifest.lastWorkedOn.worktree}`]
        : []),
    );
  }

  // A document index, not document content: title first so an agent can scan
  // the list and decide what is worth opening, then the optional one-line
  // description, then the pointer it follows on demand.
  if (manifest.docs.length === 0) {
    lines.push("docs: []");
  } else {
    lines.push(
      "docs:",
      ...manifest.docs.flatMap((doc) => [
        `- title: ${doc.title}`,
        ...(doc.description ? [`  description: ${doc.description}`] : []),
        // A promoted doc lives in the project repo; its checkout may not be
        // on this machine (or on this branch), so say so rather than hand an
        // agent a path that will not open.
        `  path: ${doc.path}${promotedPathNote(doc.promoted)}`,
        ...(doc.promoted ? [`  inRepo: ${doc.promoted.repoPath}`] : []),
      ]),
    );
  }

  lines.push(...formatDocConflicts(manifest.conflicts ?? []));

  // Only the prior session ships by default — older transcripts stay one
  // `eqnx session` call away. Absent (a task nobody has worked yet) prints
  // nothing at all, like the other optional pointers.
  if (manifest.lastSession) {
    // The transcript locator was recorded by whichever machine ran the session,
    // and only the session row syncs. Saying where it is not is the difference
    // between an agent reaching for `eqnx session tail` and an agent believing
    // the prior session had nothing to say.
    const elsewhere = hasReadableTranscript({
      transcriptPath: manifest.lastSession.transcriptPath,
      tool: manifest.lastSession.tool,
    })
      ? ""
      : options.hasTranscriptCopy
        ? ` (original removed; \`eqnx session tail ${manifest.lastSession.id}\` reads EQNX's copy)`
        : " (not on this machine)";
    lines.push(
      "lastSession:",
      `  id: ${manifest.lastSession.id}`,
      `  tool: ${manifest.lastSession.tool}`,
      `  transcript: ${manifest.lastSession.transcriptPath}${elsewhere}`,
      ...(manifest.lastSession.model
        ? [`  model: ${manifest.lastSession.model}`]
        : []),
    );
  }

  // Only a task that looks done carries this; EQNX suggests, the user decides.
  // The agent offers, and archives only on a yes.
  if (manifest.archiveSuggested) {
    lines.push(
      "archiveSuggestion:",
      "  looksDone: true",
      "  reason: state.md's Next step says this task is done, and no work has started since.",
      `  action: Offer once to archive it. Only if the user says yes, run \`eqnx task archive ${manifest.task.id}\`. If the user keeps working, drop it.`,
    );
  }

  return [...lines, ""].join("\n");
}

// A doc changed here and in EQNX Cloud at once. The agent has both versions and
// knows the work, so it is the one asked to combine them.
export function formatDocConflicts(
  conflicts: readonly TaskDocConflict[],
): string[] {
  if (conflicts.length === 0) return [];
  return [
    "docConflicts:",
    ...conflicts.flatMap((conflict) => [
      `- doc: ${conflict.path}`,
      conflict.removedInCloud
        ? `  removedInCloud: ${conflict.conflictPath}`
        : `  cloudVersion: ${conflict.conflictPath}`,
    ]),
    "  reason: each doc changed on this machine and in EQNX Cloud, and does not sync until this is settled.",
    "  action: Before relying on a doc above, read both versions, put what both say into the doc, then delete the cloudVersion file. Deleting it marks the conflict settled. For removedInCloud, ask the user: delete only that note to keep the doc, or the doc and the note to remove it.",
  ];
}

// Appended to the re-entry manifest when the task's state.md prose has drifted
// from its docs. Only the drifted case is printed — a fresh state stays silent
// so ordinary re-entries carry no extra directive.
export function formatStateFreshness(freshness: {
  mode: "seed" | "refresh";
  reason: string;
}): string {
  return [
    "stateFreshness:",
    "  needsProsePass: true",
    `  mode: ${freshness.mode}`,
    `  reason: ${freshness.reason}`,
    "",
  ].join("\n");
}

// A promoted doc's path may not open (its checkout is not here) or may be
// another checkout's copy of it (possibly another branch's version).
function promotedPathNote(
  promoted: ReEntryManifest["docs"][number]["promoted"],
): string {
  if (promoted?.missing) return " (not on this machine)";
  if (promoted?.otherCheckout) {
    return ` (from another checkout: ${promoted.otherCheckout}; read-only)`;
  }
  return "";
}
