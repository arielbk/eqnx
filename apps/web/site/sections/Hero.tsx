import { InstallCommand } from "./InstallCommand.tsx";
import { BODY } from "./type.ts";

export function Hero() {
  return (
    <section className="flex flex-col gap-7 px-(--site-gutter) pt-12 pb-12 md:gap-7 md:pt-24 md:pb-[72px]">
      <h1 className="m-0 text-[clamp(40px,calc(22px+2.5vw),64px)] leading-[1.08] font-bold tracking-[-0.043em] text-balance text-heading">
        Everything your agents need{" "}
        <br className="hidden md:block" />
        for a task, in one place.
      </h1>
      <div className="flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between lg:gap-6">
        <p className={`${BODY} max-w-[640px]`}>
          <span className="md:hidden">
            The plan, the decisions and every session, for Claude Code, Codex,
            Cursor and Copilot.
          </span>
          <span className="hidden md:inline">
            EQNX keeps the plan, the decisions and every session together.{" "}
            <br />
            Claude Code, Codex, Cursor and Copilot all pick up from the same
            page.
          </span>
        </p>
        <div className="lg:pb-[3px]">
          <InstallCommand />
        </div>
      </div>
    </section>
  );
}
