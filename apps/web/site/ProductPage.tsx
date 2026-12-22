import type { ReactNode } from "react";
import { DemoProvider } from "./demo/DemoProvider.tsx";
import { Closer } from "./sections/Closer.tsx";
import { DocsSection } from "./sections/DocsSection.tsx";
import { Footer } from "./sections/Footer.tsx";
import { Hero } from "./sections/Hero.tsx";
import { Nav } from "./sections/Nav.tsx";
import { RecallSection } from "./sections/RecallSection.tsx";
import { SessionsShowcase } from "./sections/SessionsShowcase.tsx";
import { TaskDemo } from "./sections/TaskDemo.tsx";

export function ProductPage() {
  return (
    <DemoProvider>
      <Nav />
      <main>
        <Measure>
          <Hero />
        </Measure>
        <TaskDemo />
        <Measure>
          <DocsSection />
          <SessionsShowcase />
        </Measure>
        <RecallSection />
        <Measure>
          <Closer />
        </Measure>
      </main>
      <Footer />
    </DemoProvider>
  );
}

/** The page's column. The menu, the demo, the prompt and the footer break it. */
function Measure({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-[1440px]">{children}</div>;
}
