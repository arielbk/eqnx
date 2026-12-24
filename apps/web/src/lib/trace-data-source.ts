import {
  createContext,
  createElement,
  useContext,
  type ReactNode,
} from "react";

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export type TraceDataSourceCapabilities = Readonly<{
  taskDetails: boolean;
  /** Archive, unarchive, pin and unpin: a task's own board metadata. */
  taskMutations: boolean;
  /** Document edits and moves, which change files on the machine's disk. */
  docEdits: boolean;
  /** Export downloads, which pull whole tasks and transcripts out at once. */
  taskExports: boolean;
  /** The account this machine syncs with. */
  account: boolean;
  accountSignOut: boolean;
  sync: boolean;
  /** Being unlocked by another of the account's machines, and unlocking one —
   * the alternative to typing a recovery key. */
  keyTransfer: boolean;
  /** Declining "looks done". Offering it is pointless without this, so a
   * source that says false never shows the suggestion. */
  archiveSuggestions?: boolean;
  /** Listing and disconnecting the apps an account has let in. */
  connectedApps?: boolean;
  /** Unused; still set by the product page's demo source. */
  requiresConnection?: boolean;
}>;

/**
 * Thrown when the board asks a source for something it does not offer. It is
 * not an HTTP failure: the request is refused before it leaves the browser, so
 * a withheld capability cannot be reached by calling past a hidden control.
 */
export class UnsupportedOperationError extends Error {
  constructor(public readonly capability: keyof TraceDataSourceCapabilities) {
    super(`This board does not offer "${capability}"`);
    this.name = "UnsupportedOperationError";
  }
}

export interface TraceDataSource {
  readonly key: string;
  readonly capabilities: TraceDataSourceCapabilities;
  /** It reads a server rather than this machine, so nothing it lists can be
   * opened, resumed or found here. */
  readonly remote?: boolean;
  /** How often an open board asks for changes; a local one asks often. */
  readonly refreshIntervalMs?: number;
  request(path: string, init?: RequestInit): Promise<Response>;
  /** Unused; still set by the product page's demo source. */
  readonly protocolVersion?: number;
  readonly connectAutomatically?: boolean;
  connect?(): Promise<unknown>;
}

const SAME_ORIGIN_CAPABILITIES: TraceDataSourceCapabilities = {
  taskDetails: true,
  taskMutations: true,
  docEdits: true,
  taskExports: true,
  account: true,
  accountSignOut: true,
  sync: true,
  keyTransfer: true,
  archiveSuggestions: true,
};

/**
 * The capability each API path needs, so a call is gated by the same flags
 * that gate the affordance. The task list is the base of every source and needs
 * none. Order matters: a doc checkbox write lives under the docs path but is an
 * edit, not a read.
 */
export function requiredCapability(
  path: string,
): keyof TraceDataSourceCapabilities | null {
  const route = path.split("?", 1)[0] ?? path;
  if (/^\/api\/tasks\/[^/]+\/docs\/(checkbox|move)$/.test(route))
    return "docEdits";
  if (/^\/api\/tasks\/[^/]+\/export$/.test(route)) return "taskExports";
  if (/^\/api\/tasks\/[^/]+\/dismiss-archive-suggestion$/.test(route))
    return "archiveSuggestions";
  if (/^\/api\/tasks\/[^/]+\/(archive|unarchive|pin|unpin)$/.test(route))
    return "taskMutations";
  if (/^\/api\/tasks\/[^/]+\/(timeline|docs)$/.test(route)) {
    return "taskDetails";
  }
  if (
    route === "/api/connected-apps" ||
    route.startsWith("/api/connected-apps/")
  ) {
    return "connectedApps";
  }
  if (route === "/api/sync" || route.startsWith("/api/sync/")) return "sync";
  if (
    route === "/api/local-auth/transfers" ||
    route.startsWith("/api/local-auth/transfers/") ||
    /^\/api\/local-auth\/login\/[^/]+\/transfer(\/cancel)?$/.test(route)
  ) {
    return "keyTransfer";
  }
  if (route === "/api/local-auth/logout") return "accountSignOut";
  if (route === "/api/config" || route.startsWith("/api/local-auth")) {
    return "account";
  }
  return null;
}

/** The bundled board, reading the EQNX process that served it. */
export class SameOriginTraceSource implements TraceDataSource {
  readonly key = "same-origin";
  readonly capabilities = SAME_ORIGIN_CAPABILITIES;

  request(path: string, init?: RequestInit): Promise<Response> {
    return init ? fetch(path, init) : fetch(path);
  }
}

export const defaultTraceDataSource: TraceDataSource =
  new SameOriginTraceSource();

const TraceDataSourceContext = createContext<TraceDataSource>(
  defaultTraceDataSource,
);

export function TraceDataSourceProvider({
  source,
  children,
}: {
  source: TraceDataSource;
  children?: ReactNode;
}) {
  return createElement(
    TraceDataSourceContext.Provider,
    { value: source },
    children,
  );
}

export function useTraceDataSource(): TraceDataSource {
  return useContext(TraceDataSourceContext);
}
