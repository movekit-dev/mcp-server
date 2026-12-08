import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import http from "node:http";
import { PassThrough } from "node:stream";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  createBridge,
  DEFAULT_ACCOUNT_URL,
  DEFAULT_CATALOG_URL,
  DEFAULT_TIMEOUT_MS,
  parseCliArgs,
  parseSseStream,
  VERSION,
} from "../src/index.js";

const BIN_PATH = fileURLToPath(new URL("../bin/movekit-mcp.js", import.meta.url));
const PKG_PATH = fileURLToPath(new URL("../package.json", import.meta.url));

/**
 * Start a local HTTP server for deterministic bridge tests.
 * @param {http.RequestListener} handler
 */
async function startMockServer(handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

/**
 * Collect lines written to a PassThrough stream.
 */
function createCollector() {
  const stream = new PassThrough();
  let text = "";
  stream.on("data", (chunk) => {
    text += chunk.toString("utf8");
  });
  return {
    stream,
    getText: () => text,
    getJsonLines: () =>
      text
        .split("\n")
        .filter((line) => line.trim().length > 0)
        .map((line) => JSON.parse(line)),
  };
}

test("package.json version and mcpName stay aligned with code", () => {
  const pkg = JSON.parse(readFileSync(PKG_PATH, "utf8"));
  assert.equal(pkg.name, "@movekit-dev/mcp-server");
  assert.equal(pkg.version, VERSION);
  assert.equal(pkg.mcpName, "com.movekit/exercise-catalog");
  assert.equal(pkg.dependencies, undefined);
});

test("parseCliArgs resolves defaults, API key routing, env vars, and flag precedence", () => {
  const def = parseCliArgs([], {});
  assert.equal(def.url, DEFAULT_CATALOG_URL);
  assert.equal(def.apiKey, undefined);
  assert.equal(def.timeoutMs, DEFAULT_TIMEOUT_MS);
  assert.equal(def.help, false);
  assert.equal(def.version, false);

  const envKey = parseCliArgs([], { MOVEKIT_API_KEY: "  mk_test_123  " });
  assert.equal(envKey.url, DEFAULT_ACCOUNT_URL);
  assert.equal(envKey.apiKey, "mk_test_123");

  const flagOverridesEnv = parseCliArgs(
    ["--api-key=mk_flag", "--url", "https://example.com/custom", "--timeout=5000"],
    { MOVEKIT_API_KEY: "mk_env", MOVEKIT_MCP_URL: "https://ignored.example/mcp", MOVEKIT_MCP_TIMEOUT_MS: "9000" },
  );
  assert.equal(flagOverridesEnv.apiKey, "mk_flag");
  assert.equal(flagOverridesEnv.url, "https://example.com/custom");
  assert.equal(flagOverridesEnv.timeoutMs, 5000);

  const envUrlOnly = parseCliArgs([], { MOVEKIT_MCP_URL: "https://staging.movekit.com/mcp/catalog" });
  assert.equal(envUrlOnly.url, "https://staging.movekit.com/mcp/catalog");
  assert.equal(envUrlOnly.apiKey, undefined);

  assert.equal(parseCliArgs(["--help"], {}).help, true);
  assert.equal(parseCliArgs(["-h"], {}).help, true);
  assert.equal(parseCliArgs(["--version"], {}).version, true);
  assert.equal(parseCliArgs(["-v"], {}).version, true);

  assert.throws(() => parseCliArgs(["--unknown"], {}), /Unknown option/);
  assert.throws(() => parseCliArgs(["--url"], {}), /Missing value/);
  assert.throws(() => parseCliArgs(["--url", "file:///etc/passwd"], {}), /Unsupported URL protocol/);
  assert.throws(() => parseCliArgs(["--timeout", "0"], {}), /Invalid --timeout/);
});

test("parseSseStream handles chunked UTF-8, comments, multiline data, and multiple events", async () => {
  const encoder = new TextEncoder();
  const chunks = [
    ": keepalive comment\r\n",
    "event: message\r\n",
    "data: {\"jsonrpc\":\"2.0\",",
    "\"id\":1,\"result\":{\"ok\":true}}\r\n\r\n",
    "data: line1\n",
    "data: line2\n\n",
    "data: {\"jsonrpc\":\"2.0\",\"id\":2,\"result\":{\"final\":true}}",
  ];
  const stream = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });

  const received = [];
  await parseSseStream(stream, (data) => received.push(data));
  assert.equal(received.length, 3);
  assert.deepEqual(JSON.parse(received[0]), { jsonrpc: "2.0", id: 1, result: { ok: true } });
  assert.equal(received[1], "line1\nline2");
  assert.deepEqual(JSON.parse(received[2]), { jsonrpc: "2.0", id: 2, result: { final: true } });
});

