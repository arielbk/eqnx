import { InstallCommand } from "./InstallCommand.tsx";

export function Hero() {
  return (
    <section className="flex flex-col gap-7 px-(--site-gutter) pt-14 pb-14 md:gap-9 md:pt-[88px] md:pb-[72px]">
      <h1 className="m-0 text-[clamp(40px,5.8334vw,84px)] leading-[calc(88/84)] font-bold tracking-[-0.045em] text-balance text-heading">
        Everything your agents need{" "}
        <br className="hidden md:block" />
        for a task, in one place.
      </h1>
      <div className="flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between lg:gap-6">
        <p className="m-0 max-w-[680px] text-[18px] leading-7 text-secondary">
          EQNX keeps the plan, the decisions and every session together.{" "}
          <br className="hidden md:block" />
          Claude Code, Codex, Cursor and Copilot all pick up from the same page.
        </p>
        <div className="lg:pb-[3px]">
          <InstallCommand />
        </div>
      </div>
    </section>
  );
}
