import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  describeLoginServiceRemoval,
  LOGIN_SERVICE_LABEL,
  removeLoginService,
} from "./login-service-removal.ts";
import {
  fakeLaunchd,
  installedCli,
  loginServicePath,
  writeLoginService,
} from "./login-service-fixtures.ts";

let home: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "eqnx-login-service-"));
});

afterEach(() => {
  rmSync(home, { recursive: true, force: true });
});

const remove = (launchd: ReturnType<typeof fakeLaunchd>, own: string[] = []) =>
  removeLoginService({ HOME: home }, own, launchd.dependencies);

test("a running service is stopped and its file deleted", () => {
  writeLoginService(home);
  const launchd = fakeLaunchd({ running: [installedCli] });

  expect(remove(launchd)).toEqual({ kind: "removed" });
  expect(existsSync(loginServicePath(home))).toBe(false);
  expect(launchd.isLoaded()).toBe(false);
  expect(remove(launchd)).toEqual({ kind: "absent" });
});

test.each([
  "/opt/homebrew/lib/node_modules/@eqnx/cli/dist/trace.js",
  "/Users/me/.nvm/versions/node/v24.0.0/lib/node_modules/@arielbk/trace/dist/trace.js",
  "/Users/me/Library/pnpm/global/5/.pnpm/@eqnx+cli@0.26.1/node_modules/@eqnx/cli/dist/trace.js",
])("%s is one of our programs", (cli) => {
  writeLoginService(home, cli);
  expect(remove(fakeLaunchd())).toEqual({ kind: "removed" });
});

test("a program this machine has registered as EQNX is ours wherever it is", () => {
  writeLoginService(home, "/custom/bin & more/eqnx");
  expect(remove(fakeLaunchd())).toMatchObject({ kind: "foreign" });
  expect(remove(fakeLaunchd(), ["/custom/bin & more/eqnx"])).toEqual({
    kind: "removed",
  });
});

test("a stopped service only has a file to delete", () => {
  writeLoginService(home);
  const launchd = fakeLaunchd();

  expect(remove(launchd)).toEqual({ kind: "removed" });
  expect(existsSync(loginServicePath(home))).toBe(false);
  expect(launchd.verbs()).toEqual(["print"]);
});

test("a service still running after its file was deleted is stopped", () => {
  const launchd = fakeLaunchd({ running: [installedCli] });

  expect(remove(launchd)).toEqual({ kind: "removed" });
  expect(launchd.isLoaded()).toBe(false);
});

test("nothing installed is nothing to do or say", () => {
  const launchd = fakeLaunchd();

  expect(remove(launchd)).toEqual({ kind: "absent" });
  expect(launchd.verbs()).toEqual(["print"]);
  expect(describeLoginServiceRemoval({ kind: "absent" })).toBe("");
});

test.each([
  ["another program", "/usr/local/bin/something-else"],
  ["a program with a similar name", "/x/node_modules/@eqnx/cli-tools/dist/trace.js"],
])("a file with our label that runs %s is left alone", (_, cli) => {
  writeLoginService(home, cli);
  const launchd = fakeLaunchd({ running: [cli] });

  expect(remove(launchd)).toMatchObject({ kind: "foreign" });
  expect(existsSync(loginServicePath(home))).toBe(true);
  expect(launchd.isLoaded()).toBe(true);
});

test.each([
  ["a different label", (plist: string) => plist.replace(LOGIN_SERVICE_LABEL, "com.example.other")],
  ["other arguments", (plist: string) => plist.replace("<string>run</string>", "<string>run</string><string>--more</string>")],
  ["no readable contents", () => "bplist00"],
])("our file name with %s is left alone", (_, change) => {
  writeLoginService(home, installedCli, change);
  const launchd = fakeLaunchd();

  expect(remove(launchd)).toMatchObject({ kind: "foreign" });
  expect(existsSync(loginServicePath(home))).toBe(true);
  expect(launchd.verbs()).not.toContain("bootout");
});

test("a loaded job that is not ours is not stopped", () => {
  const launchd = fakeLaunchd({ running: ["/usr/local/bin/something-else"] });

  expect(remove(launchd)).toMatchObject({ kind: "foreign" });
  expect(launchd.isLoaded()).toBe(true);
});

test("a job that stops by itself meanwhile counts as stopped", () => {
  writeLoginService(home);
  const launchd = fakeLaunchd({ running: [installedCli], vanishesOnStop: true });

  expect(remove(launchd)).toEqual({ kind: "removed" });
});

test("a service launchd will not stop is reported with the command to finish", () => {
  writeLoginService(home);
  const launchd = fakeLaunchd({ running: [installedCli], refusesToStop: true });

  const outcome = remove(launchd);

  expect(outcome.kind).toBe("failed");
  expect(existsSync(loginServicePath(home))).toBe(false);
  expect(describeLoginServiceRemoval(outcome)).toContain(
    `launchctl bootout gui/501/${LOGIN_SERVICE_LABEL}`,
  );
});

test("a file that cannot be read is reported, not thrown", () => {
  mkdirSync(loginServicePath(home), { recursive: true });

  expect(remove(fakeLaunchd())).toMatchObject({ kind: "failed" });
});

test("a machine without launchctl reports nothing it could not find", () => {
  writeLoginService(home);
  const result = removeLoginService({ HOME: home }, [], {
    platform: "darwin",
    launchctl: () => ({ status: null, stdout: "", stderr: "ENOENT" }),
  });

  expect(result).toEqual({ kind: "removed" });
});

test("the pairing credentials and service logs go too, and nothing else does", () => {
  const trace = join(home, ".trace");
  mkdirSync(join(trace, "logs"), { recursive: true });
  const names = ["connection.json", "bridge.json", "logs/connection.log", "logs/connection.error.log.1"];
  for (const name of [...names, "auth.json"]) writeFileSync(join(trace, name), "x");

  removeLoginService({ HOME: home }, [], { platform: "linux" });

  expect(readdirSync(trace)).toEqual(["auth.json"]);
});

test("another HOME never reaches this account's launchd", () => {
  writeLoginService(home);

  expect(
    removeLoginService({ HOME: home }, [], {
      platform: "darwin",
      accountHome: dirname(home),
    }),
  ).toEqual({ kind: "absent" });
  expect(existsSync(loginServicePath(home))).toBe(true);
});
