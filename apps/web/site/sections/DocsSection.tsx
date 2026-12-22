import { useEffect, useRef, useState, type MouseEvent } from "react";
import { DocViewer } from "../../src/components/DocViewer.tsx";
import { LatestDocs } from "../../src/components/LatestDocs.tsx";
import "../../src/components/panels.css";
import { usePanel } from "../../src/lib/motion.ts";
import { useDemoTask } from "../demo/task-store.ts";
import "./docs-section.css";
import { BODY, CAPTION, HEADING } from "./type.ts";
import { useMedia } from "./use-media.ts";

export function DocsSection() {
  const { timeline, docs } = useDemoTask();
  const paths = Object.keys(docs);
  // The path outlives the closing, so the pane leaves with its text.
  const [path, setPath] = useState(paths[0]!);
  const [open, setOpen] = useState(true);
  const [inRepo, setInRepo] = useState<readonly string[]>([]);
  const pane = usePanel(open, "");
  const compact = useMedia("(width < 640px)");
  const section = useRef<HTMLElement>(null);
  const paneRef = useRef<HTMLDivElement>(null);
  const keepCheckboxFocus = useCheckboxFocus(paneRef);

  function openDoc(next: string) {
    setPath(next);
    setOpen(true);
  }

  function closeDoc() {
    // The viewer hears Escape from the whole page. Pressed elsewhere, this pane
    // is not what it means to close. Tracking focus in state would rerender the
    // viewer on every focus, which rewrites the doc's HTML.
    const event = window.event;
    if (
      event instanceof KeyboardEvent &&
      !section.current?.contains(document.activeElement)
    )
      return;
    setOpen(false);
    // As in the app, focus goes back to the doc's row.
    if (!paneRef.current?.contains(document.activeElement)) return;
    [...section.current!.querySelectorAll<HTMLElement>("[data-doc-path]")]
      .find((row) => row.dataset.docPath === path)
      ?.focus({ preventScroll: true });
  }

  return (
    <section
      ref={section}
      className="docs-section"
      data-open={open}
    >
      <div className="docs-copy flex flex-col gap-4">
        <h2 className={HEADING}>
          The plan is where{" "}
          <br />
          you left it.
        </h2>
        <p className={BODY}>
          Specs, plans and handoffs live with the task, whichever agent wrote
          them. Open one and read it right there.
        </p>
      </div>
      <div className="docs-list flex items-center rounded-[12px] border border-[#35404b] bg-bg shadow-[0_24px_60px_#05080bcc]">
        <div className="app-piece w-full px-5 pt-8 pb-6 min-[640px]:px-7">
          <LatestDocs
            timeline={timeline}
            selectedPath={open ? path : null}
            onOpenDoc={(_, next) => openDoc(next)}
          />
        </div>
      </div>
      <div className="docs-slot">
        {!open && (
          <p className={`${CAPTION} docs-hint`}>
            Pick a doc to open it here.
          </p>
        )}
        {pane.mounted && (
          <div
            ref={paneRef}
            data-side="right"
            data-entering={pane.entering || undefined}
            data-closing={pane.closing || undefined}
            inert={pane.closing}
            onClickCapture={keepCheckboxFocus}
            className="docs-pane t-panel overflow-clip rounded-l-[12px] border border-r-0 border-line bg-bg wrap-anywhere"
          >
            <div className="docs-page relative">
              <div className="app-piece docs-text pt-8 pb-8">
                <DocViewer
                  key={path}
                  taskRef={timeline.task.slug}
                  docPath={path}
                  knownDocPaths={paths}
                  split
                  compact={compact}
                  takesFocus={false}
                  closing={pane.closing}
                  canMoveToRepo
                  promoted={
                    inRepo.includes(path)
                      ? {
                          repoPath: `docs/${path.split("/").pop()}`,
                          missing: false,
                        }
                      : undefined
                  }
                  onMoved={() =>
                    setInRepo((moved) =>
                      moved.includes(path)
                        ? moved.filter((other) => other !== path)
                        : [...moved, path],
                    )
                  }
                  onNavigateDocRoute={(route) =>
                    openDoc(decodeURIComponent(route.split("/").pop()!))
                  }
                  onClose={closeDoc}
                />
              </div>
              <div className="app-fade docs-fade" />
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

/**
 * Ticking a box rewrites the doc's HTML, and the focused box goes with it. This
 * puts focus on its replacement, so the keyboard can carry on down the list.
 */
function useCheckboxFocus(pane: { current: HTMLElement | null }) {
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  return (event: MouseEvent) => {
    stop.current?.();
    const box = event.target;
    if (!(box instanceof HTMLInputElement) || box !== document.activeElement)
      return;
    const again = `[data-checkbox-index="${box.dataset.checkboxIndex}"]`;
    const observer = new MutationObserver(() => {
      if (document.activeElement !== document.body) return;
      pane.current
        ?.querySelector<HTMLElement>(again)
        ?.focus({ preventScroll: true });
    });
    observer.observe(pane.current!, { childList: true, subtree: true });
    // The write and the refetch after it each replace the HTML.
    const timer = window.setTimeout(() => stop.current?.(), 500);
    stop.current = () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  };
}
