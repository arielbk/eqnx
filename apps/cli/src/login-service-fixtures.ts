import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  LOGIN_SERVICE_LABEL,
  type LaunchctlResult,
  type LoginServiceDependencies,
} from "./login-service-removal.ts";

export const installedCli =
  "/opt/homebrew/lib/node_modules/@eqnx/cli/dist/trace.js";

export function loginServicePath(home: string): string {
  return join(home, "Library", "LaunchAgents", `${LOGIN_SERVICE_LABEL}.plist`);
}

/** The file version 0.26.1 wrote. */
export function writeLoginService(
  home: string,
  cli = installedCli,
  change: (plist: string) => string = (plist) => plist,
): void {
  const path = loginServicePath(home);
  mkdirSync(dirname(path), { recursive: true });
  const program = cli.replaceAll("&", "&amp;");
  writeFileSync(
    path,
    change(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LOGIN_SERVICE_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>/opt/homebrew/bin/node</string>
    <string>${program}</string>
    <string>connection</string>
    <string>run</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>HOME</key>
    <string>${home}</string>
  </dict>
  <key>KeepAlive</key>
  <true/>
</dict>
</plist>
`),
  );
}

/** A launchd that holds at most our job. */
export function fakeLaunchd(
  options: {
    /** The program of the job it holds. */
    running?: [cli: string];
    refusesToStop?: boolean;
    vanishesOnStop?: boolean;
  } = {},
): {
  dependencies: LoginServiceDependencies;
  verbs: () => string[];
  isLoaded: () => boolean;
} {
  const calls: string[][] = [];
  let loaded = options.running !== undefined;
  const answer = (status: number, stdout = "", stderr = ""): LaunchctlResult => ({
    status,
    stdout,
    stderr,
  });
  return {
    verbs: () => calls.map(([verb]) => verb!),
    isLoaded: () => loaded,
    dependencies: {
      platform: "darwin",
      uid: 501,
      launchctl: (args) => {
        calls.push(args);
        if (args[1] !== `gui/501/${LOGIN_SERVICE_LABEL}`) {
          throw new Error(`unexpected launchctl ${args.join(" ")}`);
        }
        if (!loaded) return answer(113, "", "Could not find service\n");
        if (args[0] === "print") {
          return answer(
            0,
            `${args[1]} = {
	active count = 1
	type = LaunchAgent
	state = running

	program = /opt/homebrew/bin/node
	arguments = {
		/opt/homebrew/bin/node
		${options.running![0]}
		connection
		run
	}

	environment = {
		XPC_SERVICE_NAME => ${LOGIN_SERVICE_LABEL}
	}
}
`,
          );
        }
        if (options.refusesToStop) return answer(5, "", "Input/output error\n");
        loaded = false;
        return options.vanishesOnStop
          ? answer(3, "", "No such process\n")
          : answer(0);
      },
    },
  };
}
