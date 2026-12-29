# Changelog

## @eqnx/cli 0.28.0

- Take a doc off a task with `eqnx task remove-doc <task> <path>`. A file kept
  outside the task's docs folder stays where it is. One inside it needs
  `--delete-file`, which moves it to the EQNX trash.
- `eqnx task update-doc` refuses a path that does not exist, instead of adding it
  to the task.
- `eqnx task capture --description` now describes the task. It used to describe
  only the attached doc. Use `--doc-description` to give the doc its own.
- When a task's Current state runs over 200 words, EQNX asks your agent once to
  condense it.
- The `eqnx` skill tells agents to use the CLI when it is installed, even when the
  EQNX MCP tools are connected too.
- On the board, tasks untouched for over a week keep their next step in the list.
- On a task's page, decisions fold to one line with a count, and open questions
  sit under Next.
- The board always opens on the task list, and a task shows its title,
  description and next step at once while the rest loads.

## @eqnx/cli 0.27.2

- Show costs for sessions on newer Claude and GPT models, such as Opus 5.6 and
  GPT-6.1 Sol. Sessions with no recorded model, or a model with no public price,
  still show none.
- Count cached tokens at the normal input price when a model has no listed
  discount, instead of as free.
- On the board, hover over a doc's author icon to see who last changed it and
  exactly when. Session times, token counts and the state's author and date have
  the same quicker tooltips. They do not open on touch screens.

## @eqnx/cli 0.27.1

- `eqnx login` opens a page that already shows your code. Check that it matches
  the one in your terminal and approve, with nothing to type.

## @eqnx/cli 0.27.0

EQNX Cloud is invite-only for now. Everything on your computer works without an
account. If you already sync, update every machine and run `eqnx login` again on
each.

- Sync docs one at a time, so changes made in different places no longer
  replace each other. If one doc changed in two places, your file stays as it is
  and the cloud version is saved beside it, for example as
  `spec.eqnx-cloud-conflict.md`. Combine them and delete that file to settle it.
- Sync more often: a session takes in changes as it starts, and sends them when
  a turn or a command ends. `eqnx sync` lists any doc it could not sync.
- Merge changes to different fields of the same task, and accept tasks with no
  project.
- Remove document encryption, its keys and `eqnx key show`. EQNX Cloud can read
  the docs you sync. Docs from before this change upload again from your
  machine at the next sync.
