<h1 align="center">EQNX</h1>

<p align="center">
  <strong>Pick up any task exactly where you left off, in any agent, days later, without re-explaining it.</strong>
</p>

<p align="center">
  <img alt="Claude Code" src="https://img.shields.io/badge/Claude_Code-D97757?logo=anthropic&logoColor=white">
  <img alt="Codex" src="https://img.shields.io/badge/Codex-000000">
  <img alt="Cursor" src="https://img.shields.io/badge/Cursor-000000?logo=cursor&logoColor=white">
  <img alt="GitHub Copilot CLI" src="https://img.shields.io/badge/GitHub_Copilot_CLI-000000?logo=github&logoColor=white">
</p>

You work something out with an agent, build up a head full of context, and the
session ends. Days later you (or a fresh agent with an empty memory) reconstruct
all of it from scrollback and guesswork. The mistake is treating the **session**
as the thing that ties your work together. It isn't: sessions are throwaway, the
**task** is the thread.

EQNX makes that the default. It records each agent session against a task, gives
you a known place to drop plans and decision docs, and lets a brand-new session
reload the whole thread with one sentence:

> Re-enter the checkout flow.

The agent gets back the task, its docs, a distilled summary of where you left off,
and pointers to prior sessions. No pasting transcripts, no "remind me what we
decided." It's cheaper, too: re-entering a short summary spends a fraction of the
tokens you'd burn making a fresh agent re-derive everything from scrollback. And
EQNX doesn't care which agent you use, so a task you start in one session you can
re-enter in another, even a different agent, all in the same store underneath.

## Setup

Install the CLI globally, then run setup once to wire up the agent tools you use.
The CLI, skills, and hooks are all managed by one persistent install — no plugin
marketplace, no per-repo config, no pinned `npx` commands.

### Install

```sh
npm install -g @eqnx/cli
# or
pnpm add -g @eqnx/cli
# or
bun install -g @eqnx/cli
```

You can run one-off commands with `npx @eqnx/cli --help`. Setup requires the
persistent installation above because agent hooks and the login service must
keep working after npm clears its temporary cache.

### Wire up your agents

```sh
eqnx setup
```

Running `eqnx setup` with no flags auto-detects installed Claude Code, Codex,
and Cursor roots — plus anything already in the EQNX registry — and opens an
interactive checklist grouped by tool. Every target is **preselected**, so
pressing enter sets up everything EQNX found. Space toggles a target, enter
submits, and escape cancels without writing anything.

EQNX then prints the plan for exactly what you selected and asks you to
confirm before touching a single file. A tool whose configuration needs
attention first — a leftover plugin entry, say — is listed with exact
remediation guidance while the healthy ones still install.

Outside a terminal (a pipe, a CI job, a script) there is nobody to answer the
picker, so bare `eqnx setup` prints the plan and exits without writing.

```sh
eqnx setup --yes
```

Applies to every detected and registered target without prompting — the
scriptable equivalent of accepting the whole checklist.

You can run `eqnx setup` at any time to add new tools or reconcile existing
installs. It is idempotent: re-running it changes nothing when everything is
already current.

<details>
<summary>What this does</summary>

`eqnx setup` copies the six canonical EQNX skills (`eqnx`, `eqnx-reenter`,
`eqnx-recall`, `eqnx-state`, `eqnx-doc-placement`, `eqnx-board`) into each
agent's user-level skills directory, registers Claude Code's `SessionStart`,
`SubagentStop`, and `Stop` hooks with the CLI's absolute path so hooks survive
across updates, and records each installed target in `~/.trace/integrations.json`
so `eqnx update` can reconcile them later.

</details>

### Open the board

```sh
eqnx board
```

`eqnx setup` also installs a small background connection that starts at login
and serves the board from your own machine, so opening it is never "first,
start a server". `eqnx board` opens `https://app.eqnx.ai` against that connection
(`eqnx board --local` opens the bundled board). Custom hosting can override
the exact allowed origin with `TRACE_WEB_ORIGIN`. A browser is let in
one at a time by running the pairing command shown on the hosted page; that
same page then connects automatically. A browser is shut out again with
`eqnx connection revoke`; `eqnx connection status` says what is holding the
connection when a board will not load. The managed connection is macOS-only —
elsewhere, run `eqnx serve` to serve a board in the foreground.

See [docs/local-connection.md](docs/local-connection.md) for the whole
lifecycle: pairing, reboots, second browsers, revocation, upgrades, uninstall,
and what to run when something is wrong.

### Update

```sh
eqnx update
```

