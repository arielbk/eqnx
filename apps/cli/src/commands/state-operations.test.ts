import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  openTraceStore,
  readProseStamp,
  resolveTaskDocsDir,
} from "@trace/core";
import { expect, test } from "vitest";
import { taskCreateOperation } from "./task-operations.ts";
import {
  stateCheckOperation,
  stateReflectOperation,
} from "./state-operations.ts";
import { CURRENT_STATE_WORD_LIMIT } from "./state-length.ts";
import type { Env } from "./seam.ts";

function withoutSessionEnv(env: Env): Env {
  const cleaned = { ...env };
  delete cleaned.CLAUDE_CODE_SESSION_ID;
  delete cleaned.CLAUDE_SESSION_ID;
  delete cleaned.session_id;
  delete cleaned.CODEX_THREAD_ID;
  delete cleaned.CURSOR_CONVERSATION_ID;
  return cleaned;
}

function withTempContext(
  run: (ctx: { env: Env; cwd: string; stdin: string }) => void,
): void {
  const dir = mkdtempSync(join(tmpdir(), "trace-state-ops-"));
  const env = withoutSessionEnv({
    ...process.env,
    TRACE_DB: join(dir, "trace.sqlite"),
  });
  try {
    run({ env, cwd: dir, stdin: "" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Register a native doc under the task's docs dir without rendering state.md,
// reproducing the "native doc present, state.md absent" precondition.
function seedNativeDoc(
  ctx: { env: Env },
  slug: string,
  fileName: string,
  body: string,
): string {
  const databasePath = ctx.env.TRACE_DB as string;
  const store = openTraceStore(databasePath);
  try {
    const task = store.getTaskByRef(slug);
    if (!task) throw new Error(`task not found: ${slug}`);
    const docsDir = resolveTaskDocsDir(databasePath, task.slug);
    mkdirSync(docsDir, { recursive: true });
    const docPath = join(docsDir, fileName);
    writeFileSync(docPath, body);
    store.addTaskDoc(task.id, docPath, { description: "The spec" });
    return join(docsDir, "state.md");
  } finally {
    store.close();
  }
}

// Bind a Claude session to the task and surface that session id on the env, so
// `state check` resolves an explicit binding (the prose-pass gate).
function bindSession(ctx: { env: Env }, slug: string, sessionId: string): void {
  const databasePath = ctx.env.TRACE_DB as string;
  const store = openTraceStore(databasePath);
  try {
    const task = store.getTaskByRef(slug);
    if (!task) throw new Error(`task not found: ${slug}`);
    store.registerSession({
      id: sessionId,
      transcriptPath: `claude:${sessionId}`,
      tool: "claude",
    });
    store.assignSession(sessionId, task.id);
  } finally {
    store.close();
  }
  ctx.env.CLAUDE_CODE_SESSION_ID = sessionId;
}

test("state check creates state.md with the rendered footer for a task with a native doc", () => {
  withTempContext((ctx) => {
    const slug = taskCreateOperation(["Checkout flow"], ctx).stdout.trim();
    const statePath = seedNativeDoc(ctx, slug, "spec.md", "Spec body, no heading.\n");
    expect(existsSync(statePath)).toBe(false);

    const result = stateCheckOperation([slug], ctx);

    expect(result.exitCode).toBe(0);
    const verdict = JSON.parse(result.stdout);
    expect(verdict.stateExists).toBe(true);
    expect(verdict.statePath).toBe(statePath);

    const written = readFileSync(statePath, "utf8");
    expect(written).toContain("# Checkout flow");
    expect(written).toContain("- [spec.md](spec.md) — The spec");
  });
});

test("state check is a byte-identical no-op on a second run", () => {
  withTempContext((ctx) => {
    const slug = taskCreateOperation(["Checkout flow"], ctx).stdout.trim();
    const statePath = seedNativeDoc(ctx, slug, "spec.md", "# Spec\n");

    stateCheckOperation([slug], ctx);
    const first = readFileSync(statePath, "utf8");
    const past = new Date("2020-01-01T00:00:00Z");
    utimesSync(statePath, past, past);
    const beforeMtime = statSync(statePath).mtimeMs;

    stateCheckOperation([slug], ctx);

    expect(readFileSync(statePath, "utf8")).toBe(first);
    expect(statSync(statePath).mtimeMs).toBe(beforeMtime);
  });
});

test("state check abstains from needsProsePass when the session has no explicit binding", () => {
  withTempContext((ctx) => {
    const slug = taskCreateOperation(["Checkout flow"], ctx).stdout.trim();
    seedNativeDoc(ctx, slug, "spec.md", "Spec body, no heading.\n");

    const verdict = JSON.parse(stateCheckOperation([slug], ctx).stdout);

    expect(verdict.needsProsePass).toBeUndefined();
    // The footer still reconciles even without a binding.
    expect(verdict.stateExists).toBe(true);
    // The fingerprint is always reported.
    expect(typeof verdict.fingerprint).toBe("string");
    expect(verdict.fingerprint.length).toBeGreaterThan(0);
  });
});

test("state check seeds: needsProsePass with mode=seed when bound and no prose body", () => {
  withTempContext((ctx) => {
    const slug = taskCreateOperation(["Checkout flow"], ctx).stdout.trim();
    seedNativeDoc(ctx, slug, "spec.md", "Spec body, no heading.\n");
    bindSession(ctx, slug, "session-seed");

    const verdict = JSON.parse(stateCheckOperation([slug], ctx).stdout);

    expect(verdict.needsProsePass).toBe(true);
    expect(verdict.mode).toBe("seed");
    expect(verdict.reason).toContain("eqnx state reflect");
    expect(verdict.changedDocs).toContain("spec.md");
  });
});

test("state check drifts: mode=refresh when bound, prose present, but marker absent", () => {
  withTempContext((ctx) => {
    const slug = taskCreateOperation(["Checkout flow"], ctx).stdout.trim();
    const statePath = seedNativeDoc(ctx, slug, "spec.md", "Spec body.\n");
    bindSession(ctx, slug, "session-refresh");

    // First check seeds the footer; then a human writes prose above it.
    stateCheckOperation([slug], ctx);
    const seeded = readFileSync(statePath, "utf8");
    writeFileSync(
      statePath,
      seeded.replace("# Checkout flow\n", "# Checkout flow\n\n## Summary\n\nDid the thing.\n"),
    );

    const verdict = JSON.parse(stateCheckOperation([slug], ctx).stdout);

    expect(verdict.needsProsePass).toBe(true);
    expect(verdict.mode).toBe("refresh");
    // Refresh is advisory — the agent judges whether the drift warrants a
    // pass — but still names the reflect command that stamps the marker.
    expect(verdict.reason).toContain("Use your judgment");
    expect(verdict.reason).toContain(`eqnx state reflect ${slug}`);
  });
});

test("state check is a no-op verdict when the marker matches the current fingerprint", () => {
  withTempContext((ctx) => {
    const slug = taskCreateOperation(["Checkout flow"], ctx).stdout.trim();
    const statePath = seedNativeDoc(ctx, slug, "spec.md", "Spec body.\n");
    bindSession(ctx, slug, "session-clean");

    // Seed the footer, write prose, and stamp the current fingerprint marker.
    const firstVerdict = JSON.parse(stateCheckOperation([slug], ctx).stdout);
    const seeded = readFileSync(statePath, "utf8");
    const withProseAndMarker = seeded.replace(
      "# Checkout flow\n",
      `# Checkout flow\n\n## Summary\n\nDid the thing.\n\n<!-- trace:prose-fingerprint:${firstVerdict.fingerprint} -->\n`,
    );
    writeFileSync(statePath, withProseAndMarker);

    const verdict = JSON.parse(stateCheckOperation([slug], ctx).stdout);

    expect(verdict.needsProsePass).toBe(false);
  });
});

test("state reflect then check returns a no-op verdict (needsProsePass false)", () => {
  withTempContext((ctx) => {
    const slug = taskCreateOperation(["Checkout flow"], ctx).stdout.trim();
    const statePath = seedNativeDoc(ctx, slug, "spec.md", "Spec body.\n");
    bindSession(ctx, slug, "session-reflect");

    // Seed the footer, then a human writes prose above it.
    stateCheckOperation([slug], ctx);
    const seeded = readFileSync(statePath, "utf8");
    writeFileSync(
      statePath,
      seeded.replace("# Checkout flow\n", "# Checkout flow\n\n## Summary\n\nDid the thing.\n"),
    );

    stateReflectOperation([slug], ctx);

    const verdict = JSON.parse(stateCheckOperation([slug], ctx).stdout);
    expect(verdict.needsProsePass).toBe(false);
  });
});

test("state reflect preserves the prose and the docs-manifest fence", () => {
  withTempContext((ctx) => {
    const slug = taskCreateOperation(["Checkout flow"], ctx).stdout.trim();
    const statePath = seedNativeDoc(ctx, slug, "spec.md", "Spec body.\n");
    bindSession(ctx, slug, "session-preserve");

    stateCheckOperation([slug], ctx);
    const seeded = readFileSync(statePath, "utf8");
    writeFileSync(
      statePath,
      seeded.replace("# Checkout flow\n", "# Checkout flow\n\n## Summary\n\nDid the thing.\n"),
    );

    stateReflectOperation([slug], ctx);

    const written = readFileSync(statePath, "utf8");
    // Prose above the fence is preserved.
    expect(written).toContain("## Summary");
    expect(written).toContain("Did the thing.");
    // The docs-manifest fence is preserved.
    expect(written).toContain("<!-- trace:docs-manifest:start -->");
    expect(written).toContain("- [spec.md](spec.md) — The spec");
    // The prose marker is stamped above the fence.
    const markerIdx = written.indexOf("<!-- trace:prose-fingerprint:");
    const fenceIdx = written.indexOf("<!-- trace:docs-manifest:start -->");
    expect(markerIdx).toBeGreaterThan(-1);
    expect(markerIdx).toBeLessThan(fenceIdx);
  });
});

test("state reflect advances the marker even when prose text is unchanged", () => {
  withTempContext((ctx) => {
    const slug = taskCreateOperation(["Checkout flow"], ctx).stdout.trim();
    const databasePath = ctx.env.TRACE_DB as string;
    const docsDir = resolveTaskDocsDir(databasePath, slug);
    const statePath = seedNativeDoc(ctx, slug, "spec.md", "Spec body.\n");
    bindSession(ctx, slug, "session-advance");

    stateCheckOperation([slug], ctx);
    const seeded = readFileSync(statePath, "utf8");
    writeFileSync(
      statePath,
      seeded.replace("# Checkout flow\n", "# Checkout flow\n\n## Summary\n\nDid the thing.\n"),
    );

    stateReflectOperation([slug], ctx);
    const markerA = JSON.parse(stateReflectOperation([slug], ctx).stdout).fingerprint;

    // Change a doc on disk so the docs fingerprint moves; prose text is left alone.
    writeFileSync(join(docsDir, "spec.md"), "Spec body, revised.\n");

    const markerB = JSON.parse(stateReflectOperation([slug], ctx).stdout).fingerprint;
    expect(markerB).not.toBe(markerA);

    const written = readFileSync(statePath, "utf8");
    expect(written).toContain("## Summary");
    expect(written).toContain(`trace:prose-fingerprint:${markerB}:`);
  });
});

test("state reflect re-stamps the prose-write time on every run", () => {
  withTempContext((ctx) => {
    const slug = taskCreateOperation(["Checkout flow"], ctx).stdout.trim();
    const statePath = seedNativeDoc(ctx, slug, "spec.md", "Spec body.\n");
    bindSession(ctx, slug, "session-idempotent");

    stateCheckOperation([slug], ctx);
    const seeded = readFileSync(statePath, "utf8");
    writeFileSync(
      statePath,
      seeded.replace("# Checkout flow\n", "# Checkout flow\n\n## Summary\n\nDid the thing.\n"),
    );

    stateReflectOperation([slug], ctx);
    const first = readProseStamp(readFileSync(statePath, "utf8"));

    stateReflectOperation([slug], ctx);
    const second = readProseStamp(readFileSync(statePath, "utf8"));

    // Reflect is the "the prose was just written" seam and is never called
    // speculatively, so it records a fresh time rather than staying a no-op.
    // The fingerprint — what drift compares — is unchanged.
    expect(second?.fingerprint).toBe(first?.fingerprint);
    expect(second?.writtenAt).toBeDefined();
    expect(
      Date.parse(second?.writtenAt as string),
    ).toBeGreaterThanOrEqual(Date.parse(first?.writtenAt as string));
  });
});

function words(count: number, word = "word"): string {
  return Array.from({ length: count }, () => word).join(" ");
}

// A bound task whose prose is written and stamped, so nothing has drifted and
// only the section's length can ask for a rewrite.
function withReflectedState(
  run: (input: {
    ctx: { env: Env; cwd: string; stdin: string };
    slug: string;
    statePath: string;
    write: (body: string) => void;
    check: () => Record<string, unknown>;
  }) => void,
): void {
  withTempContext((ctx) => {
    const slug = taskCreateOperation(["Checkout flow"], ctx).stdout.trim();
    const statePath = seedNativeDoc(ctx, slug, "spec.md", "Spec body.\n");
    bindSession(ctx, slug, "session-length");
    const write = (body: string) => {
      writeFileSync(statePath, `# Checkout flow\n\n${body}\n`);
      stateReflectOperation([slug], ctx);
    };
    const check = () => {
      const result = stateCheckOperation([slug], ctx);
      expect(result.exitCode).toBe(0);
      return JSON.parse(result.stdout) as Record<string, unknown>;
    };
    run({ ctx, slug, statePath, write, check });
  });
}

test.each([
  ["under", CURRENT_STATE_WORD_LIMIT - 1],
  ["at", CURRENT_STATE_WORD_LIMIT],
])(
  "state check accepts a Current state section %s the limit",
  (_name, count) => {
    withReflectedState(({ write, check }) => {
      // The section comes last, so the stamp and docs footer sit right below it.
      write(`## Current state\n\n${words(count)}`);

      const verdict = check();

      expect(verdict.currentStateWords).toBe(count);
      expect(verdict.needsCondense).toBeUndefined();
      expect(verdict.reason).toBeUndefined();
    });
  },
);

test("state check asks for a rewrite when Current state is over the limit", () => {
  withReflectedState(({ slug, write, check }) => {
    const count = CURRENT_STATE_WORD_LIMIT + 1;
    write(`## Current state\n\n${words(count)}\n\n## Next step\n\nShip it.`);

    const verdict = check();

    expect(verdict.currentStateWords).toBe(count);
    expect(verdict.needsCondense).toBe(true);
    // Length is not drift: the docs and the prose still agree.
    expect(verdict.needsProsePass).toBe(false);
    expect(verdict.reason).toContain(`${count} words`);
    expect(verdict.reason).toContain(`${CURRENT_STATE_WORD_LIMIT}-word limit`);
    expect(verdict.reason).toContain("`eqnx-state` skill");
    expect(verdict.reason).toContain("task doc");
    expect(verdict.reason).toContain(`eqnx state reflect ${slug}`);
    expect(verdict.reason).not.toContain("docs also changed");
  });
});

test("state check does not count long text outside Current state", () => {
  withReflectedState(({ write, check }) => {
    const long = words(CURRENT_STATE_WORD_LIMIT * 2);
    write(
      `${long}\n\n## Decisions made\n\n${long}\n\n## Current state\n\nAll good here.\n\n## Next step\n\n${long}`,
    );

    const verdict = check();

    expect(verdict.currentStateWords).toBe(3);
    expect(verdict.needsCondense).toBeUndefined();
  });
});

test("state check ignores length when there is no Current state section", () => {
  withReflectedState(({ write, check }) => {
    write(words(CURRENT_STATE_WORD_LIMIT * 2));

    const verdict = check();

    expect(verdict.currentStateWords).toBeUndefined();
    expect(verdict.needsCondense).toBeUndefined();
  });
});

test("state check measures a CRLF file, and new line endings alone do not ask again", () => {
  withReflectedState(({ statePath, write, check }) => {
    const count = CURRENT_STATE_WORD_LIMIT + 1;
    write(`## Current state\n\n${words(count)}\n\n## Next step\n\nShip it.`);
    const unix = readFileSync(statePath, "utf8");
    writeFileSync(statePath, unix.replaceAll("\n", "\r\n"));

    expect(check()).toMatchObject({
      currentStateWords: count,
      needsCondense: true,
    });

    writeFileSync(statePath, unix);
    expect(check().needsCondense).toBeUndefined();
  });
});

test("state check combines drift and length into one message", () => {
  withReflectedState(({ slug, statePath, write, check }) => {
    write(`## Current state\n\n${words(CURRENT_STATE_WORD_LIMIT + 1)}`);
    writeFileSync(join(statePath, "..", "spec.md"), "Spec body, revised.\n");

    const verdict = check();

    expect(verdict).toMatchObject({
      needsProsePass: true,
      mode: "refresh",
      needsCondense: true,
    });
    const reason = verdict.reason as string;
    expect(reason).toContain(`${CURRENT_STATE_WORD_LIMIT}-word limit`);
    expect(reason).toContain("docs also changed");
    expect(reason.split(`eqnx state reflect ${slug}`)).toHaveLength(2);

    // The length part was said once; the drift nudge carries on as before.
    const next = check();
    expect(next.needsCondense).toBeUndefined();
    expect(next.needsProsePass).toBe(true);
    expect(next.reason).toContain("Use your judgment");
  });
});

test("state check asks about the same Current state text only once", () => {
  withReflectedState(({ write, check }) => {
    const section = `## Current state\n\n${words(CURRENT_STATE_WORD_LIMIT + 1)}`;
    write(section);
    expect(check().needsCondense).toBe(true);

    // Still measured, no longer asked for — even when another section changes.
    const repeat = check();
    expect(repeat.currentStateWords).toBe(CURRENT_STATE_WORD_LIMIT + 1);
    expect(repeat.needsCondense).toBeUndefined();
    write(`${section}\n\n## Next step\n\nShip it.`);
    expect(check().needsCondense).toBeUndefined();

    write(`${section} more`);
    expect(check().needsCondense).toBe(true);
  });
});

test("state check stays quiet about length when it cannot remember having asked", () => {
  withReflectedState(({ ctx, write, check }) => {
    write(`## Current state\n\n${words(CURRENT_STATE_WORD_LIMIT + 1)}`);
    // A directory in the record's place makes every write fail.
    mkdirSync(join(ctx.cwd, "state-length.json"));

    expect(check().needsCondense).toBeUndefined();
  });
});

test("an unbound state check neither asks about length nor uses up the reminder", () => {
  withReflectedState(({ ctx, slug, write, check }) => {
    write(`## Current state\n\n${words(CURRENT_STATE_WORD_LIMIT + 1)}`);
    const unbound = JSON.parse(
      stateCheckOperation([slug], { ...ctx, env: withoutSessionEnv(ctx.env) })
        .stdout,
    );
    expect(unbound.needsCondense).toBeUndefined();
    expect(unbound.reason).toBeUndefined();

    expect(check().needsCondense).toBe(true);
  });
});

test("state check measures a task whose only doc is state.md", () => {
  withTempContext((ctx) => {
    const slug = taskCreateOperation(["Checkout flow"], ctx).stdout.trim();
    bindSession(ctx, slug, "session-state-only");
    const docsDir = resolveTaskDocsDir(ctx.env.TRACE_DB as string, slug);
    mkdirSync(docsDir, { recursive: true });
    writeFileSync(
      join(docsDir, "state.md"),
      `# Checkout flow\n\n## Current state\n\n${words(CURRENT_STATE_WORD_LIMIT + 1)}\n`,
    );

    const verdict = JSON.parse(stateCheckOperation([slug], ctx).stdout);

    expect(verdict.needsCondense).toBe(true);
    expect(verdict.needsProsePass).toBeUndefined();
  });
});
