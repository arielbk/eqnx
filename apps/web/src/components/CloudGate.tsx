import { useState } from "react";
import type { CloudSession, CloudSessionState } from "../lib/cloud-session.ts";
import { ABOUT_URL } from "./CloudAccountMenu.tsx";
import {
  ActionRow,
  ConnectIntro,
  ConnectShell,
  TextAction,
} from "./ConnectViews.tsx";
import {
  SkeletonLine,
  SkeletonReveal,
  useSkeletonReveal,
} from "./SkeletonReveal.tsx";
import { StepFade } from "./ui/StepFade.tsx";

const QUIET_LINK =
  "inline-flex min-h-11 items-center text-[13px]/4 no-underline hover:underline";

/** Cloud is by invitation, so there is always a way on that needs no account. */
function NoAccountLink() {
  return (
    // Links take the colour around them.
    <span className="text-text-muted">
      <a className={QUIET_LINK} href={ABOUT_URL}>
        Use EQNX without an account
      </a>
    </span>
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
          <Checking />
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

/** The outline of the messages below, one of which may be next. */
function Checking() {
  const reveal = useSkeletonReveal(false);
  return (
    <div role="status" aria-label="Checking your account">
      <SkeletonReveal
        state={reveal}
        skeleton={
          <div className="flex flex-col gap-3.5">
            <SkeletonLine line="h-9" bar="h-5" width="62%" />
            <SkeletonLine line="h-6" width="84%" />
          </div>
        }
      >
        {null}
      </SkeletonReveal>
    </div>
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
        <NoAccountLink />
      </ActionRow>
    </>
  );
}

function NotOpen({ session }: { session: CloudSession }) {
  const [failed, setFailed] = useState(false);
  return (
    <>
      <ConnectIntro
        title="EQNX Cloud isn’t open yet"
        description="Your account isn’t on the list. EQNX still works on your computer without an account."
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
        <NoAccountLink />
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
