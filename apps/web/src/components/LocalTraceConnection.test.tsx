// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { TRACE_PROTOCOL_VERSION } from "@trace/core/browser";
import {
  HttpError,
  LocalTraceSource,
  TraceDataSourceProvider,
} from "../lib/trace-data-source.ts";
import {
  LocalConnectionBadge,
  LocalTraceConnection,
  connectionFailure,
  supportsLocalTraceBridge,
  validateTraceConnection,
} from "./LocalTraceConnection.tsx";

vi.mock("./BrowserPairing.tsx", async (importOriginal) => {
  const { TerminalBlock } = await import("./ConnectViews.tsx");
  return {
    ...await importOriginal<typeof import("./BrowserPairing.tsx")>(),
    BrowserPairing: () => <TerminalBlock commands={["eqnx pair ABCD-1234"]} />,
  };
});

beforeEach(() => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  cleanup();
});

function renderConnection(
  connect: () => Promise<{
    service: "trace";
    protocolVersion: typeof TRACE_PROTOCOL_VERSION;
  }>,
  userAgent = "Mozilla/5.0 Chrome/140.0 Safari/537.36",
) {
  return render(
    <MemoryRouter>
      <LocalTraceConnection connect={connect} userAgent={userAgent}>
        <p>Local tasks</p>
      </LocalTraceConnection>
    </MemoryRouter>,
  );
}

