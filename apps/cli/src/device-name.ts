import { execFileSync } from "node:child_process";
import { hostname as osHostname } from "node:os";

const MAX_LENGTH = 64;
/** The name is a label, so a slow answer is not worth waiting for. */
const LOOKUP_LIMIT_MS = 500;

type DeviceNameDependencies = {
  platform?: NodeJS.Platform;
  hostname?: () => string;
  /** The name shown in macOS's Sharing settings. */
  computerName?: () => string;
};

/**
 * What this computer is called, to say where a doc was last changed. The host
 * name can carry the network's domain, so only its first part is used.
 */
export function deviceName({
  platform = process.platform,
  hostname = osHostname,
  computerName = readComputerName,
}: DeviceNameDependencies = {}): string | undefined {
  const friendly = platform === "darwin" ? attempt(computerName) : undefined;
  return friendly ?? attempt(() => hostname().split(".", 1)[0]!);
}

function attempt(read: () => string): string | undefined {
  try {
    const name = read()
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f-\u009f]/g, "")
      .trim();
    return [...name].slice(0, MAX_LENGTH).join("") || undefined;
  } catch {
    return undefined;
  }
}

function readComputerName(): string {
  return execFileSync("/usr/sbin/scutil", ["--get", "ComputerName"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    timeout: LOOKUP_LIMIT_MS,
    killSignal: "SIGKILL",
  });
}
