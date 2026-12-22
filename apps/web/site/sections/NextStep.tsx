import type { Ref } from "react";

/** The app's "Next" block. The state card draws it only beside its prose. */
export function NextStep({
  html,
  className = "",
  proseRef,
}: {
  html: string;
  /** For the swap when the step changes. */
  className?: string;
  proseRef?: Ref<HTMLDivElement>;
}) {
  return (
    <div className="flex flex-col gap-3">
      <h3 className="m-0 text-[12px] font-medium leading-4 text-highlight">
        Next
      </h3>
      <div className="recall-prose">
        <div
          ref={proseRef}
          className={`left-off-prose min-w-0 text-[15px] font-medium leading-[22px] ${className}`}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </div>
    </div>
  );
}
