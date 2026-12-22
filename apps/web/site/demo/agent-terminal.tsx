import type { SessionTool } from "@trace/core/browser";
import type { ReactNode } from "react";
import { TextSwapLabel } from "../../src/components/TextSwapLabel.tsx";
import { TOOL_LABELS, ToolMark } from "../../src/components/ToolMark.tsx";
import { linesFor, reached, type Beat, type Run } from "./agent-run-script.ts";

/**
 * The agent's window. It waits at an empty prompt, then shows one run. Every
 * line has its place from the start, so the window never changes size.
 */
export function AgentTerminal({
  tool,
  run,
  beat,
  prompt,
  children,
}: {
  /** Whose window it is, also while it waits. */
  tool: SessionTool;
  run: Run | null;
  beat: Beat;
  prompt: string;
  /** Beside the window, not cut off by it. */
  children?: ReactNode;
}) {
  const agent = TOOL_LABELS[tool];
  const lines = run && linesFor(run);
  const at = (name: Beat) => run !== null && reached(name, beat);
  const pasted = at("pasted");
  return (
    <div
      role="group"
      aria-label={`${agent} in a terminal`}
      className="terminal-place"
    >
      <div className="terminal">
        <div className="terminal-bar">
          <span className="terminal-lights" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span key={tool} className="terminal-name">
            <span className="inline-flex" aria-hidden="true">
              <ToolMark tool={tool} size={14} />
            </span>
            {agent}
          </span>
        </div>
        <div className="terminal-text">
          <div className="terminal-prompt">
            <span className="text-highlight" aria-hidden="true">
              &gt;
            </span>
            {/* Pasted, so it is there all at once. */}
            <span className="relative">
              {!pasted && (
                <span className="terminal-caret" aria-hidden="true" />
              )}
              <span style={{ visibility: pasted ? undefined : "hidden" }}>
                {prompt}
              </span>
            </span>
          </div>
          <Line shown={at("read")}>{lines?.read}</Line>
          <Line shown={at("building")}>
            {lines && (
              <TextSwapLabel
                value={at("built") ? lines.built : lines.building}
              />
            )}
          </Line>
          <Line shown={at("updated")}>{lines?.updated}</Line>
        </div>
      </div>
      {children}
    </div>
  );
}

function Line({ shown, children }: { shown: boolean; children: ReactNode }) {
  return (
    <div className="terminal-line" data-shown={shown || undefined}>
      {children}
    </div>
  );
}
