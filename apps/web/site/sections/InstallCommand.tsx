import { TextSwapLabel } from "../../src/components/TextSwapLabel.tsx";
import { useClipboardCopy } from "../../src/components/useClipboardCopy.ts";
import { track } from "../analytics.ts";
import { INSTALL_COMMAND } from "../links.ts";
import "./install.css";

/**
 * The install line. Pressing it copies the command: a selection sweeps over the
 * text, and the line under it says what to do next.
 */
export function InstallCommand({
  from,
  note,
  large = false,
}: {
  from: "hero" | "closer";
  note: string;
  large?: boolean;
}) {
  const { copied, copy } = useClipboardCopy(2400);
  return (
    <div className="install-block" data-large={large || undefined}>
      <button
        type="button"
        className="install"
        data-copied={copied || undefined}
        aria-label={`Copy ${INSTALL_COMMAND}`}
        onClick={() => {
          void copy(INSTALL_COMMAND);
          track("install_command_copied", { from });
        }}
      >
        <span className="text-highlight">$ </span>
        <span className="install-text">
          {INSTALL_COMMAND}
          <span className="install-selection" aria-hidden="true">
            {INSTALL_COMMAND}
          </span>
        </span>
      </button>
      <p className="install-note">
        <TextSwapLabel
          value={copied ? "Copied. Paste it in your terminal." : note}
        />
      </p>
      <span className="sr-only" role="status">
        {copied ? "Copied" : ""}
      </span>
    </div>
  );
}
