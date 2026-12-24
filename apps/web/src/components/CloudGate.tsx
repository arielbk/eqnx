import { useState } from "react";
import type { CloudSession, CloudSessionState } from "../lib/cloud-session.ts";
import { ABOUT_URL } from "./CloudAccountMenu.tsx";
import {
  ActionRow,
  ConnectIntro,
  ConnectShell,
  TerminalBlock,
  TextAction,
} from "./ConnectViews.tsx";
import { StepFade } from "./ui/StepFade.tsx";

const QUIET_LINK =
  "inline-flex min-h-11 items-center text-[13px]/4 text-text-muted no-underline hover:text-heading hover:underline";

function AboutLink() {
  return (
    <a className={QUIET_LINK} href={ABOUT_URL}>
      About EQNX
    </a>
  );
}

/** Everything the hosted board can say before it has an account to show. */
export function CloudGate({
  session,
  state,
}: {
  session: CloudSession;
  state: Exclude<CloudSessionState, { status: "signed-in" }>;
}) {
  return (
    <ConnectShell>
      <StepFade name={state.status}>
        {state.status === "loading" ? (
          <p role="status" className="doc-loading m-0 text-text-muted">
            Loading your tasks…
          </p>
        ) : state.status === "signed-out" ? (
          <SignedOut session={session} />
        ) : state.status === "not-open" ? (
          <NotOpen session={session} />
        ) : (
          <Unavailable session={session} state={state} />
        )}
      </StepFade>
    </ConnectShell>
  );
}

function SignedOut({ session }: { session: CloudSession }) {
  return (
    <>
      <ConnectIntro
        eyebrow="Signed out"
        title="Sign in to see your tasks."
        description="Your tasks and docs, on any device, without your computer being on."
      />
      <ActionRow>
        <a
          href={session.signInUrl}
          className="t-control inline-flex min-h-11 items-center rounded-control border border-transparent bg-accent-soft px-5 text-caption font-semibold text-accent no-underline hover:border-accent"
        >
          Sign in
        </a>
        <AboutLink />
      </ActionRow>
    </>
  );
}

function NotOpen({ session }: { session: CloudSession }) {
  const [failed, setFailed] = useState(false);
  return (
    <>
      <ConnectIntro
        eyebrow="Not open yet"
        title="Your account doesn’t have access yet."
        description="Nothing is broken: signing in worked, but this site isn’t open to everyone. EQNX still works on your computer without an account, and your tasks stay there."
      />
      <TerminalBlock
        commands={["npm install -g @eqnx/cli", "eqnx setup", "eqnx board"]}
      />
      <ActionRow>
        <TextAction
          onClick={() => {
            setFailed(false);
            session.signOut().catch(() => setFailed(true));
          }}
        >
          Use another account
        </TextAction>
        <AboutLink />
      </ActionRow>
      {failed ? (
        <p role="alert" className="m-0 text-[13px]/5 text-danger">
          Couldn’t sign out. Try again.
        </p>
      ) : null}
    </>
  );
}

function Unavailable({
  session,
  state: { reason, checking },
}: {
  session: CloudSession;
  state: Extract<CloudSessionState, { status: "unavailable" }>;
}) {
  return (
    <>
      <ConnectIntro
        eyebrow="Can’t connect"
        tone="warn"
        title={
          reason === "network"
            ? "Couldn’t reach EQNX."
            : "EQNX had a problem answering."
        }
        description={
          reason === "network"
            ? "Check your connection. You haven’t been signed out."
            : "This one is on our side. You haven’t been signed out, and your tasks are safe."
        }
      />
      <ActionRow>
        <TextAction disabled={checking} onClick={() => void session.retry()}>
          {checking ? "Trying again…" : "Try again"}
        </TextAction>
      </ActionRow>
    </>
  );
}
