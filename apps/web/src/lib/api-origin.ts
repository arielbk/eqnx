/**
 * The bundled board talks to the server it came from. A hosted build names the
 * sync server through VITE_TRACE_API_ORIGIN.
 */
export function resolveTraceApiOrigin(value: string | undefined): string {
  const configured = value?.trim();
  if (!configured) return "";

  try {
    const url = new URL(configured);
    if (
      (url.protocol !== "http:" && url.protocol !== "https:") ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    ) {
      throw new Error();
    }
    return url.origin;
  } catch {
    throw new Error("VITE_TRACE_API_ORIGIN must be an HTTP origin");
  }
}

export const traceApiOrigin = resolveTraceApiOrigin(
  import.meta.env.VITE_TRACE_API_ORIGIN,
);
