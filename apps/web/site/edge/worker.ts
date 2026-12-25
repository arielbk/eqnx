/**
 * Runs in front of `/` on eqnx.ai, and nowhere else (`public/_routes.json`).
 * A browser that uses the app goes straight to it; everyone else gets the page.
 *
 * The site build writes this to `dist-site/_worker.js`. It is not a Pages
 * `functions/` folder because the board deploys from the same directory and
 * would ship that too. Keep it free of imports, so the output is one file.
 */
const APP = "https://app.eqnx.ai/";
/** Set by sign-in and cleared by sign-out. It says nothing about who. */
const APP_COOKIE = "eqnx_app=1";

/** Pages does not promise `_headers` on a worker's answers. Keep in step. */
const PAGE_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
};

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (new URL(request.url).pathname !== "/") return env.ASSETS.fetch(request);

    if (usesApp(request)) {
      return new Response(null, {
        status: 302,
        headers: {
          ...PAGE_HEADERS,
          Location: APP,
          "Cache-Control": "private, no-store",
          Vary: "Cookie",
        },
      });
    }

    const page = await env.ASSETS.fetch(request);
    const response = new Response(page.body, page);
    for (const [name, value] of Object.entries(PAGE_HEADERS))
      response.headers.set(name, value);
    // The browser may keep the page but has to ask again, or signing in would
    // not take effect. No shared cache may keep it.
    response.headers.set("Cache-Control", "private, no-cache");
    response.headers.append("Vary", "Cookie");
    return response;
  },
};

function usesApp(request: Request): boolean {
  return (request.headers.get("Cookie") ?? "")
    .split(";")
    .some((pair) => pair.trim() === APP_COOKIE);
}
