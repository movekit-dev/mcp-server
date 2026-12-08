import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const BIN_PATH = fileURLToPath(new URL("../bin/movekit-mcp.js", import.meta.url));

test("live stdio smoke test against https://movekit.com/mcp/catalog", async () => {
  const child = spawn(process.execPath, [BIN_PATH], {
    stdio: ["pipe", "pipe", "pipe"],
    env: {
      PATH: process.env.PATH ?? "",
    },
  });

  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (d) => { stdout += d.toString("utf8"); });
  child.stderr.on("data", (d) => { stderr += d.toString("utf8"); });

  const requests = [
    {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "movekit-mcp-server-smoke", version: "1.0.0" },
      },
    },
    {
      jsonrpc: "2.0",
      method: "notifications/initialized",
    },
    {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/list",
      params: {},
    },
    {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "search_exercises",
        arguments: { query: "bench", limit: 3 },
      },
    },
  ];

  child.stdin.end(requests.map((r) => JSON.stringify(r)).join("\n") + "\n");

  const code = await new Promise((resolve) => child.on("close", resolve));

  assert.equal(code, 0, `Process exited with ${code}. stderr: ${stderr}`);
  assert.equal(stderr, "", `Unexpected stderr output: ${stderr}`);

  const lines = stdout
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line));

  assert.equal(lines.length, 3, `Expected 3 responses (notification must produce none), got ${lines.length}`);

  const byId = new Map(lines.map((msg) => [msg.id, msg]));

  const init = byId.get(1);
  assert.ok(init?.result, `initialize failed: ${JSON.stringify(init)}`);
  assert.equal(init.result.serverInfo?.name, "movekit-catalog");

  const list = byId.get(2);
  assert.ok(Array.isArray(list?.result?.tools), `tools/list failed: ${JSON.stringify(list)}`);
  const toolNames = list.result.tools.map((t) => t.name);
  assert.ok(toolNames.includes("search_exercises"));
  assert.ok(toolNames.includes("get_exercise"));
  assert.ok(toolNames.includes("check_coverage"));
  assert.ok(toolNames.includes("list_filters"));

  const search = byId.get(3);
  assert.ok(search?.result?.structuredContent, `tools/call failed: ${JSON.stringify(search)}`);
  assert.notEqual(search.result.isError, true);
  const exercises = search.result.structuredContent.exercises;
  assert.ok(Array.isArray(exercises) && exercises.length > 0, "Expected at least one bench exercise");
  assert.ok(exercises.length <= 3);
  assert.match(exercises[0].preview, /^https:\/\/previews\.movekit\.com\/exercises\//);
  assert.match(exercises[0].url, /^https:\/\/movekit\.com\/exercises\//);
});
