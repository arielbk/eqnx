export type LiteLLMModelRow = {
  litellm_provider?: string;
  mode?: string;
  input_cost_per_token?: number;
  output_cost_per_token?: number;
  cache_creation_input_token_cost?: number;
  cache_creation_input_token_cost_above_1hr?: number;
  cache_read_input_token_cost?: number;
};

export type PricingSnapshot = {
  pricedAt: string;
  source: string;
  overrides: unknown;
  models: Record<
    string,
    {
      inputUsdPerMillion: number;
      outputUsdPerMillion: number;
      cacheWriteUsdPerMillion: number;
      cacheReadUsdPerMillion: number;
    }
  >;
};

export const LITELLM_PRICES_URL =
  "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json";

const ANTHROPIC_OVERRIDE = {
  field: "cacheWriteUsdPerMillion",
  appliesTo: "anthropic",
  upstream: "cache_creation_input_token_cost (1.25× input, 5-minute TTL)",
  applied: "cache_creation_input_token_cost_above_1hr (2× input, 1-hour TTL)",
  reason:
    "Claude Code writes prompt cache at 1-hour TTL. Upstream's cache-write field is the 5-minute rate; using it unmodified understates that bucket by 37.5%.",
};

export function normalizeModelId(model: string): string {
  return model
    .trim()
    .toLowerCase()
    .replaceAll(".", "-")
    .replace(/-\d{8}$/, "");
}

function perMillion(costPerToken: number): number {
  return Number((costPerToken * 1_000_000).toPrecision(12));
}

function findUpstreamRow(
  upstream: Record<string, unknown>,
  modelId: string,
): LiteLLMModelRow | null {
  const matches: Array<[string, LiteLLMModelRow]> = [];
  for (const [key, value] of Object.entries(upstream)) {
    if (key === "sample_spec") continue;
    if (typeof value !== "object" || value === null) continue;
    if (normalizeModelId(key) !== modelId) continue;
    matches.push([key, value as LiteLLMModelRow]);
  }
  if (matches.length === 0) return null;
  const unprefixed = matches.filter(([key]) => !key.includes("/"));
  const pool = unprefixed.length > 0 ? unprefixed : matches;
  const unsuffixed = pool.filter(([key]) => !/\d{8}/.test(key));
  return (unsuffixed.length > 0 ? unsuffixed : pool)[0]![1];
}

function hasPrice(row: LiteLLMModelRow): boolean {
  return (row.input_cost_per_token ?? 0) > 0 && (row.output_cost_per_token ?? 0) > 0;
}

function rateFromRow(row: LiteLLMModelRow) {
  const inputUsdPerMillion = perMillion(row.input_cost_per_token ?? 0);
  const outputUsdPerMillion = perMillion(row.output_cost_per_token ?? 0);
  const cacheWriteUsdPerMillion =
    row.litellm_provider === "anthropic"
      ? perMillion(
          row.cache_creation_input_token_cost_above_1hr ??
            2 * (row.input_cost_per_token ?? 0),
        )
      : perMillion(
          row.cache_creation_input_token_cost ?? row.input_cost_per_token ?? 0,
        );
  // No listed discount means cached input costs the same as any other input.
  const cacheReadUsdPerMillion = perMillion(
    row.cache_read_input_token_cost ?? row.input_cost_per_token ?? 0,
  );
  return {
    inputUsdPerMillion,
    outputUsdPerMillion,
    cacheWriteUsdPerMillion,
    cacheReadUsdPerMillion,
  };
}

const TRACKED_MODEL = /^(claude-|gpt-([5-9]|\d{2,})(-|$))/;
// OpenAI repeats a model under each release date, at the same rate.
const DATED_ALIAS = /-\d{4}-\d{2}-\d{2}$/;

/**
 * Every priced Claude and GPT-5-or-later text model upstream lists directly
 * from its maker, so a new model gets a rate without anyone naming it here.
 */
export function trackedModelIds(upstream: Record<string, unknown>): string[] {
  const ids = new Set<string>();
  for (const [key, value] of Object.entries(upstream)) {
    if (typeof value !== "object" || value === null) continue;
    const row = value as LiteLLMModelRow;
    const id = normalizeModelId(key);
    if (!TRACKED_MODEL.test(id) || DATED_ALIAS.test(id)) continue;
    if (row.litellm_provider !== "anthropic" && row.litellm_provider !== "openai") continue;
    if (row.mode !== "chat" && row.mode !== "responses") continue;
    if (!hasPrice(row)) continue;
    ids.add(id);
  }
  return [...ids].sort();
}

export function buildPricingSnapshot(input: {
  upstream: Record<string, unknown>;
  modelIds: string[];
  pricedAt: string;
  source?: string;
  /** Last known rates, kept for a model upstream no longer lists or prices. */
  previous?: PricingSnapshot["models"];
}): PricingSnapshot {
  const models: PricingSnapshot["models"] = {};
  for (const modelId of input.modelIds) {
    const row = findUpstreamRow(input.upstream, modelId);
    if (!row || !hasPrice(row)) {
      const last = input.previous?.[modelId];
      if (last) {
        models[modelId] = last;
        continue;
      }
      throw new Error(`No LiteLLM price for model ${modelId}`);
    }
    models[modelId] = rateFromRow(row);
  }
  return {
    pricedAt: input.pricedAt,
    source: input.source ?? LITELLM_PRICES_URL,
    overrides: [ANTHROPIC_OVERRIDE],
    models,
  };
}
