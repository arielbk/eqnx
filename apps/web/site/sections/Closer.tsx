import { InstallCommand } from "./InstallCommand.tsx";
import { BODY } from "./type.ts";

export function Closer() {
  return (
    <section className="flex flex-col gap-10 px-(--site-gutter) pt-32 pb-20 md:pt-[184px] md:pb-[104px] lg:flex-row lg:items-end lg:justify-between">
      <div className="flex max-w-[620px] flex-col gap-4">
        <h2 className="m-0 text-[32px] leading-[38px] md:text-[44px] md:leading-[50px] font-bold tracking-[-0.035em] text-heading">
          It runs on your machine.
        </h2>
        <p className={BODY}>
          No account needed. Sign in if you want your tasks on another computer,
          encrypted with your key.
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-start gap-2.5 lg:w-[376px]">
        <InstallCommand />
        <p className="m-0 text-[14px] leading-5 text-[#8a95a3]">
          Open source, MIT. Best on macOS today.
        </p>
      </div>
    </section>
  );
}