Resolves the latest published version, reinstalls via your package manager, then
runs `eqnx setup` for each registered agent to reconcile skills and hooks. In a
terminal it shows the version it would move to and asks before applying, so one
command is enough; `eqnx update --yes` skips the question, and without a
terminal it prints the plan and exits. Update is not selective and never opens the picker: it reconciles every target
in `~/.trace/integrations.json`, so an install you chose once stays current
without you re-choosing it. Use `eqnx setup` when you want to change *which*
targets EQNX manages.

### Target a specific tool or path

```sh
eqnx setup --tool codex
eqnx setup --tool cursor
eqnx setup --tool copilot
eqnx setup --tool claude --target claude=/path/to/custom/config
```

Naming targets explicitly skips the picker — you have already made the choice
it would ask for.

### Show the current task in Claude Code

EQNX can show the task a session is bound to at the right of Claude Code's
footer: `EQNX · Checkout flow`, linked to the task on your board, or
`EQNX · unbound`. `EQNX` is green while a task is bound. It is off by default. Say yes when `eqnx setup` asks, or:

```sh
eqnx setup --tool claude --label --yes      # add it
eqnx setup --tool claude --no-label --yes   # take it out
```

It is a Claude Code mod, so it needs a version of Claude Code that supports
them. `eqnx update` keeps it current. Start a new session to see it.

### Remove

```sh
eqnx setup --remove
```

Removes only EQNX-owned skills, hooks, and metadata. Unrelated agent
configuration is never touched. Like the other flags, `--remove` skips the
picker and runs deterministically.

### Migrating from the old plugin install

If you previously installed EQNX via the Claude Code plugin marketplace or
`codex plugin`, run:

```sh
eqnx setup
```

EQNX lists every detected tool in the picker and, wherever it finds a legacy
plugin entry or a pinned `npx` hook, prints exact remediation guidance in place
of a plan for that target. Follow the instructions (typically: remove the old
plugin), then re-run setup and your configuration will be on the CLI-first path.

Use the bare command while migrating. Targeting one tool explicitly
(`eqnx setup --tool claude`) previews the plan it *intends* to apply and only
reports a legacy config once you add `--yes`.

### Copilot CLI

Copilot installs through the same path as every other host — the picker lists it
whenever `~/.copilot` exists, or name it directly:

```sh
eqnx setup --tool copilot
```

<details>
<summary>What this does</summary>

Alongside the skills, setup writes an EQNX-owned hooks file to
`~/.copilot/hooks/trace.json` (honoring `COPILOT_HOME`). It registers the
session at `sessionStart`, prompts the agent to consult EQNX and bind or
re-enter work, and checks the bound task's `state.md` at `agentStop`. EQNX
identifies the live session through Copilot's lock files, so run EQNX commands
from within the Copilot session.

> Copilot records an **output-only token** total in its transcript. The board
> does not show Copilot input or cache-token totals.

</details>

## How it works

It's a loop:

1. **Say what you're working on.** "We're working on the checkout flow." EQNX
   binds the session to a task (creating it if needed) and tells you where the
   task's docs live.
2. **Drop docs where re-entry can find them.** Any spec, plan, or note you write
   into that task's docs directory is associated with the task automatically.
3. **Wrap up — or don't.** When you're done for the session, EQNX distills it
   into the task's living state file, so the next agent reads a summary, not a
   transcript. And if you never wrap up, the state file keeps itself honest: on
   Claude a `Stop` hook has the still-warm agent write it the moment the docs
   move ahead of it, and on agents without a live hook the next re-entry
   detects the drift and repairs it before continuing.
4. **Come back and re-enter.** In a fresh session (tomorrow, next week, a clean
   `/clear`, or a different agent entirely) name the task. The agent reloads the
   state file, the docs, and only if needed the tail of the last session, then
   keeps going.

If you ever start real work in a session that _isn't_ tracked, EQNX notices and
offers to bind it, so you don't have to remember to.

### Cloud sync

Sign in with `eqnx login` to keep your tasks and their docs the same on every
machine you sign in on. Without an account EQNX stays local and sends nothing.

Docs are sent over HTTPS and stored so that EQNX Cloud can read them, which is
what lets it show and edit them for you elsewhere. Do not put anything in a
task's docs that you would not want the service to hold. Conversations and
transcripts never sync, and neither does a doc over 1 MiB.

EQNX syncs on its own: a session takes in changes as it starts, and what you or
your agent changed goes up when a turn ends or a command finishes. Offline, work
carries on as usual and syncs later. `eqnx sync` does it now and reports
anything that could not sync. To sync only when you ask:

