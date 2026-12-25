import type { TaskTimeline } from "@trace/core/browser";
import { cn } from "../lib/utils.ts";
import { docListTitle, isDocConflicted, sortDocs } from "./LatestDocs.tsx";
import { TextSwapLabel } from "./TextSwapLabel.tsx";
import { useClipboardCopy } from "./useClipboardCopy.ts";

/** Says which docs were changed in two places at once, and who can settle it. */
export function ConflictNote({
  timeline,
  className,
}: {
  timeline: TaskTimeline;
  className?: string;
}) {
  const { copied, copy } = useClipboardCopy();
  const docs = sortDocs(timeline).filter(isDocConflicted);
  const [first] = docs;
  if (!first) return null;

  const one = docs.length === 1;
  const paths = docs.map((item) => item.doc.path).join(", ");
  const prompt = `Re-enter the eqnx task "${timeline.task.title}" (${timeline.task.slug}). ${
    one
      ? `One doc has two versions: ${paths}. Read both and combine them into one.`
      : `These docs have two versions each: ${paths}. Read both versions of each and combine them into one.`
  }`;
  return (
    <section
      aria-label="Docs with two versions"
      className={cn(
        "flex max-w-[540px] flex-col items-start gap-2.5 border-l-2 border-amber pl-4 md:pl-5",
        className,
      )}
    >
      <p className="m-0 text-[16px]/[25px] text-secondary wrap-anywhere md:text-[15px]/[24px]">
        <strong className="font-semibold text-amber">
          {one
            ? `${docListTitle(first)} has two versions.`
            : `${docs.length} docs have two versions.`}
        </strong>{" "}
        {one ? "It" : "Each"} changed in two places at once. Both were kept, and
        your coding agent can combine them.
      </p>
      <button
        type="button"
        title={prompt}
        onClick={() => void copy(prompt)}
        className="cursor-pointer border-0 bg-transparent p-0 text-[14px]/5 text-highlight hover:underline max-md:-my-2.5 max-md:min-h-11"
      >
        <TextSwapLabel
          value={copied ? "Copied" : "Copy a prompt for your agent"}
        />
      </button>
    </section>
  );
}
