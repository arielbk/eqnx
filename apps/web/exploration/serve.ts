// Serves the board for run.ts: any free port, no browser window, no sync.
// `eqnx serve` does the opposite of all three.

import { startTraceServe } from "../../cli/src/serve.ts";

const { url } = await startTraceServe(process.env, {
  port: 0,
  triggerSync: () => {},
});
console.log(url);