test("bridge forwards JSON-RPC, propagates Mcp-Session-Id & MCP-Protocol-Version, and suppresses notification stdout", async () => {
  const seenRequests = [];

  const mock = await startMockServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    seenRequests.push({ headers: req.headers, body });

    if (body.method === "initialize") {
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Mcp-Session-Id": "sess-abc-123",
      });
      res.end(JSON.stringify({
        jsonrpc: "2.0",
        id: body.id,
        result: {
          protocolVersion: "2025-06-18",
          capabilities: { tools: {} },
          serverInfo: { name: "mock-movekit", version: "1.0.0" },
        },
      }));
      return;
    }

    if (!Object.hasOwn(body, "id")) {
      res.writeHead(202);
      res.end();
      return;
    }

    if (body.method === "tools/list") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        jsonrpc: "2.0",
        id: body.id,
        result: { tools: [{ name: "search_exercises" }] },
      }));
      return;
    }

    res.writeHead(404);
    res.end();
  });

  try {
    const input = new PassThrough();
    const out = createCollector();
    const err = createCollector();

    const bridge = createBridge({
      url: mock.url,
      apiKey: "mk_secret_key",
      input,
      output: out.stream,
      errOutput: err.stream,
    });

    const runPromise = bridge.start();
    // Pipeline initialize, notification, and tools/list in one write.
    input.end(
      [
        JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }),
        JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
        JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
      ].join("\n") + "\n",
    );

    await runPromise;

    assert.equal(err.getText(), "");
    const messages = out.getJsonLines();
    assert.equal(messages.length, 2);
    assert.equal(messages[0].id, 1);
    assert.equal(messages[0].result.serverInfo.name, "mock-movekit");
    assert.equal(messages[1].id, 2);
    assert.equal(messages[1].result.tools[0].name, "search_exercises");

    assert.equal(seenRequests.length, 3);
    assert.equal(seenRequests[0].headers.authorization, "Bearer mk_secret_key");
    assert.equal(seenRequests[0].headers["mcp-session-id"], undefined);

    // Subsequent notification and tools/list MUST carry captured session ID and protocol version.
    for (const req of seenRequests.slice(1)) {
      assert.equal(req.headers.authorization, "Bearer mk_secret_key");
      assert.equal(req.headers["mcp-session-id"], "sess-abc-123");
      assert.equal(req.headers["mcp-protocol-version"], "2025-06-18");
    }

    assert.equal(bridge.getSessionId(), "sess-abc-123");
    assert.equal(bridge.getProtocolVersion(), "2025-06-18");
  } finally {
    await mock.close();
  }
});

test("bridge handles text/event-stream responses cleanly", async () => {
  const mock = await startMockServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));

    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Mcp-Session-Id": "sse-session-99",
    });
    res.write(": stream started\n\n");
    res.write(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", method: "notifications/message", params: { level: "info", data: "working" } })}\n\n`);
    res.write(`data: ${JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { ok: true } })}\n\n`);
    res.end();
  });

  try {
    const input = new PassThrough();
    const out = createCollector();
    const err = createCollector();
    const bridge = createBridge({ url: mock.url, input, output: out.stream, errOutput: err.stream });
    const runPromise = bridge.start();
    input.end(`${JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "search_exercises" } })}\n`);
    await runPromise;

    assert.equal(err.getText(), "");
    const lines = out.getJsonLines();
    assert.equal(lines.length, 2);
    assert.equal(lines[0].method, "notifications/message");
    assert.equal(lines[1].id, 7);
    assert.equal(lines[1].result.ok, true);
    assert.equal(bridge.getSessionId(), "sse-session-99");
  } finally {
    await mock.close();
  }
});

