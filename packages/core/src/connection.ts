/** The cloud board. */
export const DEFAULT_HOSTED_WEB_ORIGIN = "https://app.eqnx.ai";

export const TRACE_PROTOCOL_VERSION = 1;

/** The operations the handshake says a client may perform. */
export type TraceCapability =
  | "taskDetails"
  | "taskMutations"
  | "docEdits"
  | "taskExports"
  | "account"
  | "accountSignOut"
  | "sync"
  /** @deprecated Never advertised; the board still asks about it. */
  | "keyTransfer";

/** Everything the bundled board, served by this very process, may do. */
const SAME_ORIGIN_CAPABILITIES: readonly TraceCapability[] = [
  "taskDetails",
  "taskMutations",
  "docEdits",
  "taskExports",
  "account",
  "accountSignOut",
  "sync",
];

/** @deprecated Nothing advertises this; the web app's tests still use it. */
export const HOSTED_CAPABILITIES: readonly TraceCapability[] = [
  "taskDetails",
  "taskMutations",
  "account",
  "accountSignOut",
  "sync",
];

/** @deprecated The web app still reads it for runtimes older than the handshake. */
export const LEGACY_HOSTED_CAPABILITIES: readonly TraceCapability[] = [
  "taskDetails",
  "taskMutations",
];

/** The deliberately small, database-free handshake exposed by local EQNX. */
export type TraceConnection = {
  service: "trace";
  protocolVersion: typeof TRACE_PROTOCOL_VERSION;
  /** The EQNX runtime answering, so a client can name it when reporting a
   * mismatch. Informational: the protocol version is the compatibility gate.
   * Optional on the wire, because a runtime predating capability negotiation
   * sends neither field and a client must still read what it did send. */
  runtimeVersion?: string;
  capabilities?: readonly TraceCapability[];
};

export function traceConnection(options?: {
  runtimeVersion?: string;
}): TraceConnection {
  return {
    service: "trace",
    protocolVersion: TRACE_PROTOCOL_VERSION,
    runtimeVersion: options?.runtimeVersion ?? "0.0.0",
    capabilities: SAME_ORIGIN_CAPABILITIES,
  };
}
