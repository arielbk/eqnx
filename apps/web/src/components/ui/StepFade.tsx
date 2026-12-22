import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ReactNode,
  type RefObject,
} from "react";
import { cn } from "../../lib/utils.ts";
import "./bridge.css";

const LastStep = createContext<RefObject<string | null> | null>(null);

/**
 * The place where the steps of one flow take turns. It remembers which was
 * shown last, because a step often mounts in a different component.
 */
export function StepFadeGroup({ children }: { children: ReactNode }) {
  const last = useRef<string | null>(null);
  return <LastStep.Provider value={last}>{children}</LastStep.Provider>;
}

/**
 * One step. It fades in when it replaces a step of another name, and is simply
 * there when it comes first. It can be used at once; nothing waits for the fade.
 */
export function StepFade({
  name,
  ...props
}: { name: string } & ComponentPropsWithoutRef<"div">) {
  return <Step key={name} name={name} {...props} />;
}

function Step({
  name,
  className,
  ...props
}: { name: string } & ComponentPropsWithoutRef<"div">) {
  const last = useContext(LastStep);
  const [replaces] = useState(
    () => last !== null && last.current !== null && last.current !== name,
  );
  useEffect(() => {
    if (last) last.current = name;
  }, [last, name]);
  return <div className={cn(replaces && "t-step-fade", className)} {...props} />;
}