test("bridge surfaces parse errors, HTTP JSON-RPC errors with id correlation, non-JSON 502s, and timeouts without polluting stdout", async () => {
  const mock = await startMockServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));

    if (body.method === "rate_limited") {
      res.writeHead(429, { "Content-Type": "application/json", "Retry-After": "30" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "Too many requests." } }));
      return;
    }

    if (body.method === "bad_gateway") {
      res.writeHead(502, { "Content-Type": "text/html" });
      res.end("<html><body>502 Bad Gateway</body></html>");
      return;
    }

    if (body.method === "slow") {
      setTimeout(() => {
        if (!res.writableEnded) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: {} }));
        }
      }, 400);
      return;
    }

    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: {} }));
  });

  try {
    const input = new PassThrough();
    const out = createCollector();
    const err = createCollector();
    const bridge = createBridge({
      url: mock.url,
      timeoutMs: 80,
      input,
      output: out.stream,
      errOutput: err.stream,
    });

    const runPromise = bridge.start();
    input.end(
      [
        "not valid json",
        JSON.stringify({ jsonrpc: "2.0", id: 10, method: "rate_limited" }),
        JSON.stringify({ jsonrpc: "2.0", id: 11, method: "bad_gateway" }),
        JSON.stringify({ jsonrpc: "2.0", id: 12, method: "slow" }),
      ].join("\n") + "\n",
    );
    await runPromise;

    // Every stdout line must be valid JSON-RPC.
    const lines = out.getJsonLines();
    assert.equal(lines.length, 4);

    const byId = new Map(lines.map((m) => [m.id, m]));
    assert.equal(byId.get(null).error.code, -32700);
    assert.equal(byId.get(10).error.message, "Too many requests.");
    assert.match(byId.get(11).error.message, /HTTP 502/);
    assert.match(byId.get(12).error.message, /timed out/i);

    // Diagnostics went to stderr, not stdout.
    assert.match(err.getText(), /invalid JSON/i);
    assert.match(err.getText(), /HTTP 502/);
    assert.match(err.getText(), /timed out/i);
  } finally {
    await mock.close();
  }
});

test("CLI binary handles --version, --help, unknown flags, and stdio execution", async () => {
  const runCli = (args, stdinText = "") =>
    new Promise((resolve) => {
      const child = spawn(process.execPath, [BIN_PATH, ...args], {
        stdio: ["pipe", "pipe", "pipe"],
      });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (d) => { stdout += d.toString("utf8"); });
      child.stderr.on("data", (d) => { stderr += d.toString("utf8"); });
      child.on("close", (code) => resolve({ code, stdout, stderr }));
      child.stdin.end(stdinText);
    });

  const ver = await runCli(["--version"]);
  assert.equal(ver.code, 0);
  assert.equal(ver.stdout.trim(), VERSION);
  assert.equal(ver.stderr, "");

  const help = await runCli(["--help"]);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /MOVEKIT_API_KEY/);
  assert.equal(help.stderr, "");

  const bad = await runCli(["--nope"]);
  assert.equal(bad.code, 2);
  assert.equal(bad.stdout, "");
  assert.match(bad.stderr, /Unknown option/);

  const mock = await startMockServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { pong: true } }));
  });

  try {
    const ping = await runCli(
      ["--url", mock.url],
      `${JSON.stringify({ jsonrpc: "2.0", id: 99, method: "ping" })}\n`,
    );
    assert.equal(ping.code, 0);
    assert.equal(ping.stderr, "");
    assert.deepEqual(JSON.parse(ping.stdout.trim()), { jsonrpc: "2.0", id: 99, result: { pong: true } });
  } finally {
    await mock.close();
  }
});
