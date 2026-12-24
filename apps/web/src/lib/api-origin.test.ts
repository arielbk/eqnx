import { describe, expect, test } from "vitest";
import { resolveTraceApiOrigin } from "./api-origin.ts";

describe("resolveTraceApiOrigin", () => {
  test("is empty when no origin is configured", () => {
    expect(resolveTraceApiOrigin(undefined)).toBe("");
    expect(resolveTraceApiOrigin("  ")).toBe("");
  });

  test("normalizes a configured origin", () => {
    expect(resolveTraceApiOrigin(" https://api.eqnx.ai/ ")).toBe(
      "https://api.eqnx.ai",
    );
  });

  test("rejects values that are not HTTP origins", () => {
    expect(() => resolveTraceApiOrigin("javascript:alert(1)")).toThrow(
      "VITE_TRACE_API_ORIGIN must be an HTTP origin",
    );
    expect(() => resolveTraceApiOrigin("https://trace.test/path")).toThrow(
      "VITE_TRACE_API_ORIGIN must be an HTTP origin",
    );
  });
});
