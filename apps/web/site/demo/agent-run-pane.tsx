import { X } from "lucide-react";
import type { ReactNode } from "react";
import { TextSwapLabel } from "../../src/components/TextSwapLabel.tsx";
import { TOOL_LABELS, ToolMark } from "../../src/components/ToolMark.tsx";
import { linesFor, reached, type Beat, type Run } from "./agent-run-script.ts";

/** The agent's side of a run. Every line has its place from the start. */
export function AgentRunPane({
  run,
  beat,
  prompt,
  closing,
  onClose,
}: {
  run: Run;
  beat: Beat;
  prompt: string;
  closing: boolean;
  onClose: () => void;
}) {
  const agent = TOOL_LABELS[run.tool];
  const lines = linesFor(run);
  return (
    <div
      role="group"
      aria-label={`${agent} at work`}
      className="agent-pane app-piece"
      data-closing={closing || undefined}
      inert={closing}
    >
      <div className="agent-pane-name">
        <span className="inline-flex" aria-hidden="true">
          <ToolMark tool={run.tool} size={14} />
        </span>
        {agent}
      </div>
      <div className="agent-pane-lines">
        <div className="agent-pane-prompt">
          <span aria-hidden="true">&gt;</span>
          {/* Pasted, so it is there all at once. */}
          <span
            style={{
              visibility: reached("pasted", beat) ? undefined : "hidden",
            }}
          >
            {prompt}
          </span>
        </div>
        <Line shown={reached("read", beat)}>{lines.read}</Line>
        <Line shown={reached("building", beat)}>
          <TextSwapLabel
            value={reached("built", beat) ? lines.built : lines.building}
          />
        </Line>
        <Line shown={reached("updated", beat)}>{lines.updated}</Line>
      </div>
      <button
        type="button"
        className="agent-pane-close t-control"
        aria-label="Close"
        onClick={onClose}
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

function Line({ shown, children }: { shown: boolean; children: ReactNode }) {
  return (
    <div className="agent-pane-line" data-shown={shown || undefined}>
      {children}
    </div>
  );
}
