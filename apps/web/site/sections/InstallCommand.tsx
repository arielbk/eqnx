import { CheckIcon, CopyIcon } from "../../src/components/icons.tsx";
import { useClipboardCopy } from "../../src/components/useClipboardCopy.ts";
import { INSTALL_COMMAND } from "../links.ts";
import "./install.css";

/** The install line. Pressing it copies the command. */
export function InstallCommand({ boxed = false }: { boxed?: boolean }) {
  const { copied, copy } = useClipboardCopy(1600);
  return (
    <>
      <button
        type="button"
        className="install t-control"
        data-boxed={boxed || undefined}
        aria-label={`Copy ${INSTALL_COMMAND}`}
        onClick={() => void copy(INSTALL_COMMAND)}
      >
        <span className="text-highlight">$</span>
        <span className="text-heading">{INSTALL_COMMAND}</span>
        <span
          className="t-icon-swap install-copy place-items-center"
          data-state={copied ? "b" : "a"}
          aria-hidden="true"
        >
          <span className="t-icon inline-flex" data-icon="a">
            <CopyIcon size={14} />
          </span>
          <span className="t-icon inline-flex" data-icon="b">
            <CheckIcon size={16} />
          </span>
        </span>
      </button>
      <span className="sr-only" role="status">
        {copied ? "Copied" : ""}
      </span>
    </>
  );
}
