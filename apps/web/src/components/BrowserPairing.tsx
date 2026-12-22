import { useEffect, useState } from "react";
import { HttpError, type TraceDataSource } from "../lib/trace-data-source.ts";
import {
  ActionRow,
  ConnectIntro,
  FirstVisitView,
  NotRunningView,
  Step,
  Steps,
  TerminalBlock,
  TextAction,
} from "./ConnectViews.tsx";
import { StepFade } from "./ui/StepFade.tsx";

type State =
  | { phase: "preparing" }
  | { phase: "waiting"; code: string; expiresAt: number }
  | { phase: "stopped"; message: string; unavailable: boolean };

/** The command contains only a request identifier. The claim secret stays in this tab. */
export function BrowserPairing({
  source,
  onApproved,
  setupCommand = "eqnx setup",
}: {
  source: TraceDataSource;
  onApproved: () => Promise<void>;
  setupCommand?: string;
}) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<State>({ phase: "preparing" });
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const requestSignal = () =>
      AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]);
    async function start() {
      setState({ phase: "preparing" });
      try {
        if (!source.beginPairing || !source.pollPairing)
          throw new Error("Pairing unavailable");
        const request = await source.beginPairing(requestSignal());
        if (controller.signal.aborted) return;
        setState({
          phase: "waiting",
          code: request.code,
          expiresAt: request.expiresAt,
        });
        async function poll() {
          try {
            if (Date.now() >= request.expiresAt)
              throw new HttpError(410, "Expired");
            const approved = await source.pollPairing!(
              request.secret,
              requestSignal(),
            );
            if (controller.signal.aborted) return;
            if (approved) {
              await onApproved();
              return;
            }
            timer = setTimeout(() => void poll(), 1_000);
          } catch (error) {
            stop(error);
          }
        }
        timer = setTimeout(() => void poll(), 1_000);
      } catch (error) {
        stop(error);
      }
    }
    function stop(error: unknown) {
      if (controller.signal.aborted) return;
      setState({
        phase: "stopped",
        unavailable: !(error instanceof HttpError),
        message:
          error instanceof HttpError && error.status === 410
            ? "This command has expired. Get a new command to continue."
            : error instanceof HttpError && error.status === 429
              ? "There are several pairing requests waiting. Wait a few minutes, then get a new command."
              : "EQNX isn’t running on this Mac.",
      });
    }
    void start();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [source, onApproved, attempt]);

  if (state.phase === "preparing")
    return <FirstVisitView checking onRequestAccess={() => {}} />;
  if (state.phase === "stopped") {
    if (state.unavailable)
      return (
        <NotRunningView
          setupCommand={setupCommand}
          onRetry={() => setAttempt((value) => value + 1)}
        />
      );
    return (
      <StepFade name="pairing-stopped">
        <ConnectIntro
          eyebrow="EQNX is running"
          title="Get a new command to let this browser in."
          description={<span role="status">{state.message}</span>}
        />
        <ActionRow>
          <TextAction onClick={() => setAttempt((value) => value + 1)}>
            Get pairing command
          </TextAction>
        </ActionRow>
      </StepFade>
    );
  }
  const minutes = Math.max(
    1,
    Math.round((state.expiresAt - Date.now()) / 60_000),
  );
  return (
    <StepFade name="pairing">
      <ConnectIntro
        eyebrow="EQNX is running"
        title="Let this browser in from Terminal."
        description="Run this on this Mac. The page opens your tasks as soon as you approve."
      />
      <TerminalBlock commands={[`eqnx pair ${state.code}`]} />
      <Steps>
        <Step status="done">EQNX installed and running</Step>
        <Step
          status="waiting"
          trailing={
            <span className="text-[13px]/4 text-subtle">
              Code lasts {minutes} min
            </span>
          }
        >
          <span role="status">Waiting for you to approve it…</span>
        </Step>
      </Steps>
    </StepFade>
  );
}
