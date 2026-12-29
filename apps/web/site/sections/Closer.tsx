import { InstallCommand } from "./InstallCommand.tsx";
import { Row } from "./Row.tsx";

const PROSE =
  "m-0 text-[18px] leading-[29px] md:text-[20px] md:leading-[33px] text-[#dce2e8]";

export function Story() {
  return (
    <Row
      top
      title={
        <>
          I built it <br />
          for myself.
        </>
      }
    >
      <div className="flex flex-col gap-4 md:gap-5">
        <p className={PROSE}>
          Agents lose track in long sessions, so I started a fresh one every
          time. That worked better, but I kept re-explaining what we’d already
          done. It was worst when I came back to something after working on
          something else.
        </p>
        <p className={PROSE}>
          And with agents, you can be working on a million things at once. I
          wanted one place to keep track of it all. I’ve used EQNX for my own
          work since May.
        </p>
      </div>
    </Row>
  );
}

/** The last word before the footer. */
export function Closer() {
  return (
    <div className="pb-12 md:pb-[72px]">
      <Row
        top
        title={
          <>
            Try it on what <br />
            you’re doing now.
          </>
        }
      >
        <InstallCommand
          from="closer"
          large
          note="Free and open source. Your tasks stay on your computer unless you sign in."
        />
      </Row>
    </div>
  );
}
