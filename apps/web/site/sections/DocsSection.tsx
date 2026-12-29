import { useEffect, useRef, useState } from "react";
import { DocViewer } from "../../src/components/DocViewer.tsx";
import { LatestDocs } from "../../src/components/LatestDocs.tsx";
import { useDemoTask } from "../demo/task-store.ts";
import { Row } from "./Row.tsx";
import { useCheckboxFocus } from "./use-checkbox-focus.ts";
import { useHeightGlide } from "./use-height-glide.ts";

/** The app's document reader. Closed, it shows the list the document is in. */
export function DocsSection() {
  const { timeline, docs } = useDemoTask();
  const paths = Object.keys(docs);
  const [path, setPath] = useState<string | undefined>(paths[0]);
  const [last, setLast] = useState(paths[0]!);
  const [moved, setMoved] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const keepCheckboxFocus = useCheckboxFocus(panel);
  useHeightGlide(panel, path);

  function show(next: string | undefined) {
    if (next) setLast(next);
    setMoved(true);
    setPath(next);
  }

  function close() {
    // The viewer hears Escape from the whole page. Pressed elsewhere, this is
    // not what it means to close.
    if (
      window.event instanceof KeyboardEvent &&
      !panel.current?.contains(document.activeElement)
    )
      return;
    show(undefined);
  }

  // As in the app, focus goes back to the document's row.
  useEffect(() => {
    if (path || !moved) return;
    [...(panel.current?.querySelectorAll<HTMLElement>("[data-doc-path]") ?? [])]
      .find((row) => row.dataset.docPath === last)
      ?.focus({ preventScroll: true });
  }, [path, last, moved]);

  return (
    <Row
      flip
      title={
        <>
          Read what your <br />
          agents wrote.
        </>
      }
      text="Plans, decisions and notes stay with the task, and open right in the app."
    >
      <div
        ref={panel}
        className="piece app-piece docs-piece @container wrap-anywhere"
        onClickCapture={keepCheckboxFocus}
      >
        {path ? (
          <div
            key={path}
            className="view"
            data-from={moved ? "right" : undefined}
          >
            <DocViewer
              taskRef={timeline.task.slug}
              docPath={path}
              knownDocPaths={paths}
              split
              takesFocus={moved}
              onClose={close}
              onNavigateDocRoute={(route) =>
                show(decodeURIComponent(route.split("/").pop()!))
              }
            />
          </div>
        ) : (
          <div className="view" data-from="left">
            <LatestDocs
              timeline={timeline}
              onOpenDoc={(_, next) => show(next)}
            />
          </div>
        )}
      </div>
    </Row>
  );
}
