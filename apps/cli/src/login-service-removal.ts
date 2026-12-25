import { spawnSync } from "node:child_process";
import { readFileSync, rmdirSync, rmSync } from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";

type Env = Record<string, string | undefined>;

/**
 * Earlier versions kept a local server running as a login service. This version
 * has none, so setup and update take an installed one away. Only launchd was
 * ever used, so there is nothing to look for on other systems.
 */
export const LOGIN_SERVICE_LABEL = "com.arielbk.trace.connection";

export type LaunchctlResult = {
  status: number | null;
  stdout: string;
  stderr: string;
};

export type LoginServiceDependencies = {
  platform?: NodeJS.Platform;
  /** Runs `launchctl`. Injectable so tests never touch real launchd. */
  launchctl?: (args: string[]) => LaunchctlResult;
  uid?: number;
  /** The login account's home. launchd's GUI domain belongs to that account,
   * so a run pointed at another HOME must not act on it. */
  accountHome?: string;
};

export type LoginServiceRemoval =
  | { kind: "absent" }
  | { kind: "removed" }
  /** Something uses our label but is not a program we installed. */
  | { kind: "foreign"; plistPath: string }
  | { kind: "failed"; reason: string };

/** launchctl's exit code for a job that is already being stopped. */
const STOP_IN_PROGRESS = 36;

/**
 * Stop and remove the login service, if it is ours. `ownCliPaths` are the
 * executables known to be EQNX on this machine, besides the package's own.
 * Never throws.
 */
export function removeLoginService(
  env: Env,
  ownCliPaths: readonly (string | undefined)[] = [],
  dependencies: LoginServiceDependencies = {},
): LoginServiceRemoval {
  const home = env.HOME;
  if (!home) return { kind: "absent" };
  removeLeftoverFiles(home);

  if ((dependencies.platform ?? process.platform) !== "darwin") {
    return { kind: "absent" };
  }
  if (!dependencies.launchctl && home !== accountHome(dependencies)) {
    return { kind: "absent" };
  }

  const launchctl = dependencies.launchctl ?? runLaunchctl;
  const uid = dependencies.uid ?? process.getuid?.() ?? 0;
  const target = `gui/${uid}/${LOGIN_SERVICE_LABEL}`;
  const plistPath = join(
    home,
    "Library",
    "LaunchAgents",
    `${LOGIN_SERVICE_LABEL}.plist`,
  );
  const isOurs = (args: string[] | null) => isOurProgram(args, ownCliPaths);

  let plist: string | null;
  try {
    plist = readFileSync(plistPath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      return { kind: "failed", reason: `Could not read ${plistPath}: ${message(error)}` };
    }
    plist = null;
  }
  if (plist !== null && !isOurs(plistArguments(plist))) {
    return { kind: "foreign", plistPath };
  }

  const loaded = launchctl(["print", target]);
  const isLoaded = loaded.status === 0;
  if (isLoaded && !isOurs(loadedArguments(loaded.stdout))) {
    return { kind: "foreign", plistPath };
  }
  if (plist === null && !isLoaded) return { kind: "absent" };

  const problems: string[] = [];
  // The file first: whatever happens next, the service stays gone at the next
  // login.
  if (plist !== null) {
    try {
      rmSync(plistPath);
    } catch (error) {
      problems.push(
        `Could not delete ${plistPath}: ${message(error)}\n  Delete that file to finish.`,
      );
    }
  }
  if (isLoaded) {
    const stopped = launchctl(["bootout", target]);
    // It may have stopped by itself between the two calls.
    const stillRunning =
      stopped.status !== 0 &&
      stopped.status !== STOP_IN_PROGRESS &&
      launchctl(["print", target]).status === 0;
    if (stillRunning) {
      problems.push(
        `launchd would not stop it: ${stopped.stderr.trim() || "no detail given"}\n` +
          `  Run this to finish: launchctl bootout ${target}`,
      );
    }
  }
  return problems.length > 0
    ? { kind: "failed", reason: problems.join("\n") }
    : { kind: "removed" };
}

/** What to tell the user, or an empty string when there is nothing to say. */
export function describeLoginServiceRemoval(outcome: LoginServiceRemoval): string {
  switch (outcome.kind) {
    case "absent":
      return "";
    case "removed":
      return "Removed the background service earlier versions installed. EQNX no longer needs one.\n";
    case "foreign":
      return `Left ${LOGIN_SERVICE_LABEL} alone: it does not run a program EQNX installed. Its file would be ${outcome.plistPath}.\n`;
    case "failed":
      return `⚠ The background service earlier versions installed was not fully removed.\n  ${outcome.reason}\n`;
  }
}

/** The service only ever ran `<node> <eqnx> connection run`. */
function isOurProgram(
  args: string[] | null,
  ownCliPaths: readonly (string | undefined)[],
): boolean {
  if (args?.length !== 4 || args[2] !== "connection" || args[3] !== "run") {
    return false;
  }
  const cliPath = args[1]!;
  return (
    ownCliPaths.includes(cliPath) ||
    /\/node_modules\/(?:@eqnx\/cli|@arielbk\/trace)\/dist\/trace\.js$/.test(cliPath)
  );
}

function plistArguments(plist: string): string[] | null {
  const label = /<key>Label<\/key>\s*<string>([^<]*)<\/string>/.exec(plist)?.[1];
  if (label !== LOGIN_SERVICE_LABEL) return null;
  const list =
    /<key>ProgramArguments<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(plist)?.[1];
  if (list === undefined) return null;
  return [...list.matchAll(/<string>([^<]*)<\/string>/g)].map(([, value]) =>
    value!
      .replaceAll("&gt;", ">")
      .replaceAll("&lt;", "<")
      .replaceAll("&amp;", "&"),
  );
}

/** The `arguments = { … }` block of `launchctl print`, one argument a line. */
function loadedArguments(printed: string): string[] | null {
  const block = /^\s*arguments = \{\n([\s\S]*?)^\s*\}/m.exec(printed)?.[1];
  if (block === undefined) return null;
  return block.split("\n").map((line) => line.trim()).filter(Boolean);
}

/** Credentials and logs only that service and its browser pairing used. */
function removeLeftoverFiles(home: string): void {
  const logs = join(home, ".trace", "logs");
  const paths = [
    join(home, ".trace", "connection.json"),
    join(home, ".trace", "bridge.json"),
    ...["connection.log", "connection.error.log"].flatMap((name) => [
      join(logs, name),
      join(logs, `${name}.1`),
    ]),
  ];
  for (const path of paths) {
    try {
      rmSync(path, { force: true });
    } catch {
      // Harmless where it is: nothing reads it any more.
    }
  }
  try {
    rmdirSync(logs);
  } catch {
    // Not there, or it holds something else.
  }
}

function accountHome(dependencies: LoginServiceDependencies): string | undefined {
  if (dependencies.accountHome) return dependencies.accountHome;
  try {
    // From the account database: `homedir()` would just follow $HOME.
    return userInfo().homedir;
  } catch {
    return undefined;
  }
}

function runLaunchctl(args: string[]): LaunchctlResult {
  const result = spawnSync("launchctl", args, { encoding: "utf8" });
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr || (result.error?.message ?? ""),
  };
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
