#!/usr/bin/env node

import { createBridge, HELP_TEXT, parseCliArgs, VERSION } from "../src/index.js";

let config;
try {
  config = parseCliArgs(process.argv.slice(2), process.env);
} catch (err) {
  process.stderr.write(`[movekit-mcp-server] ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(2);
}

if (config.help) {
  process.stdout.write(HELP_TEXT);
  process.exit(0);
}

if (config.version) {
  process.stdout.write(`${VERSION}\n`);
  process.exit(0);
}

const bridge = createBridge({
  url: config.url,
  apiKey: config.apiKey,
  timeoutMs: config.timeoutMs,
});

const shutdown = () => {
  bridge.close();
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

await bridge.start();
