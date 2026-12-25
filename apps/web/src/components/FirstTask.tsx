import { TextSwapLabel } from "./TextSwapLabel.tsx";
import { useClipboardCopy } from "./useClipboardCopy.ts";
import { useTraceDataSource } from "../lib/trace-data-source.ts";
import "./first-task.css";

function SetupCommand({ label, command }: { label: string; command: string }) {
  const { copy, copied } = useClipboardCopy();

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3 text-[14px]/[19px] text-text-muted">
      <span className="size-[7px] shrink-0 rounded-full border border-border-strong" />
      <span className="min-w-[180px] flex-1">{label}</span>
      <button
        type="button"
        className="ml-auto cursor-pointer font-mono text-[12px]/4 text-text-muted hover:text-highlight focus-visible:text-highlight"
        aria-label={copied ? "Copied" : `Copy ${command}`}
        title={`Copy ${command}`}
        onClick={() => void copy(command)}
      >
        <TextSwapLabel value={copied ? "Copied" : command} />
      </button>
    </li>
  );
}

export function FirstTask() {
  const { remote } = useTraceDataSource();
  return (
    // Paper 20h-E: one 620px column, centred both ways in the window.
    <div className="first-task-enter flex flex-col justify-center py-12 md:min-h-[calc(100dvh-var(--top-bar-height))] md:pt-6 md:pb-20">
      <div className="mx-auto w-full max-w-[620px]">
        <div className="flex flex-col gap-3.5">
          <p className="text-[12px]/4 font-medium text-highlight">
            No tasks yet
          </p>
          <h1 className="text-[32px]/[38px] font-bold tracking-[-0.025em] text-heading md:text-[40px]/[46px]">
            Start a task from your agent. It shows up here.
          </h1>
          <p className="text-[15px]/[23px] text-text-muted">
            Name the work you’re starting in Claude Code, Codex, Cursor or
            Copilot CLI. EQNX keeps its sessions, plans and notes together, and
            this page opens to it next time.
          </p>
        </div>
        <div className="mt-9 flex flex-col gap-2 rounded-[10px] bg-panel px-5 py-[18px]">
          <p className="text-[12px]/4 text-subtle">In your agent</p>
          <p className="font-mono text-[14px]/5">
            <span className="text-highlight" aria-hidden="true">
              ›
            </span>{" "}
            let&apos;s work on the checkout wizard
          </p>
        </div>
        <ul
          className="mt-7 divide-y divide-border-subtle"
          aria-label="Agent setup"
        >
          <SetupCommand
            label="Connect your agents in the terminal"
            command="eqnx setup"
          />
          {remote ? (
            <SetupCommand
              label="Sign in there, so your tasks sync to this page"
              command="eqnx login"
            />
          ) : (
            <>
              <SetupCommand
                label="Set up Copilot CLI"
                command="eqnx setup --tool copilot"
              />
              <SetupCommand
                label="Just trying it? Remove agent setup in one command"
                command="eqnx setup --remove"
              />
            </>
          )}
        </ul>
      </div>
    </div>
  );
}