- `eqnx board` opens [app.eqnx.ai](https://app.eqnx.ai) when you are signed in.
  Signed out, or with `--local`, it runs a board on your machine, on any free
  port, until you stop it.
- Remove browser pairing, `eqnx pair`, `eqnx connection` and the background
  service. `eqnx setup` and `eqnx update` remove a service that is already
  installed. When you update from 0.26.1, the old version may say that the local
  connection would not restart. The update did work, and nothing needs fixing.
- `eqnx login` needs no server address: it uses EQNX Cloud unless you set
  `server-url`. Type the code it prints into the page it opens.
- When a sync server at a new address knows you by a different account id,
  `eqnx login` asks before sending it this machine's work.
- The task in Claude Code's footer links to the board only when you are signed
  in.

## @eqnx/cli 0.26.1

- Keep other tools' Claude Code hooks when you run `eqnx setup` or `eqnx update`.
  Hooks on `SessionStart`, `SubagentStop` and `Stop` that EQNX did not install
  used to be deleted. `eqnx setup --remove` now leaves them in place too.
- Keep the board's recent tasks in place in the sidebar when you switch between
  them. The open task used to jump to the top.

## @eqnx/cli 0.26.0

- `eqnx task list` now shows only the current project's open tasks. Use
  `--project <slug|dir>` for another project, `--all-projects` for every
  project, `--archived` to include archived tasks, and `--json` for structured
  output. For the previous full list, use `--all-projects --archived`.
- Remove `eqnx skill recall-candidates`; use `eqnx task list --json`. Run
  `eqnx update` so the installed recall skill uses the new command.
- Show when a task was archived in `eqnx task show`.
- Archive a task from the command line with `eqnx task archive <ref>`, and undo
  it with `eqnx task unarchive <ref>`. When a task is finished, your agent now
  offers to archive it and does so if you say yes. Run `eqnx update` to get the
  new skills.
- Show the current task in Claude Code's footer, linked to its page on the
  board, or `unbound` when the session has no task. `EQNX` turns green while a
  task is bound. It is off by default: say yes in `eqnx setup`, or run
  `eqnx setup --tool claude --label --yes`. Take it out again with `--no-label`.
- Include the task's board link in `eqnx session active-task`.
- Put each subagent on the task it was given. When one session hands several
  tasks to subagents, an `EQNX task: <slug>` line in a subagent's prompt decides
  its task, even if the main session has none. The EQNX skill tells agents to
  add it.
- Keep a subagent on the task you assigned it to. The next subagent to finish
  used to move it back to the main session's task.

## @eqnx/cli 0.25.1

- Turn off kept conversations with `eqnx config set keep-conversations false`.
  Conversations already kept stay until you delete them.

## @eqnx/cli 0.25.0

- Name the skills after EQNX: `trace` is now `eqnx`, and `trace-recall`,
  `trace-reenter`, `trace-state`, `trace-doc-placement` and `trace-board` are
  now `eqnx-recall` and so on. `eqnx update` and `eqnx setup` install the new
  names and remove the old `trace` skill they installed. Skills you wrote
  yourself are left alone.
- Explain which `eqnx` is running when setup refuses a source checkout, and how
  to find the installed one.
- Start tracking more reliably when you name new work. The main skill and the
  message Claude Code gets at session start now say to do it first.
- Show help for every command with `--help`. Some commands ran instead: `serve`
  started the server, and `setup --yes --help` installed.
- Keep a copy of the conversation in each session bound to a task, so re-entry
  still works after the agent deletes the original. Copies hold what you and the
  agent wrote, not tool calls, and stay on your machine until you delete them.
- Wait up to 5 seconds when another process is writing to the store, instead of
  failing at once.
- Forget registered folders that no longer exist when updating, instead of
  recreating them.
- Keep the Resume button clear of the token count in session rows.
- Let documents scroll under the top bar in split view.
- Add a favicon that follows the light or dark theme.

## @eqnx/cli 0.24.0

- Redesign the board. The task page leads with the current state and next step,
  followed by docs, sessions, and usage. The task list groups by date or
  project, with archived tasks and a guided first-task screen.
- Switch tasks from a sidebar that stays open on wide windows and floats over
  the page on narrower ones.
- Read documents beside the task on wide windows, beside the document list on
  medium ones, and as a page on phones.
- Set the theme to Light, Dark, or System in the account or connection menu.
- Open and close panels, rows, menus, and dialogs with one consistent,
  interruptible motion. Reduced motion keeps only short fades.
- Undo an archive at any point until the row has gone.
- Keep expanded sessions open when a document opens beside the task.
- Play closing animations in the published build, where they were skipped.
- Give long task titles their full width on phones when a task looks done.

## @eqnx/cli 0.23.0

- Move task documents between task storage and the repository with
  `eqnx task move-doc <task> <path> --to repo|task` or the document viewer.
  Documents keep their task association, labels, and timeline dates. Moving
  back uses current repository contents and removes the repository file.
- Show clear Repository file and Task storage cards with move actions;
  missing documents and files from another checkout remain protected.
- Preserve code-copy buttons across document-viewer refreshes.
- Smooth archive row collapse, keep archived rows visible when requested,
  and respect reduced motion.
- Suggest archiving only when task state explicitly declares completion,
  with a dismissible, aligned Looks done badge. Nothing archives automatically.
- Identify sessions from another machine and hide unavailable Resume actions,
  preserving the original machine through sync and rebinding.
- Remove stale document-pointer metadata after synced document moves.
- Align repository metadata and validate releases on Linux and macOS with
  Node 22 and 24.

## @eqnx/cli 0.22.1

- Show installation and setup guidance when the hosted board cannot reach EQNX,
  with a connection check before offering a pairing command.
- Recover synced work immediately after terminal or board sign-in and key setup,
  without waiting behind automatic sync throttling. AutoSync off is still respected.
- Keep the board signed out when credentials are absent or rejected; temporary
  server outages preserve credentials.
- Allow paired browsers to sign out and clarify which work stays on this device.

## @eqnx/cli 0.21.1

Resume the Trace version sequence after the initial EQNX 0.1.x releases.

- Use Standard launchd scheduling so the local connection starts reliably at login.
- Check the OS account home before managing launchd, preventing temporary-HOME
  installs and cleanup from touching the real user's service.
- Point stale-integration warnings to `eqnx setup --registered`, which updates
  every registered integration root.

## @eqnx/cli 0.1.1

- Add `eqnx pair [<code>|--open]` and advertise it in the hosted pairing flow.
- Keep `eqnx connection pair` compatible.

## @eqnx/cli 0.1.0

First release under the EQNX npm organization, continuing the Trace codebase.

- Install with `npm install -g @eqnx/cli` and run `eqnx setup`.
- Open the hosted board at `https://app.eqnx.ai`, with terminal-approved browser pairing.
- Manage the macOS login service through setup, update, and connection commands.
- Preserve existing `.trace` data, configuration, and bridge protocol identities.
- Linux and Windows retain foreground serving; installed service acceptance and
  Firefox validation remain ongoing.

The entries below describe the earlier `@arielbk/trace` releases.

Notable changes to `@arielbk/trace`. Older releases are documented in the
[GitHub releases](https://github.com/arielbk/eqnx/releases).

## 0.21.0

- Export tasks as zip bundles from `trace export` or the board, with task docs,
  session summaries, and optional transcripts. Transcript filenames stay
  within the archive directory.
- Show list-price token cost estimates for sessions and tasks, including
  partial pricing coverage, and include cost metadata in export manifests.
- Repair stored token totals with `trace session refresh-tokens`.
- Pull sync changes incrementally using separate server cursors for rows and
  documents. Automatic sync avoids redundant runs, and document manifests
  arriving before their tasks are retried safely.
- Update dependencies, including Motion and the React Hooks lint plugin,
  while preserving the existing Hooks lint policy.

## 0.20.0

Trace task state is now concise, attributable, and progressively disclosed when
you re-enter work. The release also completes the move away from the retired
plugin-install channel: the CLI owns the canonical skills and managed setup.

### Highlights

- **State has one compact shape.** Living state documents keep a one-line
  summary, a short current position, and one next action or unresolved question
  instead of accumulating empty or repetitive sections.
- **Re-entry starts with the useful context.** Manifests now surface the task's
  state first, index supporting docs rather than dumping them, identify the
  latest prior session, and report the branch and linked-worktree context where
  the task was last worked on.
- **State provenance is visible.** Trace records which session authored task
  prose, and the task page explains whether displayed state came from that prose
  or was inferred from activity.

### Reliability

- State freshness is owned by a single document model and sync preserves the
  metadata needed to make the same freshness decision on another machine.
- Git context is sampled when state is checked, so branching after a task bind
  no longer leaves re-entry pointing at the branch the session originally
  arrived on.
- Canonical skills now ship from the top-level `skills/` tree; legacy plugin
  marketplace manifests and hooks have been removed.

## 0.19.0

`trace update` is now a one-step operation in a terminal, and no longer trips a
Node deprecation warning on Windows.

### Highlights

- **Bare `trace update` asks instead of exiting.** Upgrading used to take two
  commands: the first printed a plan and told you to re-run it with `--yes`.
  Run interactively, it now shows the plan and asks `Update to vY?` with Yes
  preselected, applying on confirmation. Declining — or Ctrl-C — prints
  `Update cancelled; no changes made.` and exits 0.

### Fixes

- **Windows updates no longer emit DEP0190.** The update spawn passed an args
  array alongside `shell: true` on win32, the exact combination Node
  deprecated. Args are now folded into a single pre-quoted command string.
  The shell stays on Windows deliberately — Node refuses to spawn `.cmd`/`.bat`
  directly (CVE-2024-27980), and both the package managers and the recorded CLI
  path are batch shims there. POSIX is untouched.

### Chores

- The prompt seam is split, so a command needing only a yes/no question
  receives a narrow `ConfirmPrompt` rather than the full setup prompt.
- Non-interactive `trace update` output is now pinned by whole-result
  assertions lifted from the 0.18.2 release, covering the preview, `--yes`
  apply, already-current, and reconcile-failure paths.

## 0.18.2

Fixes to the sign-in and first-sync flow, found by walking the whole flow on a
second machine.

### Fixes

- **A login you walked away from is recoverable.** The board can now ask the
  serving process whether this machine has a login in progress and pick it back
  up. Previously the only copy of the attempt lived in the account popover's
  component state, so closing the popover at the key prompt — or reloading the
  page — stranded an approved token with no way to finish it, offering nothing
  but "start over".
- **Signing in starts a sync immediately** instead of leaving a freshly
  signed-in machine idle for up to five minutes waiting out the periodic
  interval.
- **Accepting a document key confirms itself** with a brief "Documents
  unlocked" beat, where before a correct key produced no acknowledgement.
- **The avatar's sync badge is quiet when everything is fine.** It used to
  render a dot for the *succeeded* state, so it was lit almost always and
  carried no signal when it mattered. Its in-flight spinner now rotates cleanly
  in the accent colour instead of wobbling on the text baseline.
- **Pulled documents keep the source machine's timestamps.** A task pulled to a
  second machine reported "last active" as the moment of the pull, so it could
  claim activity that never happened. Documents carrying a title or description
  were affected even where the file mtime was already correct.

### Chores

- Dependency updates across the workspace, including React Router 8, jsdom 30,
  `@testing-library/jest-dom` 7, and globals 17, plus a pinned esbuild under
  tsup. Clears 11 dev-only advisories reported by `pnpm audit`.

## 0.18.0

Trace now supports GitHub Copilot CLI as a first-class session host alongside
Claude Code, Codex, and Cursor.

### Highlights

- **Copilot sessions appear on the board.** Trace discovers live Copilot
  sessions from their lock files, reads `events.jsonl` transcripts, records
  model and message summaries, and reports the output-token totals exposed by
  Copilot.
- **Setup manages the complete Copilot integration.** `trace setup` installs
  the Trace skill and Copilot lifecycle hooks, and setup, update, removal, and
  stale-integration warnings treat Copilot like the other supported hosts.
- **Copilot task workflows use the shared Trace protocol.** Session start and
  stop hooks bind work to tasks, check task state freshness, and preserve the
  same re-entry and document-placement behavior used by the existing agents.
- **Future integration records remain forward-compatible.** Registry reads and
  mutations preserve structurally valid targets introduced by newer Trace
  versions while exposing all four hosts supported by this release.

## 0.17.1

### Fixes

- **Setup no longer fails on targets registered by a newer CLI.** The
  Integration Registry now validates and preserves structurally valid records
  for unsupported tool names while exposing only `claude`, `codex`, and
  `cursor` to the current setup/removal code. Older CLIs can reconcile the
  integrations they understand without deleting future-tool metadata or
  declaring the complete registry corrupt.

## 0.17.0

Trace Cloud Sync is now manageable from the board, with browser-based sign-in,
clear sync status, and a machine-local automatic-sync policy. The CLI also gains
standard version output and human-oriented terminal help.

### Highlights

- **Sign in and out from the board.** The account menu now supports GitHub and
  Google device-flow login without leaving the board. New accounts receive their
  document key once; existing accounts can validate or deliberately replace a
  missing local key before credentials are stored.
- **Sync status has one consistent home.** A shared account control appears on
  task-list and task-detail pages and reports whether Cloud Sync is configured,
  whether automatic sync is enabled, the latest run state, last success, and
  failure details.
- **Automatic sync can be disabled without disabling Cloud Sync.**
  `trace config set auto-sync false` suppresses implicit sync triggers while
  keeping explicit `trace sync` available. Unsetting the key restores the
  default-on policy.

### CLI improvements

- **Version discovery is standard.** `trace --version`, `trace -v`, and
  `trace version` report the installed CLI version.
- **Terminal help is designed for humans.** Bare `trace` and `trace --help`
  show an indented, workflow-oriented view with subtle TTY-only color. Piped
  output remains exhaustive and plain, and `NO_COLOR`/`TERM=dumb` are honored.
- **Older CLIs can update through newer registries.** `trace update` reads only
  the stable registry envelope needed to upgrade, so a target type introduced
  by a newer CLI cannot block the update path. Setup and registry mutations
  retain strict validation.

### Reliability

- **The complete Cloud Sync flow is covered end to end.** Acceptance tests prove
  every implicit trigger reaches the transport under the default policy, manual
  mode stays silent until `trace sync`, and a task can move between two machine
  stores through push and pull.
- **Browser and terminal authentication share one service.** GitHub and Google
  browser login, existing-key validation, replacement-key confirmation, logout,
  and the terminal `login`/`logout`/`whoami` commands now exercise the same
  underlying authentication flow.

## 0.16.0

Trace now ships as one globally installed CLI that owns its agent integrations.
The npm package contains the board and the canonical skills, so installation,
setup, and updates all follow one managed path.

### Highlights

- **One CLI-first install for every supported agent.** Install
  `@arielbk/trace` globally, then run `trace setup` to wire Trace into Claude
  Code, Codex, and Cursor. The published tarball now includes the README and all
  six canonical skills alongside the CLI and board.
- **Interactive setup discovers every target.** Bare `trace setup` inventories
  installed and previously registered agent roots, presents a preselected
  checklist grouped by tool, previews the exact plan, and confirms before
  writing. Explicit `--tool`, `--target`, and `--yes` paths remain deterministic
  for scripts and custom configurations.
- **Managed updates keep integrations aligned.** `trace update` reinstalls the
  latest package with the detected package manager and reconciles every
  registered target. The CLI also warns when installed integrations are stale.
- **Migration and removal are guarded.** Setup detects legacy plugin entries,
  pinned hooks, collisions, unsupported paths, and ambiguous selections without
  blocking healthy targets. Writes are atomic, and `trace setup --remove`
  removes only Trace-owned artifacts and metadata.

### Improvements

- **Setup feedback is clearer.** Target labels, skipped-target summaries,
  per-target remediation, and non-interactive behavior now make it explicit
  which integrations will change and which need attention.
- **The integration lifecycle is covered end to end.** New distribution,
  inventory, prompt, guardrail, reconciliation, removal, update, and packed
  tarball smoke tests exercise the same artifacts users install.

## 0.15.1

Sync-fidelity fixes for cloud sync between machines. All three are
client-side; task rows round-trip through the sync server unchanged, so no
server changes are involved.

### Fixes

- **Pulled docs keep their real modified times.** Doc manifest entries now
  carry the source machine's file mtime (end-to-end encrypted alongside the
  file content), and pulling restores it — so the board's "document last
  modified" and task ordering reflect when a doc was actually edited, not
  when it was synced. Manifests from older clients still apply cleanly.
- **Pins propagate between machines.** Pinning or unpinning a task now bumps
  the row's last-write-wins clock and rides the sync payload, so a pin made
  on one machine shows up on the other. Rows from older clients merge as
  unpinned.
- **Pulled tasks join existing projects by git identity.** Task rows now
  carry their project's git fingerprint (remote URL and root commit), and
  merging resolves projects by fingerprint before falling back to path
  matching — a task pushed from `~/a/repo` on one machine lands under the
  existing project for the same repo cloned at `~/b/repo` on another,
  instead of minting a duplicate project.
- **Plugin skills and hooks correctly pin the published CLI again.** The
  0.14.0 release accidentally shipped skill/hook templates pointing at a
  local development build path instead of `npx @arielbk/trace@<version>`;
  the pins are restored and stamped to 0.15.1.

### Improvements

- **The board syncs more eagerly, shrinking the divergence window.** While
  `trace serve` is running, the board now syncs shortly after board
  mutations (pin, archive, checkbox…), on mount and window focus, and on a
  periodic timer while left open — so acting on a freshly-focused board
  starts from up-to-date rows instead of waiting for the next manual sync.
  Triggers no-op when logged out and are throttled server-side.
