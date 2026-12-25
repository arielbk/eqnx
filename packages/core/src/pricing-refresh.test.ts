import { expect, test } from "vitest";
import { buildPricingSnapshot, trackedModelIds } from "./pricing-refresh.ts";
import pinned from "./pricing-table.json" with { type: "json" };

test("buildPricingSnapshot applies the 2× Anthropic cache-write rate, not upstream's 1.25×", () => {
  const snapshot = buildPricingSnapshot({
    upstream: {
      "claude-haiku-4-5": {
        litellm_provider: "anthropic",
        input_cost_per_token: 0.000001,
        output_cost_per_token: 0.000005,
        cache_creation_input_token_cost: 0.00000125,
        cache_creation_input_token_cost_above_1hr: 0.000002,
        cache_read_input_token_cost: 1e-7,
      },
    },
    modelIds: ["claude-haiku-4-5"],
    pricedAt: "2026-01-01",
  });

  expect(snapshot.models["claude-haiku-4-5"]).toEqual({
    inputUsdPerMillion: 1,
    outputUsdPerMillion: 5,
    cacheWriteUsdPerMillion: 2,
    cacheReadUsdPerMillion: 0.1,
  });
  expect(snapshot.models["claude-haiku-4-5"]!.cacheWriteUsdPerMillion).not.toBe(
    1.25,
  );
});

test("buildPricingSnapshot throws when a requested model is missing from upstream", () => {
  expect(() =>
    buildPricingSnapshot({
      upstream: {},
      modelIds: ["claude-haiku-4-5"],
      pricedAt: "2026-01-01",
    }),
  ).toThrow(/claude-haiku-4-5/);
});

test("buildPricingSnapshot documents the Anthropic cache-write override", () => {
  const snapshot = buildPricingSnapshot({
    upstream: {
      "claude-haiku-4-5": {
        litellm_provider: "anthropic",
        input_cost_per_token: 0.000001,
        output_cost_per_token: 0.000005,
        cache_creation_input_token_cost: 0.00000125,
        cache_creation_input_token_cost_above_1hr: 0.000002,
        cache_read_input_token_cost: 1e-7,
      },
    },
    modelIds: ["claude-haiku-4-5"],
    pricedAt: "2026-01-01",
  });

  expect(snapshot.overrides).toEqual([
    expect.objectContaining({
      field: "cacheWriteUsdPerMillion",
      appliesTo: "anthropic",
      applied: expect.stringContaining("2×"),
      upstream: expect.stringContaining("1.25×"),
    }),
  ]);
});

test("buildPricingSnapshot falls back to the input rate when OpenAI has no cache-creation field", () => {
  const snapshot = buildPricingSnapshot({
    upstream: {
      "gpt-5.5": {
        litellm_provider: "openai",
        input_cost_per_token: 0.000005,
        output_cost_per_token: 0.00003,
        cache_read_input_token_cost: 5e-7,
      },
    },
    modelIds: ["gpt-5-5"],
    pricedAt: "2026-01-01",
  });

  expect(snapshot.models["gpt-5-5"]).toEqual({
    inputUsdPerMillion: 5,
    outputUsdPerMillion: 30,
    cacheWriteUsdPerMillion: 5,
    cacheReadUsdPerMillion: 0.5,
  });
});

test("buildPricingSnapshot prefers an undated model alias and preserves snapshot metadata", () => {
  const rebuilt = buildPricingSnapshot({
    upstream: {
      "gpt-5.5-20260101": { input_cost_per_token: 0.000001, output_cost_per_token: 0.000002 },
      "gpt-5.5": { input_cost_per_token: 0.000005, output_cost_per_token: 0.00003, cache_read_input_token_cost: 0.0000005 },
    },
    modelIds: ["gpt-5-5"],
    pricedAt: "2000-01-01",
    source: "fixture",
  });
  expect(rebuilt.models["gpt-5-5"]).toEqual({
    inputUsdPerMillion: 5, outputUsdPerMillion: 30,
    cacheWriteUsdPerMillion: 5, cacheReadUsdPerMillion: 0.5,
  });
  expect(rebuilt.source).toBe("fixture");
  expect(rebuilt.pricedAt).toBe("2000-01-01");
});

test("pinned pricing contains finite rates above zero", () => {
  for (const rate of Object.values(pinned.models)) {
    for (const value of Object.values(rate)) {
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThan(0);
    }
  }
});

test("trackedModelIds finds new Claude and GPT text models and nothing else", () => {
  const priced = { input_cost_per_token: 0.000001, output_cost_per_token: 0.000002 };
  const claude = { ...priced, litellm_provider: "anthropic", mode: "chat" };
  const gpt = { ...priced, litellm_provider: "openai", mode: "responses" };
  expect(
    trackedModelIds({
      sample_spec: claude,
      "claude-new-9": claude,
      "claude-new-9-20270101": claude,
      "vertex_ai/claude-new-9": { ...claude, litellm_provider: "vertex_ai" },
      "claude-unpriced-9": { litellm_provider: "anthropic", mode: "chat" },
      "gpt-10.1-sol": gpt,
      "gpt-10.1-sol-2027-01-01": gpt,
      "gpt-4o": gpt,
      "gpt-9-image": { ...gpt, mode: "image_generation" },
    }),
  ).toEqual(["claude-new-9", "gpt-10-1-sol"]);
});

test("buildPricingSnapshot keeps the last known rate for a model upstream dropped", () => {
  const last = {
    inputUsdPerMillion: 1,
    outputUsdPerMillion: 5,
    cacheWriteUsdPerMillion: 2,
    cacheReadUsdPerMillion: 0.1,
  };
  const snapshot = buildPricingSnapshot({
    upstream: {},
    modelIds: ["claude-old-1"],
    pricedAt: "2026-01-01",
    previous: { "claude-old-1": last },
  });
  expect(snapshot.models["claude-old-1"]).toEqual(last);
});

test("buildPricingSnapshot charges cached reads at the input rate when upstream lists none", () => {
  const snapshot = buildPricingSnapshot({
    upstream: {
      "gpt-5.5-pro": {
        litellm_provider: "openai",
        input_cost_per_token: 0.00003,
        output_cost_per_token: 0.00018,
      },
    },
    modelIds: ["gpt-5-5-pro"],
    pricedAt: "2026-01-01",
  });
  expect(snapshot.models["gpt-5-5-pro"]!.cacheReadUsdPerMillion).toBe(30);
});

test("buildPricingSnapshot never replaces a known rate with a row that has no price", () => {
  const last = {
    inputUsdPerMillion: 1,
    outputUsdPerMillion: 5,
    cacheWriteUsdPerMillion: 2,
    cacheReadUsdPerMillion: 0.1,
  };
  const noOutput = { litellm_provider: "anthropic", input_cost_per_token: 0.000001 };
  const input = {
    upstream: { "claude-old-1": noOutput },
    modelIds: ["claude-old-1"],
    pricedAt: "2026-01-01",
  };
  const snapshot = buildPricingSnapshot({ ...input, previous: { "claude-old-1": last } });
  expect(snapshot.models["claude-old-1"]).toEqual(last);
  expect(() => buildPricingSnapshot(input)).toThrow(/claude-old-1/);
});
