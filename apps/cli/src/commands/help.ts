import type { CommandDef } from "citty";
import {
  addDocUsage,
  exportUsage,
  moveDocUsage,
  sessionActiveTaskUsage,
  sessionRefreshTokensUsage,
  sessionSetParentUsage,
  skillDocsDirUsage,
  skillReEnterUsage,
  skillWorkOnTaskUsage,
  taskArchiveUsage,
  taskCaptureUsage,
  taskCreateUsage,
  taskListUsage,
  taskUpdateUsage,
  updateDocUsage,
} from "./parsers.ts";
import { BOARD_USAGE } from "./board-operations.ts";
import { configUsage } from "./config-operations.ts";
import { CONNECTION_USAGE, PAIR_USAGE } from "./connection-operations.ts";
import { projectMergeUsage } from "./project-operations.ts";
import { isHelpFlag, success, type CommandResult } from "./seam.ts";

/** Usage for every command, keyed by the words that select it. */
const COMMAND_USAGE: Record<string, string> = {
  init: "Usage: eqnx init\n\nInstalls EQNX into Claude Code.",
  setup:
    "Usage: eqnx setup [--tool <claude|codex|cursor|copilot> | --target <tool>=<path> | --registered] [--label|--no-label] [--remove] [--yes]\n\n" +
    "Installs the EQNX skills and hooks into your agent tools, and keeps the local connection running.\n\n" +
    "  --tool <name>           Only this tool\n" +
    "  --target <tool>=<path>  Only this config folder\n" +
    "  --registered            Only the places EQNX is already installed\n" +
    "  --label                 Show the current task in Claude Code's footer; --no-label takes it out\n" +
    "  --remove                Remove EQNX instead of installing it\n" +
    "  --yes                   Apply the plan; without it, setup only shows the plan or asks first",
  update:
    "Usage: eqnx update [--yes]\n\n" +
    "Updates EQNX and refreshes its integrations.\n\n" +
    "  --yes  Update without asking first",
  serve: "Usage: eqnx serve\n\nRuns the board in the foreground and opens it in your browser.",
  board: `${BOARD_USAGE}\n\nOpens the task board.\n\n  --local  Open the board bundled with EQNX`,
  pair: PAIR_USAGE,
  connection: CONNECTION_USAGE,
  login: "Usage: eqnx login\n\nConnects your EQNX account.",
  logout: "Usage: eqnx logout\n\nDisconnects your EQNX account.",
  whoami: "Usage: eqnx whoami\n\nShows the signed-in account.",
  sync: "Usage: eqnx sync\n\nSyncs local work with your EQNX account.",
  export: exportUsage(),
  "key show": "Usage: eqnx key show\n\nPrints the document encryption key.",
  "hook session-start": "Usage: eqnx hook session-start < <hook-input.json>",
  "hook subagent-stop": "Usage: eqnx hook subagent-stop < <hook-input.json>",
  "hook stop": "Usage: eqnx hook stop < <hook-input.json>",
  "task create": taskCreateUsage(),
  "task update": taskUpdateUsage(),
  "task capture": taskCaptureUsage(),
  "task show": "Usage: eqnx task show <ref>",
  "task list": `${taskListUsage()}\n\nLists the current project's open tasks, most recently active first.\n\n  --project <slug|dir>  Use another project\n  --all-projects        List every project's tasks\n  --archived            Include archived tasks, marked as archived\n  --json                Print JSON with descriptions`,
  "task archive": `${taskArchiveUsage("archive")}\n\nTakes a finished task off the board's open list. Nothing is deleted.`,
  "task unarchive": `${taskArchiveUsage("unarchive")}\n\nPuts an archived task back on the open list.`,
  "task timeline": "Usage: eqnx task timeline <task-id> --json",
  "task add-doc": addDocUsage(),
  "task update-doc": updateDocUsage(),
  "task move-doc": moveDocUsage(),
  "config get": configUsage("get"),
  "config set": configUsage("set"),
  "config unset": configUsage("unset"),
  "project merge": projectMergeUsage(),
  "session register":
    "Usage: eqnx session register --id <id> --transcript <path> --tool <tool> [--model <name>] [--parent-session <id>] [--origin <root|subagent|spawned>] [--input-tokens <count>] [--output-tokens <count>] [--cache-creation-input-tokens <count>] [--cache-read-input-tokens <count>] [--total-tokens <count>]",
  "session assign": "Usage: eqnx session assign <session-id> <task-id>",
  "session set-parent": sessionSetParentUsage(),
  "session active-task": sessionActiveTaskUsage(),
  "session list": "Usage: eqnx session list --unassigned",
  "session tail": "Usage: eqnx session tail <session-id> [--limit <count>]",
  "session scan":
    "Usage: eqnx session scan <--codex [--codex-home <path>] | --claude [--projects-root <path>]>",
  "session discover-subagents":
    "Usage: eqnx session discover-subagents <session-id> [--codex-home <dir>]",
  "session refresh-tokens": sessionRefreshTokensUsage(),
  "state check": "Usage: eqnx state check <task>",
  "state reflect": "Usage: eqnx state reflect <task>",
  "skill work-on-task": skillWorkOnTaskUsage(),
  "skill re-enter": skillReEnterUsage(),
  "skill docs-dir": skillDocsDirUsage(),
};

/**
 * Answers a help flag before any command runs. Asking for help must never have
 * an effect, wherever the flag sits — `eqnx setup --yes --help` included — so
 * this is decided once here rather than by each command. Returns null when no
 * help was asked for or the command is unknown.
 */
export function commandHelp(
  root: CommandDef,
  argv: string[],
): CommandResult | null {
  if (!argv.some(isHelpFlag)) return null;
  const [name, subName] = argv;
  if (name === undefined) return null;

  const usage = COMMAND_USAGE[name] ?? COMMAND_USAGE[`${name} ${subName}`];
  if (usage !== undefined) return success(`${usage}\n`);

  const groups = root.subCommands as Record<string, CommandDef> | undefined;
  const group = groups?.[name]?.subCommands;
  if (!group) return null;
  return success(`Usage: eqnx ${name} <${Object.keys(group).join("|")}>\n`);
}
