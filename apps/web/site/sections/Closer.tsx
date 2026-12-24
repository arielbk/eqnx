import { InstallCommand } from "./InstallCommand.tsx";
import { BODY } from "./type.ts";

/** The last word before the footer, on the page's own left edge. */
export function Closer() {
  return (
    <section className="flex flex-col items-start gap-10 px-(--site-gutter) pt-22 pb-18 md:pt-40 md:pb-32 lg:flex-row lg:items-end lg:justify-between">
      <div className="flex flex-col gap-5">
        <h2 className="m-0 text-[clamp(40px,calc(26px+2vw),60px)] leading-[1.07] font-bold tracking-[-0.04em] text-heading">
          It runs on your machine.
        </h2>
        <p className={`${BODY} max-w-[560px]`}>
          No account needed. Sign in if you want your tasks on another computer,
          encrypted with your key.
        </p>
      </div>
      {/* Not on a phone: the command has nowhere to run there. */}
      <div className="hidden shrink-0 md:block">
        <InstallCommand boxed />
      </div>
    </section>
  );
}
