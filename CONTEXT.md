# EQNX — Domain Context

Shared vocabulary for the EQNX codebase. Use these terms exactly in code,
docs, and architecture reviews so names stay consistent.

## Core domain

- **Task** — a unit of work you pick up and put down. Has a slug, title,
  optional project root, registered sessions, and a docs directory.
- **Session** — one agent run (Claude Code, Codex, or Cursor) recorded against a
  task. Carries a tool, id, transcript path, model, and token totals.
- **Re-entry manifest** — the progressively disclosed bundle a fresh session
  reloads to resume a task: the task, the distilled `state.md`, historical
  last-worked-on Git context, a **document index**, and a single pointer to the
  prior session. It carries metadata, never document bodies or transcripts.
- **Document index** — the manifest's `docs:` list: one entry per task document
  with a resolved title (explicit title → first H1 → filename), an optional
  recorded one-line description, and the path. An agent reads the index to
  decide what is worth opening, then follows the pointer on demand.
- **Document move** — moving a task document out of the task's docs directory
  and into the project repo (`eqnx task move-doc --to repo`, default `<repo>/docs/`).
  `--to task` brings the current repo contents back to task storage, restoring
  the original task filename and removing the repo file and pointer.
  It is a move, not a copy: the repo file becomes the one source of truth.
- **Document removal** — taking a document off a task (`eqnx task remove-doc`).
  A file outside the task's docs directory is only unlisted. One inside it moves
  to `trash/<slug>/` in the EQNX home (`--delete-file`), which doc sync carries
  as a removal.
- **Doc pointer** — what moving to the repository leaves behind: `<name>.eqnx-pointer.json`
  in the task's docs directory, holding the repo-relative path. The task still
  lists the doc (document index, board) resolved through the pointer against
  this machine's roots for the project. The pointer, not the body, is what doc
  sync carries, so another machine lists the doc as *not on this machine*
  until its checkout has the file.
- **Doc revision** — the number the sync server gives each saved version of a
  doc. A machine remembers the last revision and content hash it saw
  (`SyncDocRecord`), which is how it tells an edit made here from one made
  elsewhere, and a removal from a doc it never had.
- **Doc conflict** — a doc that changed here and in the cloud since they last
  agreed. The local file stays, the cloud version is saved beside it as a
  *conflict file* (`spec.eqnx-cloud-conflict.md`), and the doc stops syncing.
  Deleting the conflict file settles it: the local version is saved on top of
  the cloud's. A conflict file is never listed as a doc and never syncs.
- **Last worked on** — historical Git context belonging to the most recent
  task-associated session that captured it: branch name, optional linked-worktree
  display label, and a machine-local absolute path that is not portable. It does
  not mean the task is owned by that branch or worktree.
- **Git work context** — the normalization boundary for last-worked-on metadata
  (`readGitWorkContext`); persistence, sync, manifest formatting, and UI read
  this record rather than reinterpreting repository state.
- **State author** — the tool and model that wrote the `state.md` prose now on
  disk (`resolveStateAuthor`): the newest non-subagent session that had already
  started when the file was last written. Resolved *backwards* from the state
  file's timestamp so the session reading the snapshot back — or the one that
  just re-entered the task — never gets credited with words it did not write.
- **Archive suggestion** — EQNX's "this looks done — archive it?" offer
  (`suggestsArchive`). It rests on an explicit signal, never inactivity: the
  task's `state.md` Next step leads with a done declaration (`Done.`), no
  session or doc has arrived since that prose was written, and the user has not
  dismissed it since. EQNX only ever suggests — the board offers a one-click
  archive or a dismiss, and the re-entry manifest's `archiveSuggestion:` block
  lets the agent offer the same, as does the state skill when it writes the
  declaration. The agent runs `eqnx task archive <slug>` only on a yes. A
  dismissal is machine-local (not synced) and lasts until the state prose is
  rewritten.
- **Token Totals** — the value module owning token arithmetic (`empty`, `add`,
  `fromUsage`); consumed by adapters and the store instead of per-call copies.
- **Pricing** — the value module owning list-price-equivalent cost
  (`resolveRate`, `costFromTokenTotals`, `costFromSessions`); a pinned rate
  table turns token totals into dollars. Cost is derived on read and never
  stored. A session with no known rate is unpriced (`null`), never `$0.00`;
  a rollup over a collection reports the amount alongside priced/unpriced
  counts so callers can mark a total as partial.

## Session lineage & attribution

- **origin** — every Session is one of `root` (started directly), `subagent` (an
  in-process agent of another session), or `spawned` (a separate CLI session
  launched by a host-side process). Stored on the session next to
  `parentSessionId`; defaults to `root`.
