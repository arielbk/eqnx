import { expect, mock, test } from "claude-code/testing";

const FOOTER = {
  plugin: "eqnx-label",
  component: "SessionMode",
  surface: "terminal",
  props: { modes: [] },
} as const;

const URL = "https://board.test/task/checkout";

function bound(title: string, url?: string) {
  return { kind: "bound", task: { title, slug: "checkout", url } };
}

type Answers = { stdout: string; exitCode?: number; sessionId?: string };

const START = { cwd: "/project", surface: "terminal", isInteractive: true } as const;

/** Stands in for the engine and for what the EQNX CLI prints. */
function engine(on: any, answers: Answers) {
  on("session.id", () => ({ value: answers.sessionId ?? "session-1" }));
  on("session.cwd", () => ({ value: "/project" }));
  on("process.run", () => ({
    value: { exitCode: answers.exitCode ?? 0, stdout: answers.stdout, stderr: "" },
  }));
  on("session.start", (_: any, e: any) => ({ cwd: e.cwd }));
  on("session.end", (_: any, e: any) => ({ sessionId: e.sessionId }));
  on("turn.complete", () => ({ text: "" }));
}

test("a bound session shows its task, linked to the board", async ($, on) => {
  engine(on, { stdout: JSON.stringify(bound("Checkout flow", URL)) });
  await $.session.start(START);

  const ui = await $.ui.mount(FOOTER);
  expect(await ui.find({ type: "Text", text: /^EQNX · / })).toBeDefined();
  const link = await ui.find({ type: "Link" });
  expect(link?.text).toContain("Checkout flow");
  expect(link?.props.href).toBe(URL);
  await ui.unmount();
});

test("an older CLI without a url still shows the title", async ($, on) => {
  engine(on, { stdout: JSON.stringify(bound("Checkout flow")) });
  await $.session.start(START);

  const ui = await $.ui.mount(FOOTER);
  expect((await ui.find({ type: "Text" }))?.text).toBe("EQNX · Checkout flow");
  expect(await ui.find({ type: "Link" })).toBeUndefined();
  await ui.unmount();
});

test("EQNX is green only while a task is bound", async ($, on) => {
  const answers: Answers = { stdout: JSON.stringify(bound("Checkout flow")) };
  engine(on, answers);

  for (const [stdout, color] of [
    [answers.stdout, "success"],
    ['{"kind":"none"}', undefined],
  ] as const) {
    answers.stdout = stdout;
    await $.session.start(START);
    const ui = await $.ui.mount(FOOTER);
    expect((await ui.find({ type: "Text", text: /^EQNX$/ }))?.props.color).toBe(
      color,
    );
    await ui.unmount();
  }
});

test("a long title is cut at 40 characters", async ($, on) => {
  engine(on, { stdout: JSON.stringify(bound("a".repeat(60))) });
  await $.session.start(START);

  const ui = await $.ui.mount(FOOTER);
  expect((await ui.find({ type: "Text" }))?.text).toBe(
    `EQNX · ${"a".repeat(39)}…`,
  );
  await ui.unmount();
});

test("other projects and unbound sessions both say unbound", async ($, on) => {
  const answers: Answers = { stdout: '{"kind":"none"}' };
  engine(on, answers);

  for (const stdout of [
    '{"kind":"none"}',
    JSON.stringify({ ...bound("Checkout flow", URL), kind: "re-enter" }),
  ]) {
    answers.stdout = stdout;
    await $.session.start(START);
    const ui = await $.ui.mount(FOOTER);
    expect((await ui.find({ type: "Text" }))?.text).toBe("EQNX · unbound");
    await ui.unmount();
  }
});

test("binding during a turn shows up when the turn ends", async ($, on) => {
  const answers: Answers = { stdout: '{"kind":"none"}' };
  engine(on, answers);
  await $.session.start(START);
  answers.stdout = JSON.stringify(bound("Checkout flow"));
  await $.turn.complete({ reason: "answer", answer: "" } as any);

  const ui = await $.ui.mount(FOOTER);
  expect((await ui.find({ type: "Text" }))?.text).toBe("EQNX · Checkout flow");
  await ui.unmount();
});

test("/clear looks up the session that replaces this one", async ($, on) => {
  const clock = mock.clock(on);
  const answers: Answers = { stdout: JSON.stringify(bound("Checkout flow")) };
  engine(on, answers);
  await $.session.start(START);

  await $.session.end({
    reason: "clear",
    sessionId: "session-1",
    resume: { id: "session-1" },
  } as any);
  answers.sessionId = "session-2";
  answers.stdout = '{"kind":"none"}';
  await clock.advance(1000);

  const ui = await $.ui.mount(FOOTER);
  expect((await ui.find({ type: "Text" }))?.text).toBe("EQNX · unbound");
  await ui.unmount();
});

test("a broken CLI leaves the footer to Claude Code", async ($, on) => {
  engine(on, { stdout: "", exitCode: 2 });
  on("ui.render", ($: any, e: any) => {
    const { Text } = $.ui.resolve(e);
    return <Text>engine</Text>;
  });
  await $.session.start(START);

  const ui = await $.ui.mount(FOOTER);
  expect((await ui.find({ type: "Text" }))?.text).toBe("engine");
  await ui.unmount();
});

test("what else is in the slot stays", async ($, on) => {
  engine(on, { stdout: '{"kind":"none"}' });
  on("ui.render", ($: any, e: any) => {
    const { Text } = $.ui.resolve(e);
    return <Text>focus</Text>;
  });
  await $.session.start(START);

  const ui = await $.ui.mount({ ...FOOTER, props: { modes: ["focus"] } });
  expect(await ui.find({ type: "Text", text: /focus/ })).toBeDefined();
  expect(await ui.find({ type: "Text", text: /unbound/ })).toBeDefined();
  await ui.unmount();
});
