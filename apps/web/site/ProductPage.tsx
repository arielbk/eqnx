import { LazyMotion, domAnimation } from "motion/react";
import type { ReactNode } from "react";
import { DemoProvider } from "./demo/DemoProvider.tsx";
import { Closer, Story } from "./sections/Closer.tsx";
import { DocsSection } from "./sections/DocsSection.tsx";
import { Footer } from "./sections/Footer.tsx";
import { Hero } from "./sections/Hero.tsx";
import { Nav } from "./sections/Nav.tsx";
import { TasksSection } from "./sections/TasksSection.tsx";
import { TerminalSection } from "./sections/TerminalSection.tsx";

export function ProductPage() {
  return (
    <DemoProvider>
      <LazyMotion features={domAnimation} strict>
        <Nav />
        <main>
          <Hero />
          <Measure>
            <TasksSection />
            <DocsSection />
            <TerminalSection />
            <Story />
            <Closer />
          </Measure>
        </main>
        <Footer />
      </LazyMotion>
    </DemoProvider>
  );
}

/** The page's width. The menu, the gradient and the footer break it. */
function Measure({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-[1440px]">{children}</div>;
}