```sh
eqnx config set auto-sync false
```

If a doc changed in two places at once, your local file is left alone and the
cloud version is saved beside it, for example as
`spec.eqnx-cloud-conflict.md`. Your agent is told about it when it picks up the
task. Combine the two, then delete the conflict file: the doc starts syncing
again with your version on top. If the doc was removed elsewhere while you were
editing it, the conflict file says so instead.

### Kept conversations

Agents delete old transcripts (Claude Code does after 30 days by default), so
EQNX keeps its own copy of the conversation in each session bound to a task, and
re-entry reads that when the original is gone. The copy holds only what you and
the agent wrote, not tool calls or their output. It lives in
`~/.trace/transcripts/`, never syncs, and stays until you delete it.

To stop keeping conversations:

```sh
eqnx config set keep-conversations false
```

Conversations already kept stay where they are until you delete them.

## What it looks like

Open a task and the first thing you see is where you left off: a short summary,
the decisions you made, the next step, and any open questions. This is exactly
what a fresh session reloads on re-entry, so you start from a briefing instead of
a blank prompt.

![A task detail view leading with a "Where you left off" panel above the task's token totals](docs/screenshots/task-context.png)

Below it sits one timeline that doesn't care which tool did the work. Claude,
Codex, Cursor, and Copilot sessions all appear alongside the docs written along
the way.

![The same task's activity timeline: a Claude session with a nested code-reviewer sub-agent, a Codex session, and docs on one spine](docs/screenshots/task-detail.png)

## The skills

EQNX is a **store**; the **skills** are the behaviour. EQNX records sessions
against tasks and surfaces the right context back on re-entry. That's its whole
job: _remember, and hand back._ Everything else (scoping, spec-writing, distilling
a session into a handoff) lives in skills, which are separate, swappable, and
yours to keep or replace.

| Skill                   | Fires when you…                                       | What it does                                                                                                 |
| ----------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| **eqnx**                | say you're working on / scoping / defining something  | binds the session to a task (creating it if absent); nudges you when an untracked session is doing real work |
| **eqnx-reenter**        | name a task by its exact slug or title                | reloads that task's full context from its re-entry manifest                                                  |
| **eqnx-recall**         | gesture vaguely at past work ("that archiving thing") | figures out _which_ task you mean, then re-enters it                                                         |
| **eqnx-state**          | wrap up, hand off, or EQNX reports state drift       | distills the session into the task's living `state.md`; also runs when EQNX detects the docs moved ahead    |
| **eqnx-doc-placement**  | write a spec, PRD, plan, or note                      | lands the file in the current task's docs directory                                                          |
| **eqnx-board**          | ask to open the board                                 | starts the local web UI for browsing tasks                                                                   |

## Status

Same-tool re-entry (work in an agent, clear, re-enter, keep going) is the core
loop and works today. Cross-tool re-entry rides the shared manifest: a task
worked in one agent can be re-entered from another. The agents supported right
now are **Claude Code**, **Codex**, **Cursor** (both the GUI and the
`cursor-agent` CLI; macOS, pull-time capture, no live hook yet), and **GitHub
Copilot CLI** (macOS, Linux, and Windows; live hooks; output-only token totals).
More are a matter of adding adapters.

<details>
<summary>Why "meta-harness"?</summary>

There's a name for the layer this lives in: a _meta-harness_, the layer above the
harness itself, a harness of harnesses. Each coding agent (Claude Code, Codex, and
the rest) is a silo, with its own context and its own runtime, none of it carrying
over when you switch tools or start a new session. A meta-harness lifts your work
out of that silo. (The term comes from Databricks'
[Omnigent](https://www.databricks.com/blog/introducing-omnigent-meta-harness-combine-control-and-share-your-agents):
Omnigent is a meta-harness for the _session_, the agents running right now; EQNX
is a meta-harness for the _task_, the same work carried across sessions, tools, and
days.)

</details>

---

Working on EQNX itself, or wiring it into your own tooling? See
[CONTRIBUTING.md](./CONTRIBUTING.md) for what's underneath, registering spawned
children, development, and releasing.

## Repository identity and development

The client repository is [arielbk/eqnx](https://github.com/arielbk/eqnx).
The published package is `@eqnx/cli` and the command is `eqnx`. Internal
`@trace/*` packages, `~/.trace`, `TRACE_*` overrides and integration identifiers
remain compatible with existing installs.
The local checkout directory does not need to be renamed.

See [the release checklist](docs/releasing.md) for validation and publication.