- **parentSessionId** — the nullable self-FK linking a child session to the
  session it descends from. **Tool-blind:** the link and the timeline's nested
  rendering key on the DB session id, not on which tool either end used — so a
  Codex child under a Claude parent nests the same as Claude-under-Claude.
- **Spawned child** — a *separate, top-level* CLI session launched by a host-side
  process (e.g. a Ralph loop running `claude -p` or `codex exec` per iteration).
  A full independent session with its own transcript; `origin='spawned'`.
- **In-process subagent** — within a *single* session, the Task tool
  (Claude, Cursor) or `spawn_agent` (Codex) fans out to agents that write their
  own transcripts; `origin='subagent'`. Recovered post-hoc by a per-tool
  **discovery scanner** (`discover<Tool>SubagentSessions`) reading that tool's
  spawn records: Claude correlates the `Task` tool_use chain, Codex reads the
  parent's `collab_agent_spawn_end` events (each child rollout also self-names
  its parent in `session_meta`), Cursor walks the chat's `subagents/` mirror
  dir and reads the child composer's `subagentInfo` (falling back to matching
  Task prompts). Triggers: Claude's SubagentStop hook fires live; Codex and
  Cursor link at **board read time** — `listSessionsForTask` piggybacks on the
  read-time refresh (Codex spawn records ride the parse for free; Cursor costs
  one readdir of the mirror dir) so children appear the moment anyone looks —
  plus, as redundant belts, during `session scan --codex`, the task re-entry
  sweep, and on demand via `eqnx session discover-subagents <id>`. Distinct
  from a Spawned child — a subagent is *inside* another run, not its own
  top-level session.
- **Task line** — `EQNX task: <slug>` on its own line in a subagent's prompt,
  written by the coordinating agent to say which task it handed over. Discovery
  binds the subagent to that task; without one it inherits its parent's
  (`bindSubagentToTask`). A child already on some other task is never moved.
- **Attribution** — establishing a child session's `parentSessionId`/`origin`.
  The mechanism for **Spawned children** is in design (converging on
  "spawner captures the child id and a caller sets the link," tool-agnostic across
  Claude and Codex — see the `attribute-subagent-and-spawned-child-sessions` task);
  **In-process subagents** are attributed by their discovery scanner.

## Tool integration seams

- **Integration Target** — one supported agent tool paired with one user-level
  config root; this `(tool, root)` pair is the identity EQNX registers,
  reconciles, and removes.
- **Integration Registry** — the machine-local record of the package manager
  owning the installed CLI and every registered Integration Target.
- **Reconciliation** — making every EQNX-owned artifact for selected
  Integration Targets match the currently installed CLI package, after the
  complete target set passes guardrails.

- **Transcript Adapter** — the one place that knows, per `SessionTool`, how to
  read session identity, model, token totals, and the message head/tail out of a
  transcript. Callers consult `getTranscriptAdapter(tool)` rather than importing
  per-tool free functions and re-branching on the tool string.
  (`packages/core/src/transcript-adapter.ts`)

- **Tool Session Locator** — sibling to the Transcript Adapter: the
  per-`SessionTool` seam that answers "does this tool own the *live* session,
  and if so what is its id and transcript path?" from a process env (and, for
  Cursor, an injected cwd→session resolver). Consulted via
  `getSessionLocator(tool)` / `sessionLocatorsByPrecedence`.
  `inferSessionIdentity` is the orchestrator that asks locators in precedence
  order (codex → claude → cursor, claude as terminal default) and applies
  caller overrides. Keeps `@trace/core` filesystem-free — the Cursor store read
  is an injected callback consumed only by the cursor locator; the CLI wires
  the real resolver exactly once, in its identity composition root
  (`apps/cli/src/commands/identity.ts`). Not to be confused with
  `SessionLocator` (`session-locator.ts`), which finds a *persisted* Session in
  the store. (`packages/core/src/tool-locator.ts`)

- **Transcript Locator** — the string a Session's `transcriptPath` slot
  carries: either the absolute path of a real on-disk transcript, or — for
  sessions with no transcript file (Cursor GUI composers, Codex subagents) — a
  synthetic `<tool>:<id>` reference. Cursor locators split into two flavors,
  `composer` (state.vscdb) and `agent-transcript` (cursor-agent CLI JSONL).
  The convention — minting, recognition, flavor — has one owner; nothing else
  re-derives the string shape. The per-tool resume command
  (`resume-command.ts`) keys off it so the web board stays tool-blind.
  (`packages/core/src/transcript-locator.ts`)
