import type { ReactNode } from "react";
import { TextSwapLabel } from "./TextSwapLabel.tsx";
import { TopBarShell } from "./TopBarShell.tsx";
import { StepFade, StepFadeGroup } from "./ui/StepFade.tsx";
import { useClipboardCopy } from "./useClipboardCopy.ts";
import { useTraceDataSource } from "../lib/trace-data-source.ts";

/**
 * The hosted board's connect screens (Paper 20k-E, 20k2-E). They share the
 * first-run page's shape: the top bar (wordmark and theme), then one
 * centred column with an eyebrow, a headline, and the next thing to do.
 */
export function ConnectShell({ children }: { children: ReactNode }) {
  return (
    <>
      <TopBarShell />
      {/* Paper 20k-E: one 620px column centred below the bar. */}
      <main className="flex min-h-[calc(100dvh-var(--top-bar-height))] flex-col items-center px-5 pt-5 pb-12 md:justify-center md:px-10 md:pt-6 md:pb-20">
        <div className="w-full max-w-[620px]">
          <StepFadeGroup>{children}</StepFadeGroup>
        </div>
      </main>
    </>
  );
}

export function ConnectIntro({
  eyebrow,
  tone = "ok",
  title,
  description,
}: {
  eyebrow: ReactNode;
  tone?: "ok" | "warn";
  title: ReactNode;
  description: ReactNode;
}) {
  return (
    <div
      className="flex flex-col gap-3.5"
      aria-live="polite"
      aria-atomic="true"
    >
      <h2
        className={`m-0 text-[12px]/4 font-medium ${
          tone === "warn" ? "text-warning" : "text-highlight"
        }`}
      >
        {eyebrow}
      </h2>
      <h1 className="m-0 text-[32px]/[38px] font-bold tracking-[-0.025em] text-heading md:text-[40px]/[46px]">
        {title}
      </h1>
      <p className="m-0 text-[15px]/[23px] text-text-muted">{description}</p>
    </div>
  );
}

/** Commands to paste in Terminal, one per line, copied together. */
export function TerminalBlock({
  commands,
  className = "mt-9",
}: {
  commands: string[];
  className?: string;
}) {
  const { copy, copied } = useClipboardCopy();
  const value = commands.join("\n");
  return (
    <div
      className={`flex flex-col gap-2.5 rounded-[10px] bg-panel px-5 py-[18px] ${className}`}
    >
      <div className="flex items-center justify-between gap-3">
        <p className="m-0 text-[12px]/4 text-subtle">In Terminal</p>
        <button
          type="button"
          className="group/copy cursor-pointer text-[13px]/4 text-highlight"
          aria-label={copied ? "Copied" : `Copy ${value}`}
          onClick={() => void copy(value)}
        >
          <TextSwapLabel
            value={copied ? "Copied" : "Copy"}
            className="group-hover/copy:underline"
          />
        </button>
      </div>
      <pre className="m-0 overflow-x-auto font-mono text-[14px]/[22px] text-text">
        {commands.map((command, index) => (
          <code key={index} className="block">
            <span className="text-highlight" aria-hidden="true">
              ${" "}
            </span>
            {command}
          </code>
        ))}
      </pre>
    </div>
  );
}

export function Steps({
  children,
  className = "mt-7",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <ul
      className={`m-0 list-none divide-y divide-border-subtle p-0 ${className}`}
      aria-label="Connection steps"
    >
      {children}
    </ul>
  );
}

type StepStatus = "done" | "current" | "todo" | "waiting";

const DOT: Record<StepStatus, string> = {
  done: "bg-highlight",
  current: "bg-warning",
  todo: "border border-border-strong",
  waiting: "border border-highlight",
};

export function Step({
  status,
  children,
  trailing,
}: {
  status: StepStatus;
  children: ReactNode;
  trailing?: ReactNode;
}) {
  return (
    <li
      data-status={status}
      className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3"
    >
      <span
        className={`size-[7px] shrink-0 rounded-full ${DOT[status]}`}
        aria-hidden="true"
      />
      <span
        className={`min-w-[180px] flex-1 text-[14px]/[19px] ${
          status === "todo" ? "text-text-muted" : "text-secondary"
        }`}
      >
        {children}
      </span>
      {trailing ? (
        <span className="ml-auto flex shrink-0 items-center">{trailing}</span>
      ) : null}
    </li>
  );
}

/** A command shown at the end of a step; clicking it copies it. */
export function StepCommand({ command }: { command: string }) {
  const { copy, copied } = useClipboardCopy();
  return (
    <button
      type="button"
      className="cursor-pointer font-mono text-[12px]/4 text-subtle hover:text-highlight focus-visible:text-highlight"
      aria-label={copied ? "Copied" : `Copy ${command}`}
      title={`Copy ${command}`}
      onClick={() => void copy(command)}
    >
      <TextSwapLabel
        value={copied ? "Copied" : command}
        hold={command}
        className="justify-self-end"
      />
    </button>
  );
}

