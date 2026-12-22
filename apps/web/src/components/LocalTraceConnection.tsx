import { Cable } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  DEFAULT_HOSTED_WEB_ORIGIN,
  TRACE_PROTOCOL_VERSION,
  type TraceConnection,
} from "@trace/core/browser";
import { HttpError, useTraceDataSource } from "../lib/trace-data-source.ts";
import { useConnectionHealth } from "../lib/connection-recovery.ts";
import { BrowserPairing } from "./BrowserPairing.tsx";
import {
  ActionRow,
  ConnectIntro,
  ConnectShell,
  FirstVisitView,
  NotRunningView,
  TerminalBlock,
  TextAction,
  UnsupportedBrowserView,
} from "./ConnectViews.tsx";
import { ThemeSwitch } from "./ThemeSwitch.tsx";
import { Dropdown, DropdownContent, DropdownTrigger } from "./ui/Dropdown.tsx";
import { StepFade } from "./ui/StepFade.tsx";

type ConnectionState =
  | { phase: "idle" }
  | { phase: "connecting" }
  | { phase: "connected" }
  | { phase: "failed"; failure: ConnectionFailure };

export type ConnectionFailure = {
  kind: "unavailable" | "unpaired" | "blocked" | "incompatible";
  /** The short line above the headline. */
  eyebrow: string;
  title: string;
  description: string;
  /** For an incompatible EQNX: whether updating it on the Mac is the fix. */
  action?: "update";
  /** Quiet mono detail beside "Check again", such as the versions involved. */
  detail?: string;
};

export function supportsLocalTraceBridge(userAgent: string): boolean {
  const mobileApple = /\b(iPhone|iPad|iPod)\b/i.test(userAgent);
  const safari =
    /Safari\//i.test(userAgent) &&
    !/(Chrome|Chromium|CriOS|Edg|FxiOS)\//i.test(userAgent);
  return !mobileApple && !safari;
}

export function validateTraceConnection(
  connection: TraceConnection,
): ConnectionFailure | null {
  if (
    connection?.service !== "trace" ||
    typeof connection.protocolVersion !== "number"
  ) {
    return {
      kind: "incompatible",
      eyebrow: "Update needed",
      title: "Something on this Mac answered, but not as EQNX.",
      description: "Update EQNX and run setup again, then check again.",
      action: "update",
    };
  }

  if (connection.protocolVersion !== TRACE_PROTOCOL_VERSION) {
    const detail = `this Mac speaks v${connection.protocolVersion} · site needs v${TRACE_PROTOCOL_VERSION}`;
    return connection.protocolVersion < TRACE_PROTOCOL_VERSION
      ? {
          kind: "incompatible",
          eyebrow: "Update needed",
          title: "EQNX on this Mac is older than this site.",
          description: "Update it, then run setup again to restart it.",
          action: "update",
          detail,
        }
      : {
          kind: "incompatible",
          eyebrow: "Reload needed",
          title: "This site is older than EQNX on this Mac.",
          description:
            "Reload this page to pick up the latest site, then check again.",
          detail,
        };
  }

  return null;
}

export function connectionFailure(error: unknown): ConnectionFailure {
  // A 401 is EQNX answering, so it is the one failure the viewer cannot fix by
  // starting EQNX or granting network access — this browser simply holds no
  // bridge credential, and only a fresh pairing link mints one.
  if (error instanceof HttpError && error.status === 401) {
    return {
      kind: "unpaired",
      eyebrow: "Not paired",
      title: "This browser isn’t paired with EQNX",
      description:
        "EQNX is running on this device but has not given this browser access. Run `eqnx pair` on this device and open the pairing link it prints to connect.",
    };
  }

  if (error instanceof HttpError && error.status === 403) {
    return {
      kind: "blocked",
      eyebrow: "Blocked",
      title: "EQNX on this Mac doesn’t let this site in.",
      description:
        "It only answers the sites it was set up for. Run setup again from this address, then check again.",
    };
  }

  return {
    kind: "unavailable",
    eyebrow: "EQNX isn’t running on this Mac",
    title: "Connect this browser to EQNX on your Mac.",
    description:
      "Make sure EQNX is running on this Mac. If your browser asks for local-network access, allow it, then check again.",
  };
}

