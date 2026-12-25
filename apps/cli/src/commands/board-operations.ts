import { DEFAULT_HOSTED_WEB_ORIGIN } from "@trace/core";
import { readAuthToken } from "../auth-service.ts";
import { openBrowser } from "../open-browser.ts";
import { startTraceServe } from "../serve.ts";
import { failure, success, type CommandResult, type Env } from "./seam.ts";

export type BoardDependencies = {
  /** Injectable browser launch, so tests never open a window. */
  open?: (url: string) => void;
  start?: typeof startTraceServe;
};

export const BOARD_USAGE = "Usage: eqnx board [--local]";

/**
 * `eqnx board` opens the cloud board for a signed-in machine. Signed out, or
 * with `--local`, it runs the board EQNX ships with, until it is stopped.
 */
export async function boardOperation(
  args: string[],
  { env }: { env: Env },
  { open = openBrowser, start = startTraceServe }: BoardDependencies = {},
): Promise<CommandResult> {
  const unknown = args.find((argument) => argument !== "--local");
  if (unknown) return failure(`Unknown option ${unknown}\n${BOARD_USAGE}`);

  if (!args.includes("--local") && readAuthToken(env)) {
    open(DEFAULT_HOSTED_WEB_ORIGIN);
    return success(`Opening your board at ${DEFAULT_HOSTED_WEB_ORIGIN}\n`);
  }

  try {
    const { url } = await start(env);
    open(url);
    return success(
      `Your board is at ${url}\nIt runs until you stop it with Ctrl-C.\n`,
    );
  } catch (error) {
    return failure(
      `The EQNX board could not start: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}

/**
 * Where a task can be opened at any time, or undefined when signed out: a local
 * board only exists while someone runs it.
 */
export function taskUrl(env: Env, slug: string): string | undefined {
  return readAuthToken(env)
    ? `${DEFAULT_HOSTED_WEB_ORIGIN}/task/${encodeURIComponent(slug)}`
    : undefined;
}