export function TextAction({
  children,
  onClick,
  disabled,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="group/copy cursor-pointer text-[13px]/4 text-highlight hover:underline disabled:cursor-wait disabled:opacity-60"
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}

/** A row of follow-up actions with optional quiet detail beside them. */
export function ActionRow({
  children,
  detail,
}: {
  children: ReactNode;
  detail?: ReactNode;
}) {
  return (
    <div className="mt-5 flex flex-wrap items-center gap-3">
      {children}
      {detail ? (
        <span
          data-testid="connection-detail"
          className="font-mono text-[12px]/4 text-subtle"
        >
          {detail}
        </span>
      ) : null}
    </div>
  );
}

const INTRO_DESCRIPTION =
  "This site shows the tasks EQNX keeps on this device. It reads them straight from EQNX, so EQNX needs to be running here and needs to let this browser in once.";
const INTRO_TITLE = "Connect this browser to EQNX on your Mac.";

/** 20k0: nothing has been asked of the browser or of EQNX yet. */
export function FirstVisitView({
  onRequestAccess,
  checking = false,
}: {
  onRequestAccess: () => void;
  checking?: boolean;
}) {
  return (
    <StepFade name="first-visit">
      <ConnectIntro
        eyebrow="Local connection"
        title={INTRO_TITLE}
        description={INTRO_DESCRIPTION}
      />
      <Steps className="mt-9">
        <Step
          status="done"
          trailing={
            checking ? (
              <span role="status" className="text-[13px]/4 text-subtle">
                Checking EQNX on this Mac…
              </span>
            ) : (
              <button
                type="button"
                className="t-control -my-1 cursor-pointer rounded-md bg-highlight/12 px-2.5 py-1 text-[13px]/4 font-semibold text-highlight hover:bg-highlight/20"
                onClick={onRequestAccess}
              >
                Request access
              </button>
            )
          }
        >
          Let this site reach EQNX on this Mac
        </Step>
        <Step status="todo" trailing={<StepCommand command="eqnx setup" />}>
          Install EQNX and run setup, if you haven’t yet
        </Step>
        <Step status="todo" trailing={<StepCommand command="eqnx pair" />}>
          Let this browser in. EQNX asks you once, in Terminal
        </Step>
      </Steps>
      <ConnectionScope />
    </StepFade>
  );
}

/** 20k: the site got through, but nothing on this Mac answered. */
export function NotRunningView({
  setupCommand,
  onRetry,
}: {
  setupCommand: string;
  onRetry: () => void;
}) {
  return (
    <StepFade name="not-running">
      <ConnectIntro
        eyebrow="EQNX isn’t running on this Mac"
        tone="warn"
        title={INTRO_TITLE}
        description={INTRO_DESCRIPTION}
      />
      <TerminalBlock commands={["npm install -g @eqnx/cli", setupCommand]} />
      <Steps>
        <Step status="done">This site can reach this Mac</Step>
        <Step
          status="current"
          trailing={<TextAction onClick={onRetry}>Check again</TextAction>}
        >
          Install EQNX and run setup
        </Step>
        <Step status="todo" trailing={<StepCommand command="eqnx pair" />}>
          Let this browser in. EQNX asks you once, in Terminal
        </Step>
      </Steps>
      <ConnectionScope />
    </StepFade>
  );
}

/** 20k2 · unsupported browser: Safari and phones can't reach loopback yet. */
export function UnsupportedBrowserView() {
  const { copy, copied } = useClipboardCopy();
  return (
    <>
      <ConnectIntro
        eyebrow="Browser not supported"
        tone="warn"
        title="Open this page in Chrome or Firefox."
        description="This browser can’t reach EQNX on your Mac yet. A current desktop Chrome or Firefox can."
      />
      <ActionRow>
        <TextAction onClick={() => void copy(window.location.href)}>
          <TextSwapLabel
            value={copied ? "Copied" : "Copy link to this page"}
            className="group-hover/copy:underline"
          />
        </TextAction>
      </ActionRow>
    </>
  );
}

/**
 * What the site can and cannot do, in two quiet columns. The right column is
 * there because the hosted board is narrower than the local one, and a viewer
 * who learns that here does not go looking for an export button later.
 */
function ConnectionScope() {
  const { capabilities } = useTraceDataSource();
  const onSite = ["Browse tasks, timelines and documents"];
  const onMac: string[] = [];
  (capabilities.taskMutations ? onSite : onMac).push(
    "Pin, archive and restore tasks",
  );
  (capabilities.docEdits ? onSite : onMac).push(
    "Ticking checkboxes in documents",
  );
  (capabilities.taskExports && capabilities.account ? onSite : onMac).push(
    "Exports, account and Cloud Sync",
  );

  return (
    <section
      data-testid="connection-scope"
      className="mt-11 grid grid-cols-1 gap-x-12 gap-y-7 sm:grid-cols-2"
    >
      <ScopeColumn title="On this site" items={onSite} />
      {onMac.length ? (
        <ScopeColumn title="Only in EQNX on your Mac" items={onMac} />
      ) : null}
    </section>
  );
}

function ScopeColumn({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="m-0 pb-1 text-[12px]/4 font-normal text-subtle">
        {title}
      </h3>
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
        {items.map((item) => (
          <li key={item} className="text-[13px]/[18px] text-text-muted">
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}