describe("LocalTraceConnection", () => {
  test("waits for Request access, then shows a copyable command without an unsuccessful connect step", async () => {
    const user = userEvent.setup();
    const connect = vi.fn();
    renderConnection(connect);
    expect(
      screen.getByText("Connect this browser to EQNX on your Mac."),
    ).toBeVisible();
    expect(screen.queryByText("eqnx pair ABCD-1234")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Check again" }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Request access" }));

    expect(screen.getByText("eqnx pair ABCD-1234")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Request access" }),
    ).not.toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "Copy eqnx pair ABCD-1234" }),
    );
    expect(await navigator.clipboard.readText()).toBe(
      "eqnx pair ABCD-1234",
    );
    expect(connect).not.toHaveBeenCalled();
  });

  test("wears the top bar: wordmark and theme toggle, no sidebar", () => {
    renderConnection(vi.fn());
    const bar = screen.getByTestId("top-bar");
    expect(bar).toHaveTextContent("EQNX");
    expect(
      within(bar).getByRole("button", { name: "Toggle color theme" }),
    ).toBeVisible();
    expect(
      screen.getAllByRole("button", { name: "Toggle color theme" }),
    ).toHaveLength(1);
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
  });

  test("reports a real connection failure and offers retry", async () => {
    localStorage.setItem(
      "trace.bridgeCredential:http://127.0.0.1:4317",
      "c".repeat(43),
    );
    const source = new LocalTraceSource("http://127.0.0.1:4317");
    const connect = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    render(
      <MemoryRouter>
        <TraceDataSourceProvider source={source}>
          <LocalTraceConnection connect={connect}>
            <p>Local tasks</p>
          </LocalTraceConnection>
        </TraceDataSourceProvider>
      </MemoryRouter>,
    );
    expect(
      await screen.findByText("EQNX isn’t running on this Mac"),
    ).toBeVisible();
    expect(screen.getByText("npm install -g @eqnx/cli")).toBeVisible();
    expect(screen.getByText(/eqnx setup$/)).toBeVisible();
    expect(screen.getByTestId("connection-scope")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check again" })).toBeVisible();
  });

  test("reconnects automatically when the browser already has a pairing credential", async () => {
    const source = new LocalTraceSource("http://127.0.0.1:4317");
    localStorage.setItem(source.credentialStorageKey, "c".repeat(43));
    const returningSource = new LocalTraceSource("http://127.0.0.1:4317");
    const connect = vi.fn().mockResolvedValue({
      service: "trace",
      protocolVersion: TRACE_PROTOCOL_VERSION,
    });

    render(
      <MemoryRouter>
        <TraceDataSourceProvider source={returningSource}>
          <LocalTraceConnection connect={connect}>
            <p>Local tasks</p>
          </LocalTraceConnection>
        </TraceDataSourceProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByText("Local tasks")).toBeVisible();
    expect(connect).toHaveBeenCalledOnce();
  });

  test("a missing browser credential returns to ordinary setup, not an error", async () => {
    localStorage.setItem(
      "trace.bridgeCredential:http://127.0.0.1:4317",
      "c".repeat(43),
    );
    const source = new LocalTraceSource("http://127.0.0.1:4317");
    const connect = vi
      .fn()
      .mockRejectedValue(new HttpError(401, "Authorization required"));
    render(
      <MemoryRouter>
        <TraceDataSourceProvider source={source}>
          <LocalTraceConnection connect={connect}>
            <p>Local tasks</p>
          </LocalTraceConnection>
        </TraceDataSourceProvider>
      </MemoryRouter>,
    );
    await screen.findByText("eqnx pair ABCD-1234");
    expect(screen.queryByText("Not paired")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Check again" }),
    ).not.toBeInTheDocument();
  });

  test("the original tab connects when another tab completes pairing", async () => {
    const source = new LocalTraceSource("http://127.0.0.1:4317");
    const fetch = vi.fn().mockResolvedValue(
      Response.json({
        service: "trace",
        protocolVersion: TRACE_PROTOCOL_VERSION,
      }),
    );
    vi.stubGlobal("fetch", fetch);
    render(
      <MemoryRouter>
        <TraceDataSourceProvider source={source}>
          <LocalTraceConnection>
            <p>Local tasks</p>
          </LocalTraceConnection>
        </TraceDataSourceProvider>
      </MemoryRouter>,
    );
    await act(async () => {
      localStorage.setItem(source.credentialStorageKey, "c".repeat(43));
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: source.credentialStorageKey,
          newValue: "c".repeat(43),
        }),
      );
    });
    expect(await screen.findByText("Local tasks")).toBeVisible();
    expect(fetch).toHaveBeenCalledOnce();
    expect(
      new Headers(fetch.mock.calls[0]?.[1]?.headers).get("authorization"),
    ).toBe(`Bearer ${"c".repeat(43)}`);
  });

  test("pairs when a link arrives in the already-open unpaired tab", async () => {
    const source = new LocalTraceSource("http://127.0.0.1:4317");
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ token: "c".repeat(43) }))
      .mockResolvedValueOnce(
        Response.json({
          service: "trace",
          protocolVersion: TRACE_PROTOCOL_VERSION,
        }),
      );
    vi.stubGlobal("fetch", fetch);
    render(
      <MemoryRouter>
        <TraceDataSourceProvider source={source}>
          <LocalTraceConnection userAgent="Chrome/140.0 Safari/537.36">
            <p>Local tasks</p>
          </LocalTraceConnection>
        </TraceDataSourceProvider>
      </MemoryRouter>,
    );
    expect(screen.getByRole("button", { name: "Request access" })).toBeVisible();
    try {
      await act(async () => {
        window.history.replaceState(null, "", `/#trace-pair=${"s".repeat(43)}`);
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      });
      expect(await screen.findByText("Local tasks")).toBeVisible();
      expect(window.location.hash).toBe("");
      expect(localStorage.getItem(source.credentialStorageKey)).toBe(
        "c".repeat(43),
      );
      expect(fetch).toHaveBeenCalledTimes(2);
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  test("keeps a refused origin distinct from an unpaired browser", () => {
    expect(connectionFailure(new HttpError(403, "Forbidden"))).toMatchObject({
      kind: "blocked",
    });
    expect(connectionFailure(new TypeError("Failed to fetch"))).toMatchObject({
      kind: "unavailable",
    });
  });

  test("reports an incompatible installed EQNX version", () => {
    expect(
      validateTraceConnection({
        service: "trace",
        protocolVersion: 0 as typeof TRACE_PROTOCOL_VERSION,
      }),
    ).toMatchObject({
      kind: "incompatible",
      eyebrow: "Update needed",
      title: "EQNX on this Mac is older than this site.",
      action: "update",
      detail: `this Mac speaks v0 · site needs v${TRACE_PROTOCOL_VERSION}`,
    });
  });

  test("an older EQNX on this Mac shows the update commands and both versions", async () => {
    localStorage.setItem(
      "trace.bridgeCredential:http://127.0.0.1:4317",
      "c".repeat(43),
    );
    const source = new LocalTraceSource("http://127.0.0.1:4317");
    render(
      <MemoryRouter>
        <TraceDataSourceProvider source={source}>
          <LocalTraceConnection
            connect={vi.fn().mockResolvedValue({
              service: "trace",
              protocolVersion: 0,
            })}
            userAgent="Mozilla/5.0 Chrome/140.0 Safari/537.36"
          >
            <p>Local tasks</p>
          </LocalTraceConnection>
        </TraceDataSourceProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByText("Update needed")).toBeVisible();
    expect(
      screen.getByText("EQNX on this Mac is older than this site."),
    ).toBeVisible();
    expect(screen.getByText("npm install -g @eqnx/cli@latest")).toBeVisible();
    expect(screen.getByTestId("connection-detail")).toHaveTextContent(
      `this Mac speaks v0 · site needs v${TRACE_PROTOCOL_VERSION}`,
    );
    expect(screen.getByRole("button", { name: "Check again" })).toBeVisible();
    expect(screen.queryByTestId("connection-scope")).not.toBeInTheDocument();
  });

  test("states what the site may and may not do before it is connected", () => {
    render(
      <MemoryRouter>
        <TraceDataSourceProvider
          source={new LocalTraceSource("http://127.0.0.1:4317")}
        >
          <LocalTraceConnection
            connect={vi.fn()}
            userAgent="Mozilla/5.0 Chrome/140.0 Safari/537.36"
          >
            <p>Local tasks</p>
          </LocalTraceConnection>
        </TraceDataSourceProvider>
      </MemoryRouter>,
    );

    const scope = screen.getByTestId("connection-scope");
    const column = (item: string) =>
      within(scope)
        .getByText(item)
        .closest("ul")
        ?.parentElement?.querySelector("h3")?.textContent;

    expect(column("Browse tasks, timelines and documents")).toBe(
      "On this site",
    );
    expect(column("Pin, archive and restore tasks")).toBe("On this site");
    expect(column("Ticking checkboxes in documents")).toBe(
      "Only in EQNX on your Mac",
    );
    expect(column("Exports, account and Cloud Sync")).toBe(
      "Only in EQNX on your Mac",
    );
  });

  test("names the address a failed connection tried to reach", async () => {
    localStorage.setItem(
      "trace.bridgeCredential:http://127.0.0.1:4317",
      "c".repeat(43),
    );
    const source = new LocalTraceSource("http://127.0.0.1:4317");
    render(
      <MemoryRouter>
        <TraceDataSourceProvider source={source}>
          <LocalTraceConnection
            connect={vi.fn().mockRejectedValue(new HttpError(403, "nope"))}
            userAgent="Mozilla/5.0 Chrome/140.0 Safari/537.36"
          >
            <p>Local tasks</p>
          </LocalTraceConnection>
        </TraceDataSourceProvider>
      </MemoryRouter>,
    );

    expect(
      await screen.findByText("EQNX on this Mac doesn’t let this site in."),
    ).toBeVisible();
    expect(screen.getByTestId("connection-detail")).toHaveTextContent(
      "http://127.0.0.1:4317",
    );
    expect(screen.getByRole("button", { name: "Check again" })).toBeVisible();
    expect(screen.queryByTestId("connection-scope")).not.toBeInTheDocument();
  });

  test("flags Safari and mobile Apple browsers before attempting a connection", () => {
    const safari =
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.6 Safari/605.1.15";
    expect(supportsLocalTraceBridge(safari)).toBe(false);

    renderConnection(vi.fn(), safari);
    expect(screen.getByText("Open this page in Chrome or Firefox.")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Copy link to this page" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Request access" }),
    ).not.toBeInTheDocument();
  });
});

