---
name: eqnx-board
description: Open the EQNX task board — the web UI for browsing tasks. Use only when the user asks to open the board, open the task board, view tasks in the browser, or start the EQNX web UI. Not for binding, re-entering, or recalling tasks (those are eqnx, eqnx-reenter, and eqnx-recall).
---

# EQNX board

Use this skill only when the user asks to **open the task board** — the web UI
for browsing EQNX tasks. Other intents belong elsewhere: binding or starting
work is `eqnx`, re-entering a named task is `eqnx-reenter`, and resolving a
vague reference is `eqnx-recall`.

**Open the board for the user yourself — never ask them to run a command.**

One command does all of it:

```sh
eqnx board
```

It prints the address it opened in the user's default browser. Read that address
off stdout, then tell the user the URL. What happens depends on whether this
machine is signed in, and the command decides:

- **Signed in**, it opens the cloud board at `https://app.eqnx.ai` and exits.
- **Signed out**, it runs a board on this machine and keeps running until it is
  stopped. Start it in the background so it does not block you, and tell the
  user it is up until you or they stop it.

If the user asks for the local board while signed in, run this. It also keeps
running, so start it in the background too:

```sh
eqnx board --local
```

If the user is done with a local board you started, stop it. Nothing else needs
stopping: EQNX keeps no server of its own running.
