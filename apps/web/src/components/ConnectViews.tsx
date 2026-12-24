import type { ReactNode } from "react";
import { TextSwapLabel } from "./TextSwapLabel.tsx";
import { TopBarShell } from "./TopBarShell.tsx";
import { StepFadeGroup } from "./ui/StepFade.tsx";
import { useClipboardCopy } from "./useClipboardCopy.ts";

/**
 * The shell of the hosted board's screens before it has an account to show.
 * They share the first-run page's shape: the top bar (just the wordmark), then
 * one centred column with an eyebrow, a headline, and the next thing to do.
 */
export function ConnectShell({ children }: { children: ReactNode }) {
  return (
    <>
      <TopBarShell />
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
