// Refresh the pinned LiteLLM rate table committed beside the pricing module.
// Fetches upstream, adds any new Claude or GPT model, re-applies the documented
// cache-write override, and rewrites pricedAt when a rate changed. A reviewable
// commit, never a runtime fetch. The "Refresh model prices" workflow runs this
// every week.
//
// Run: node --experimental-strip-types scripts/refresh-pricing-table.ts

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import {
  buildPricingSnapshot,
  trackedModelIds,
  type PricingSnapshot,
} from "../packages/core/src/pricing-refresh.ts";

const snapshotPath = join(
  dirname(fileURLToPath(import.meta.url)),
  "../packages/core/src/pricing-table.json",
);

const current = JSON.parse(readFileSync(snapshotPath, "utf8")) as PricingSnapshot;

const response = await fetch(current.source);
if (!response.ok) {
  throw new Error(`Failed to fetch ${current.source}: ${response.status}`);
}
const upstream = (await response.json()) as Record<string, unknown>;

const tracked = trackedModelIds(upstream);
if (tracked.length === 0) {
  throw new Error(`No Claude or GPT models found in ${current.source}`);
}

const next = buildPricingSnapshot({
  upstream,
  modelIds: [...new Set([...Object.keys(current.models), ...tracked])].sort(),
  pricedAt: new Date().toISOString().slice(0, 10),
  source: current.source,
  previous: current.models,
});

if (isDeepStrictEqual(next.models, current.models)) {
  process.stdout.write(`no price changes since ${current.pricedAt}\n`);
} else {
  writeFileSync(snapshotPath, `${JSON.stringify(next, null, 2)}\n`);
  process.stdout.write(`wrote ${snapshotPath} pricedAt=${next.pricedAt}\n`);
}
