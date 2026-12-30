import { HeroWindows } from "./HeroWindows.tsx";
import { InstallCommand } from "./InstallCommand.tsx";
import "./hero.css";

export function Hero() {
  return (
    <section className="hero">
      <div className="hero-inner">
        <h1 className="hero-title">
          Close the session.
          <br />
          EQNX keeps <br className="md:hidden" />
          your place.
        </h1>
        <p className="hero-text">
          Stop explaining to your coding agent where you left off. EQNX keeps a
          task list you both share: what’s done, and what’s next. Start a new
          session any day, and carry on.
        </p>
        <HeroWindows />
        <div className="hero-install">
          <InstallCommand
            from="hero"
            note="Free and open source. No account needed."
          />
        </div>
      </div>
    </section>
  );
}