describe("LocalConnectionBadge", () => {
  test("keeps the connection detail in a popover rather than in the header", async () => {
    const source = new LocalTraceSource("http://127.0.0.1:4317");
    render(
      <TraceDataSourceProvider source={source}>
        <LocalConnectionBadge />
      </TraceDataSourceProvider>,
    );

    const trigger = screen.getByRole("button", {
      name: /connected to EQNX on this device/i,
    });
    expect(screen.queryByText("Connected locally")).not.toBeInTheDocument();

    await userEvent.click(trigger);

    expect(await screen.findByText("Connected locally")).toBeVisible();
    expect(screen.getByText("http://127.0.0.1:4317")).toBeVisible();
    expect(
      screen.queryByText(/pinning or archiving them/i),
    ).not.toBeInTheDocument();
  });
});


test.each([
  ["https://app.eqnx.ai", "eqnx setup"],
  ["https://preview.example", "TRACE_WEB_ORIGIN='https://preview.example' eqnx setup"],
])("setup instructions match the hosted origin %s", async (origin, command) => {
  vi.stubGlobal("location", new URL(origin));
  localStorage.setItem("trace.bridgeCredential:http://127.0.0.1:4317", "c".repeat(43));
  const source = new LocalTraceSource("http://127.0.0.1:4317");
  render(<MemoryRouter><TraceDataSourceProvider source={source}>
    <LocalTraceConnection connect={vi.fn().mockRejectedValue(new TypeError("Failed to fetch"))} userAgent="Chrome/140.0 Safari/537.36">
      <p>Local tasks</p>
    </LocalTraceConnection>
  </TraceDataSourceProvider></MemoryRouter>);
  await screen.findByText("EQNX isn’t running on this Mac");
  const commands = Array.from(document.querySelectorAll("pre code"), (code) =>
    code.textContent,
  );
  expect(commands).toEqual(["$ npm install -g @eqnx/cli", `$ ${command}`]);
});
