import { InstallCommand } from "./InstallCommand.tsx";

export function Hero() {
  return (
    <section className="flex flex-col gap-6 px-(--site-gutter) pt-[72px] md:gap-8 md:pt-[88px]">
      <h1 className="m-0 text-[clamp(34px,calc(28px+3.06vw),72px)] leading-[1.085] font-bold tracking-[-0.045em] text-heading">
        Close the session.
        <br />
        EQNX keeps <br className="md:hidden" />
        your place.
      </h1>
      <div className="flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
        <p className="m-0 max-w-[640px] text-[18px] leading-7 text-[#c3cbd4] md:text-[20px] md:leading-8">
          EQNX is a task list that you and your coding agents share. Come back
          any day, in Claude Code, Codex, Cursor or Copilot, and carry on where
          you stopped.
        </p>
        <div className="shrink-0">
          <InstallCommand
            from="hero"
            note="Free and open source. No account needed."
          />
        </div>
      </div>
    </section>
  );
}
