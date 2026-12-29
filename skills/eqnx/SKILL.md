---
name: eqnx
description: Start or continue tracking a piece of work as an EQNX task. Use this FIRST, before any brainstorming, scoping, planning, TDD, or implementation skill, whenever the user names something they want built, added, changed, fixed, refactored, migrated, scoped, or planned — "let's work on X", "build X", "add X to Y", "can you implement X", "I'm starting on X", "scope out X", "plan X". It is one quick command that links this session to the task; then carry on with whichever other skill fits. Also use when the user asks to archive or unarchive a task, asks to bind a session to a task, or when session-start context says no task is bound and the user begins project work. Skip it for questions, trivial one-line edits such as a typo, debugging a live problem ("this endpoint is throwing errors"), and open exploration before committing to build ("before we build anything, let's explore"). For earlier work, use eqnx-reenter with an exact name or eqnx-recall with a vague one.
---

# EQNX

Use this skill when the user names a specific feature, fix, or task they are
starting or about to do — even when phrased as "scope out X", "define a new X",
"plan the work for X", "build X from scratch", "tackle X", or "add X to Y".
EQNX binds the session before any planning skill runs; other skills do the
subsequent planning or execution. Also use when the user asks to bind the
current session to a task, or when session-start context reports there is no
active task for this session.

## Use the CLI when it is installed

If you can run `eqnx` in a shell, use it for every EQNX read and change, even
when the EQNX MCP tools are also connected. The CLI works on this machine's
tasks directly and can link this session to one; an MCP change goes to EQNX
Cloud and reaches this machine only at the next sync. Use the MCP tools only
where there is no `eqnx` command.

## First, follow your host's binding flow

EQNX runs in Claude Code, Codex, Cursor, and GitHub Copilot CLI. The hosts differ only in how a
session is identified and in how the "no active task" signal arrives — the
verbs below are the same in all of them. Before binding, read the file for your
host and follow it:

- **Claude Code** — you run with `CLAUDE_CODE_SESSION_ID` in the environment and
  receive a SessionStart line about this session's task state. Read
  [resources/claude.md](resources/claude.md).
- **Codex** — you run with `CODEX_THREAD_ID` in the environment and have no
  session-start hook. Read [resources/codex.md](resources/codex.md).
- **Cursor** — no session env var and no session-start hook; the CLI resolves
  your session from the directory it runs in. Read
  [resources/cursor.md](resources/cursor.md).
- **GitHub Copilot CLI** — lifecycle hooks register the session and check state
  freshness; the CLI infers its identity from Copilot's live-session lock. Read
  [resources/copilot.md](resources/copilot.md).

## We're working on X

Resolve an existing task by slug or title `X`, or create one when absent, then
bind the current session to it. New task titles should be human-readable
sentence case ("Break stop and stale expiry"), not kebab-case — the slug is
derived automatically.

Starting to **scope or define** a piece of work counts as working on it: when
the user begins scoping, speccing, or defining a feature (e.g. "let's define
X", "let's scope X", or invoking a planning skill on X), run this same verb
with the feature as the title. The printed `taskDocsDir:` is then in
conversation for downstream skills that produce planning artifacts, so they
know where to write without any extra wiring.

When this **creates** a new task, write a one-line `--description` from the
conversation context — what the work actually is, in the user's terms — so the
task is recognisable later (this is the text the recall skill and the task page
surface). Draft it yourself from what you know; don't stop to interview the
user for it.

```sh
eqnx skill work-on-task "X" --description "Rework the checkout into a multi-step wizard"
```

`--description` only seeds a freshly created task; when the task already
exists, drop the flag (tending an existing description on re-entry is handled by
the `eqnx-reenter` skill).

By default the task keys to the project root resolved from the CLI's working
directory. When the work clearly lives in a **different** project than where the
CLI is running — e.g. you are in a multi-project sandbox or wrapper directory but
the task belongs to a specific repo — pass `--project <dir>` pointing at that
project so the task keys to its git root instead of cwd's:

```sh
eqnx skill work-on-task "X" --project /path/to/that/repo
```

Default to cwd (omit the flag) unless you have a concrete reason the work belongs
to another project. A nonexistent `--project` path is a hard error. The same
`--project <dir>` flag is accepted by `eqnx task create` and `eqnx task
capture` for the same reason.

The command prints `taskDocsDir: <path>`. Put task-specific decision docs,
plans, handoffs, and notes in that directory so future re-entry sees them
without a separate registration step.

## What's open?

When the user asks which tasks a project has open, run:

```sh
eqnx task list
```

This only reads; don't bind the session to answer the question. The
`eqnx-recall` skill covers other projects and archived tasks.

## Archive a task

When the user asks to archive a task, or says yes to your offer, run:

```sh
eqnx task archive <slug>
```

Get the slug from `eqnx task list` if you don't have it; a title won't resolve
here. Don't bind the session to a task just to archive it.

Nothing is deleted; `eqnx task unarchive <slug>` puts it back. Never archive a
task the user hasn't agreed to archive.

Archiving the task this session is on stops tracking the session. If the user
carries on with that work, run `eqnx task unarchive <slug>` first; that restores
the link.

## Handing tasks to subagents

When you hand EQNX tasks to subagents, put this line, on its own, in each
subagent's prompt, with that task's slug:

```
EQNX task: fix-mobile-scroll-jank
```

EQNX reads the line and puts the subagent's session on that task. Without it, a
subagent lands on whatever task this session is on, or on none.

- **Capture first.** If a piece of work has no task yet, create one with
  `eqnx task capture "<title>" --description "<one line on the work>"`, which
  leaves this session's binding alone.
- **Leave this session unbound** when it is only coordinating several unrelated
  tasks. Bind it when the subagents are all parts of one task; they then need no
  line.
- **Subagents don't bind themselves.** They can share this session's id, so
  `work-on-task` or `re-enter` run by a subagent could move this session instead.
- **Save each task's state yourself** as its subagent reports back, in that
  task's `state.md`: what changed, where it is, and what is left.

## Re-enter a task

When the user names an exact task slug or title to resume, hand off to the
`eqnx-reenter` skill, which owns the re-entry flow — it fetches the manifest
and binds the current session atomically. Don't issue a separate `work-on-task`
bind after re-entry.
