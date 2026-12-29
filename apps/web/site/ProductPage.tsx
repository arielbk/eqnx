import type { ReactNode } from "react";
import { DemoProvider } from "./demo/DemoProvider.tsx";
import { Closer, Story } from "./sections/Closer.tsx";
import { DocsSection } from "./sections/DocsSection.tsx";
import { Footer } from "./sections/Footer.tsx";
import { Hero } from "./sections/Hero.tsx";
import { HeroTask } from "./sections/HeroTask.tsx";
import { Nav } from "./sections/Nav.tsx";
import { TasksSection } from "./sections/TasksSection.tsx";
import { TerminalSection } from "./sections/TerminalSection.tsx";

export function ProductPage() {
  return (
    <DemoProvider>
      <Nav />
      <main>
        <Measure>
          <Hero />
        </Measure>
        <HeroTask />
        <Measure>
          <TasksSection />
          <DocsSection />
          <TerminalSection />
          <Story />
          <Closer />
        </Measure>
      </main>
      <Footer />
    </DemoProvider>
  );
}

/** The page's width. The menu, the gradient and the footer break it. */
function Measure({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-[1440px]">{children}</div>;
}