/**
 * The gate in front of the hosted board: it explains the local connection, asks
 * for it once, and reports why it could not be made.
 *
 * It is laid out as an ordinary board page rather than a centred splash — the
 * same left column, title scale, and subtitle rhythm the task list uses — so a
 * viewer who lands here first sees the product they are about to enter.
 */
export function LocalTraceConnection({
  children,
  connect,
  userAgent = navigator.userAgent,
}: {
  children: ReactNode;
  connect?: () => Promise<TraceConnection>;
  userAgent?: string;
}) {
  const source = useTraceDataSource();
  const supported = supportsLocalTraceBridge(userAgent);
  const [state, setState] = useState<ConnectionState>({ phase: "idle" });
  const origin = bridgeOrigin(source);
  const setupCommand =
    window.location.origin === DEFAULT_HOSTED_WEB_ORIGIN
      ? "eqnx setup"
      : `TRACE_WEB_ORIGIN='${window.location.origin.replaceAll("'", "'\\''")}' eqnx setup`;

  const attemptedAutomaticConnection = useRef(false);
  // The first visit waits for "Request access" so the browser's local-network
  // prompt answers a click, unless that permission is already granted.
  const [requested, setRequested] = useState(false);
  useEffect(() => {
    if (!supported) return;
    let cancelled = false;
    navigator.permissions
      ?.query({ name: "local-network-access" as PermissionName })
      .then((status) => {
        if (!cancelled && status.state === "granted") setRequested(true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [supported]);
  const handleConnect = useCallback(async () => {
    attemptedAutomaticConnection.current = true;
    setState({ phase: "connecting" });
    try {
      const connection = await (connect ? connect() : source.connect());
      const failure = validateTraceConnection(connection);
      setState(failure ? { phase: "failed", failure } : { phase: "connected" });
    } catch (error) {
      setState({ phase: "failed", failure: connectionFailure(error) });
    }
  }, [connect, source]);

  useEffect(() => {
    if (
      supported &&
      source.connectAutomatically &&
      !attemptedAutomaticConnection.current
    ) {
      attemptedAutomaticConnection.current = true;
      void handleConnect();
    }
  }, [handleConnect, source.connectAutomatically, supported]);

  useEffect(() => {
    if (!supported) return;
    // Opening a pairing link in this tab may change only the URL fragment,
    // leaving this gate mounted. Treat that link like an initial paired visit.
    const onPairingLink = () => {
      if (
        new URLSearchParams(window.location.hash.slice(1)).has("trace-pair") &&
        source.connectAutomatically
      ) {
        void handleConnect();
      }
    };
    window.addEventListener("hashchange", onPairingLink);
    return () => window.removeEventListener("hashchange", onPairingLink);
  }, [handleConnect, source, supported]);

  useEffect(() => {
    if (!supported || state.phase === "connected" || !origin) return;
    const onBrowserPaired = (event: StorageEvent) => {
      if (event.key === `trace.bridgeCredential:${origin}` && event.newValue) {
        void handleConnect();
      }
    };
    window.addEventListener("storage", onBrowserPaired);
    return () => window.removeEventListener("storage", onBrowserPaired);
  }, [handleConnect, origin, state.phase, supported]);

  if (state.phase === "connected") return children;

  let view: ReactNode;
  if (!supported) {
    view = <UnsupportedBrowserView />;
  } else if (state.phase === "failed" && state.failure.kind === "unavailable") {
    view = (
      <NotRunningView setupCommand={setupCommand} onRetry={handleConnect} />
    );
  } else if (state.phase === "failed" && state.failure.kind !== "unpaired") {
    const { failure } = state;
    const updating =
      failure.kind === "incompatible" && failure.action === "update";
    view = (
      <StepFade name={failure.title}>
        <ConnectIntro
          eyebrow={failure.eyebrow}
          tone="warn"
          title={failure.title}
          description={failure.description}
        />
        {failure.kind === "blocked" || updating ? (
          <TerminalBlock
            commands={
              updating
                ? ["npm install -g @eqnx/cli@latest", "eqnx setup"]
                : [setupCommand]
            }
          />
        ) : null}
        <ActionRow detail={failure.detail ?? origin}>
          <TextAction onClick={() => void handleConnect()}>
            Check again
          </TextAction>
        </ActionRow>
      </StepFade>
    );
  } else if (state.phase === "connecting") {
    view = <FirstVisitView checking onRequestAccess={() => {}} />;
  } else if (state.phase === "failed" || requested) {
    // A rejected credential (401) or a fresh request both go to pairing.
    view = (
      <BrowserPairing
        source={source}
        onApproved={handleConnect}
        setupCommand={setupCommand}
      />
    );
  } else {
    view = <FirstVisitView onRequestAccess={() => setRequested(true)} />;
  }

  return <ConnectShell>{view}</ConnectShell>;
}

/** The loopback address a local source is pointed at, for display only. */
function bridgeOrigin(source: { key: string }): string | undefined {
  return source.key.startsWith("local:")
    ? source.key.slice("local:".length)
    : undefined;
}

/**
 * The hosted board's header control, standing where the local board's account
 * button stands and wearing the same circular shape. It shares the recovery
 * banner’s live state. The trigger carries no permanent indicator dot; the
 * connection details wait in the popover.
 */
export function LocalConnectionBadge() {
  const source = useTraceDataSource();
  const origin = bridgeOrigin(source);
  const { status, loss } = useConnectionHealth();
  const connected = status === "healthy";
  const statusLabel = connected
    ? "Connected locally"
    : status === "recovering"
      ? "Reconnecting…"
      : loss?.kind === "revoked"
        ? "Access revoked"
        : loss?.kind === "outdated"
          ? "Update needed"
          : "Not connected";

  return (
    <Dropdown>
      <DropdownTrigger
        className="t-control relative inline-flex items-center justify-center size-8 rounded-full border border-border bg-surface text-text hover:text-accent hover:border-border-strong cursor-pointer"
        aria-label={`Connection — ${connected ? "connected to EQNX on this device" : statusLabel.toLowerCase()}`}
        data-connection-state={connected ? "connected" : status}
      >
        <Cable size={16} aria-hidden="true" />
      </DropdownTrigger>
      <DropdownContent
        aria-label="Connection"
        origin="top-right"
        align="end"
        sideOffset={8}
        className="w-64 text-caption text-text"
      >
        <div className="flex items-center gap-2.5 px-3 py-2.5">
          <span className="inline-flex items-center justify-center size-7 shrink-0 rounded-full bg-chip-bg text-text-muted">
            <Cable size={15} aria-hidden="true" />
          </span>
          <span className="min-w-0 flex flex-col">
            <span className="truncate font-semibold text-text">
              This device
            </span>
            {origin ? (
              <span className="truncate font-mono text-meta text-text-muted">
                {origin}
              </span>
            ) : null}
          </span>
        </div>
        {/* The state's own dot leads the line, the same shape the account
            popover uses for its sync block. */}
        <div className="flex flex-col gap-1 border-t border-border-subtle px-3 py-2.5">
          <span className="flex items-start gap-2">
            <span
              className={`mt-1.5 size-2 shrink-0 rounded-full ${connected ? "bg-accent" : "bg-warning"}`}
              aria-hidden="true"
            />
            <span className="min-w-0 text-text-muted">{statusLabel}</span>
          </span>
          {!connected ? (
            <span className="pl-4 text-meta leading-relaxed text-text-muted">
              The connection is interrupted. The board is showing previously
              loaded information.
            </span>
          ) : null}
        </div>
        <div className="flex flex-col gap-1.5 border-t border-border-subtle px-3 py-2.5">
          <p className="m-0 text-meta text-text-muted">Theme</p>
          <ThemeSwitch />
        </div>
      </DropdownContent>
    </Dropdown>
  );
}
