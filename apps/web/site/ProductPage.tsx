import { DemoProvider } from "./demo/DemoProvider.tsx";
import { Closer } from "./sections/Closer.tsx";
import { DocsSection } from "./sections/DocsSection.tsx";
import { Hero } from "./sections/Hero.tsx";
import { Nav } from "./sections/Nav.tsx";
import { RecallSection } from "./sections/RecallSection.tsx";
import { SessionsShowcase } from "./sections/SessionsShowcase.tsx";
import { TaskDemo } from "./sections/TaskDemo.tsx";

export function ProductPage() {
  return (
    <DemoProvider>
      <div className="mx-auto w-full max-w-[1440px]">
        <Nav />
        <main>
          <Hero />
          <TaskDemo />
          <DocsSection />
          <SessionsShowcase />
          <RecallSection />
          <Closer />
        </main>
      </div>
    </DemoProvider>
  );
}
