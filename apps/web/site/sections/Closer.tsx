import { InstallCommand } from "./InstallCommand.tsx";
import { BODY } from "./type.ts";

/** The last word before the footer, on the page's own left edge. */
export function Closer() {
  return (
    <section className="flex flex-col items-start gap-10 px-(--site-gutter) py-28 md:py-44">
      <div className="flex flex-col gap-5">
        <h2 className="m-0 text-[clamp(40px,5vw,72px)] leading-[1.06] font-bold tracking-[-0.04em] text-heading">
          It runs on your machine.
        </h2>
        <p className={`${BODY} max-w-[560px]`}>
          No account needed. Sign in if you want your tasks on another computer,
          encrypted with your key.
        </p>
      </div>
      <InstallCommand boxed />
    </section>
  );
}
