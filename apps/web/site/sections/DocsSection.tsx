import { useEffect, useRef, useState } from "react";
import { DocViewer } from "../../src/components/DocViewer.tsx";
import { LatestDocs } from "../../src/components/LatestDocs.tsx";
import { useDemoTask } from "../demo/task-store.ts";
import { ResizablePanel } from "./ResizablePanel.tsx";
import { Row } from "./Row.tsx";
import { Window } from "./Window.tsx";
import { useCheckboxFocus } from "./use-checkbox-focus.ts";

/** The app's document reader. Closed, it shows the list the document is in. */
export function DocsSection() {
  const { timeline, docs } = useDemoTask();
  const paths = Object.keys(docs);
  const [path, setPath] = useState<string | undefined>(paths[0]);
  const [last, setLast] = useState(paths[0]!);
  const [moved, setMoved] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const keepCheckboxFocus = useCheckboxFocus(panel);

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
      <Window title="Example document">
        <ResizablePanel
          ref={panel}
          view={path ?? "list"}
          from={path ? "right" : "left"}
          className="docs-piece wrap-anywhere"
          onClickCapture={keepCheckboxFocus}
        >
          {path ? (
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
          ) : (
            <LatestDocs
              timeline={timeline}
              onOpenDoc={(_, next) => show(next)}
            />
          )}
        </ResizablePanel>
      </Window>
    </Row>
  );
}
