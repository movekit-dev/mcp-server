/**
 * Zero-dependency MCP stdio-to-Streamable-HTTP bridge for MoveKit.
 *
 * Defaults to the keyless read-only catalogue endpoint (https://movekit.com/mcp/catalog).
 * When MOVEKIT_API_KEY (or --api-key) is provided, routes to https://movekit.com/mcp
 * with Bearer authentication so account ownership tools also work.
 */

export const VERSION = "1.0.0";
export const DEFAULT_CATALOG_URL = "https://movekit.com/mcp/catalog";
export const DEFAULT_ACCOUNT_URL = "https://movekit.com/mcp";
export const DEFAULT_TIMEOUT_MS = 30_000;

export const HELP_TEXT = `movekit-mcp-server v${VERSION}

Stdio-to-Streamable-HTTP MCP bridge for MoveKit's 3D exercise animation catalogue.

Usage:
  npx -y @movekit-dev/mcp-server [options]

Options:
  --api-key <key>     MoveKit API key (or set MOVEKIT_API_KEY). Switches default
                      endpoint to ${DEFAULT_ACCOUNT_URL}.
  --url <url>         Override remote MCP endpoint URL (or set MOVEKIT_MCP_URL).
                      Default: ${DEFAULT_CATALOG_URL} (keyless)
                               ${DEFAULT_ACCOUNT_URL} (with API key)
  --timeout <ms>      Per-request HTTP timeout in milliseconds (default: ${DEFAULT_TIMEOUT_MS}).
  -v, --version       Print version and exit.
  -h, --help          Show this help message and exit.

Environment variables:
  MOVEKIT_API_KEY         Optional MoveKit API key for owned-clip tools on /mcp.
  MOVEKIT_MCP_URL         Optional custom Streamable HTTP MCP endpoint URL.
  MOVEKIT_MCP_TIMEOUT_MS  Optional HTTP timeout in milliseconds.

Docs: https://movekit.com/docs/agents/mcp
`;

/**
 * Validate that a string is an HTTP or HTTPS URL.
 * @param {string} value
 * @returns {string}
 */
function validateHttpUrl(value) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`Invalid URL: "${value}". Expected an https:// or http:// URL.`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`Unsupported URL protocol "${parsed.protocol}". Expected https:// or http://.`);
  }
  return parsed.toString();
}

/**
 * Parse a positive integer timeout in milliseconds.
 * @param {string | number} raw
 * @param {string} label
 * @returns {number}
 */
function parseTimeout(raw, label) {
  const num = Number(raw);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num <= 0) {
    throw new Error(`Invalid ${label}: "${raw}". Expected a positive integer in milliseconds.`);
  }
  return num;
}

/**
 * Resolve bridge configuration from CLI arguments and environment variables.
 *
 * Precedence:
 *   --url > MOVEKIT_MCP_URL > (apiKey ? DEFAULT_ACCOUNT_URL : DEFAULT_CATALOG_URL)
 *   --api-key > MOVEKIT_API_KEY
 *   --timeout > MOVEKIT_MCP_TIMEOUT_MS > DEFAULT_TIMEOUT_MS
 *
 * @param {string[]} argv
 * @param {Record<string, string | undefined>} [env]
 */
export function parseCliArgs(argv, env = process.env) {
  let flagUrl;
  let flagApiKey;
  let flagTimeout;
  let help = false;
  let version = false;

  const takeValue = (arg, index, name) => {
    const eq = arg.indexOf("=");
    if (eq !== -1) {
      return { value: arg.slice(eq + 1), nextIndex: index };
    }
    const next = argv[index + 1];
    if (next === undefined) {
      throw new Error(`Missing value for ${name}.`);
    }
    return { value: next, nextIndex: index + 1 };
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      help = true;
    } else if (arg === "-v" || arg === "--version") {
      version = true;
    } else if (arg === "--url" || arg.startsWith("--url=")) {
      const taken = takeValue(arg, i, "--url");
      flagUrl = taken.value;
      i = taken.nextIndex;
    } else if (arg === "--api-key" || arg.startsWith("--api-key=")) {
      const taken = takeValue(arg, i, "--api-key");
      flagApiKey = taken.value;
      i = taken.nextIndex;
    } else if (arg === "--timeout" || arg.startsWith("--timeout=")) {
      const taken = takeValue(arg, i, "--timeout");
      flagTimeout = taken.value;
      i = taken.nextIndex;
    } else {
      throw new Error(`Unknown option: "${arg}". Run with --help for usage.`);
    }
  }

  const rawApiKey = flagApiKey !== undefined ? flagApiKey : env.MOVEKIT_API_KEY;
  const apiKey = typeof rawApiKey === "string" && rawApiKey.trim().length > 0
    ? rawApiKey.trim()
    : undefined;

  const rawUrl = flagUrl !== undefined ? flagUrl : env.MOVEKIT_MCP_URL;
  const trimmedUrl = typeof rawUrl === "string" ? rawUrl.trim() : "";
  const url = trimmedUrl.length > 0
    ? validateHttpUrl(trimmedUrl)
    : (apiKey ? DEFAULT_ACCOUNT_URL : DEFAULT_CATALOG_URL);

  const rawTimeout = flagTimeout !== undefined ? flagTimeout : env.MOVEKIT_MCP_TIMEOUT_MS;
  const timeoutMs = rawTimeout !== undefined && String(rawTimeout).trim().length > 0
    ? parseTimeout(String(rawTimeout).trim(), flagTimeout !== undefined ? "--timeout" : "MOVEKIT_MCP_TIMEOUT_MS")
    : DEFAULT_TIMEOUT_MS;

  return {
    url,
    apiKey,
    timeoutMs,
    help,
    version,
  };
}

/**
 * Incrementally parse a Server-Sent Events (SSE) byte stream and invoke `onData`
 * with the payload string of each completed event that contains at least one `data:` line.
 *
 * @param {ReadableStream<Uint8Array>} body
 * @param {(data: string) => void} onData
 */
export async function parseSseStream(body, onData) {
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  /** @type {string[]} */
  let dataLines = [];

  const dispatchEvent = () => {
    if (dataLines.length === 0) return;
    const payload = dataLines.join("\n");
    dataLines = [];
    if (payload.length > 0) {
      onData(payload);
    }
  };

  const processLine = (rawLine) => {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    if (line.length === 0) {
      dispatchEvent();
      return;
    }
    if (line.startsWith(":")) {
      return;
    }
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) {
      value = value.slice(1);
    }
    if (field === "data") {
      dataLines.push(value);
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      buffer += decoder.decode(value, { stream: true });
      let idx = buffer.indexOf("\n");
      while (idx !== -1) {
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 1);
        processLine(line);
        idx = buffer.indexOf("\n");
      }
    }
    buffer += decoder.decode();
    if (buffer.length > 0) {
      for (const line of buffer.split("\n")) {
        processLine(line);
      }
    }
    dispatchEvent();
  } finally {
    reader.releaseLock();
  }
}

/**
 * Determine whether a parsed JSON-RPC payload is a notification (or batch of notifications only).
 * @param {unknown} payload
 * @returns {boolean}
 */
function isNotificationOnly(payload) {
  if (Array.isArray(payload)) {
    return payload.length > 0 && payload.every((item) => isObject(item) && !Object.hasOwn(item, "id"));
  }
  return isObject(payload) && !Object.hasOwn(payload, "id");
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Create a stdio-to-Streamable-HTTP MCP bridge instance.
 *
 * @param {object} [options]
 * @param {string} [options.url]
 * @param {string} [options.apiKey]
 * @param {number} [options.timeoutMs]
 * @param {typeof fetch} [options.fetchImpl]
 * @param {NodeJS.ReadableStream} [options.input]
 * @param {NodeJS.WritableStream} [options.output]
 * @param {NodeJS.WritableStream} [options.errOutput]
 * @param {string} [options.userAgent]
 */
export function createBridge(options = {}) {
  const apiKey = typeof options.apiKey === "string" && options.apiKey.trim().length > 0
    ? options.apiKey.trim()
    : undefined;
  const url = validateHttpUrl(
    options.url ?? (apiKey ? DEFAULT_ACCOUNT_URL : DEFAULT_CATALOG_URL),
  );
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const input = options.input ?? process.stdin;
  const output = options.output ?? process.stdout;
  const errOutput = options.errOutput ?? process.stderr;
  const userAgent = options.userAgent ?? `movekit-mcp-server/${VERSION}`;

  if (typeof fetchImpl !== "function") {
    throw new Error("Global fetch is not available. Node.js 18 or newer is required.");
  }

  /** @type {string | null} */
  let sessionId = null;
  /** @type {string | null} */
  let protocolVersion = null;
  /** @type {Promise<void> | null} */
  let initPromise = null;
  let closed = false;
  /** @type {Set<Promise<void>>} */
  const inFlight = new Set();
  /** @type {Set<AbortController>} */
  const controllers = new Set();

  const logErr = (message) => {
    try {
      errOutput.write(`[movekit-mcp-server] ${message}\n`);
    } catch {
      // Ignore broken stderr pipe.
    }
  };

  const writeMessage = (message) => {
    if (closed) return;
    try {
      output.write(`${JSON.stringify(message)}\n`);
    } catch (err) {
      logErr(`Failed to write to stdout: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const writeRpcError = (id, code, message) => {
    writeMessage({
      jsonrpc: "2.0",
      id,
      error: { code, message },
    });
  };

  const captureProtocolVersion = (responseObj, fallbackVersion) => {
    if (isObject(responseObj) && isObject(responseObj.result) && typeof responseObj.result.protocolVersion === "string") {
      protocolVersion = responseObj.result.protocolVersion;
    } else if (fallbackVersion && !protocolVersion) {
      protocolVersion = fallbackVersion;
    }
  };

  /**
   * Forward one raw JSON-RPC line to the remote Streamable HTTP endpoint.
   * @param {string} rawLine
   */
  const forwardLine = async (rawLine) => {
    let parsed;
    try {
      parsed = JSON.parse(rawLine);
    } catch {
      logErr("Received invalid JSON on stdin.");
      writeRpcError(null, -32700, "Parse error: invalid JSON.");
      return;
    }

    const isInit = isObject(parsed) && parsed.method === "initialize";
    const requestedProtocolVersion =
      isInit && isObject(parsed.params) && typeof parsed.params.protocolVersion === "string"
        ? parsed.params.protocolVersion
        : null;
    const notification = isNotificationOnly(parsed);
    const requestId = isObject(parsed) && Object.hasOwn(parsed, "id") ? parsed.id : null;

    if (!isInit && initPromise) {
      await initPromise.catch(() => undefined);
    }
    if (closed) return;

    /** @type {Record<string, string>} */
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "User-Agent": userAgent,
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }
    if (sessionId) {
      headers["Mcp-Session-Id"] = sessionId;
    }
    if (protocolVersion) {
      headers["MCP-Protocol-Version"] = protocolVersion;
    }

    const controller = new AbortController();
    controllers.add(controller);
    const timer = setTimeout(() => controller.abort(new Error("timeout")), timeoutMs);
    if (typeof timer.unref === "function") {
      timer.unref();
    }

    try {
      const response = await fetchImpl(url, {
        method: "POST",
        headers,
        body: JSON.stringify(parsed),
        signal: controller.signal,
      });

      const returnedSessionId = response.headers?.get?.("mcp-session-id");
      if (typeof returnedSessionId === "string" && returnedSessionId.trim().length > 0) {
        sessionId = returnedSessionId.trim();
      }

      if (notification) {
        if (response.body && typeof response.body.cancel === "function") {
          await response.body.cancel().catch(() => undefined);
        }
        if (!response.ok && response.status !== 202 && response.status !== 204) {
          logErr(`Remote server returned HTTP ${response.status} for notification.`);
        }
        return;
      }

      if (response.status === 202 || response.status === 204) {
        if (response.body && typeof response.body.cancel === "function") {
          await response.body.cancel().catch(() => undefined);
        }
        return;
      }

      const contentType = (response.headers?.get?.("content-type") ?? "").toLowerCase();

      if (contentType.includes("text/event-stream") && response.body) {
        let emitted = 0;
        await parseSseStream(response.body, (data) => {
          let eventJson;
          try {
            eventJson = JSON.parse(data);
          } catch {
            logErr("Skipped non-JSON SSE event data from remote server.");
            return;
          }
          if (isInit) {
            captureProtocolVersion(eventJson, requestedProtocolVersion);
          }
          if (isObject(eventJson) && Object.hasOwn(eventJson, "error") && eventJson.id === null && requestId !== null) {
            eventJson = { ...eventJson, id: requestId };
          }
          writeMessage(eventJson);
          emitted += 1;
        });

        if (!response.ok && emitted === 0) {
          const retryAfter = response.headers?.get?.("retry-after");
          const suffix = retryAfter ? ` Retry after ${retryAfter}s.` : "";
          logErr(`Remote SSE endpoint returned HTTP ${response.status} with no JSON-RPC payload.`);
          writeRpcError(requestId, -32000, `Remote MCP server returned HTTP ${response.status}.${suffix}`);
        }
        return;
      }

      const text = await response.text();
      if (text.trim().length === 0) {
        if (!response.ok) {
          const retryAfter = response.headers?.get?.("retry-after");
          const suffix = retryAfter ? ` Retry after ${retryAfter}s.` : "";
          logErr(`Remote server returned empty HTTP ${response.status} response.`);
          writeRpcError(requestId, -32000, `Remote MCP server returned HTTP ${response.status}.${suffix}`);
        } else {
          logErr("Remote server returned an empty body for a JSON-RPC request.");
          writeRpcError(requestId, -32603, "Remote MCP server returned an empty response.");
        }
        return;
      }

      let bodyJson;
      try {
        bodyJson = JSON.parse(text);
      } catch {
        const retryAfter = response.headers?.get?.("retry-after");
        const suffix = retryAfter ? ` Retry after ${retryAfter}s.` : "";
        logErr(`Remote server returned non-JSON response (HTTP ${response.status}).`);
        writeRpcError(requestId, -32000, `Remote MCP server returned HTTP ${response.status} with non-JSON body.${suffix}`);
        return;
      }

      if (isInit) {
        captureProtocolVersion(bodyJson, requestedProtocolVersion);
      }

      if (isObject(bodyJson) && Object.hasOwn(bodyJson, "error") && bodyJson.id === null && requestId !== null) {
        bodyJson = { ...bodyJson, id: requestId };
      }

      writeMessage(bodyJson);
    } catch (err) {
      if (closed) return;
      const isAbort = err instanceof Error && (err.name === "AbortError" || controller.signal.aborted);
      const detail = isAbort
        ? `Request to ${url} timed out after ${timeoutMs}ms.`
        : `Network error contacting ${url}: ${err instanceof Error ? err.message : String(err)}`;
      logErr(detail);
      if (!notification) {
        writeRpcError(requestId, -32000, detail);
      }
    } finally {
      clearTimeout(timer);
      controllers.delete(controller);
    }
  };

  /**
   * Dispatch a single stdin line, gating post-initialize calls on initialization.
   * @param {string} line
   */
  const dispatchLine = (line) => {
    const trimmed = line.trim();
    if (trimmed.length === 0) return;

    let isInit = false;
    try {
      const peek = JSON.parse(trimmed);
      isInit = isObject(peek) && peek.method === "initialize";
    } catch {
      // Handled inside forwardLine.
    }

    const task = forwardLine(trimmed).finally(() => {
      inFlight.delete(task);
    });
    inFlight.add(task);

    if (isInit) {
      initPromise = task;
    }
  };

  const close = () => {
    if (closed) return;
    closed = true;
    for (const controller of controllers) {
      controller.abort(new Error("closed"));
    }
    controllers.clear();
    if (typeof input.pause === "function") {
      input.pause();
    }
  };

  /**
   * Start reading newline-delimited JSON-RPC messages from `input` and resolve
   * once `input` ends and all in-flight requests finish.
   * @returns {Promise<void>}
   */
  const start = () =>
    new Promise((resolve) => {
      let buffer = "";
      let finished = false;

      const done = async () => {
        if (finished) return;
        finished = true;
        if (buffer.trim().length > 0 && !closed) {
          dispatchLine(buffer);
          buffer = "";
        }
        await Promise.allSettled([...inFlight]);
        resolve();
      };

      const onOutputError = (err) => {
        if (err && err.code === "EPIPE") {
          close();
          void done();
          return;
        }
        logErr(`stdout error: ${err instanceof Error ? err.message : String(err)}`);
      };

      output.on("error", onOutputError);
      if (typeof input.setEncoding === "function") {
        input.setEncoding("utf8");
      }

      input.on("data", (chunk) => {
        if (closed) return;
        buffer += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
        let idx = buffer.indexOf("\n");
        while (idx !== -1) {
          const line = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 1);
          dispatchLine(line);
          idx = buffer.indexOf("\n");
        }
      });

      input.on("end", () => {
        void done();
      });

      input.on("close", () => {
        void done();
      });

      input.on("error", (err) => {
        logErr(`stdin error: ${err instanceof Error ? err.message : String(err)}`);
        void done();
      });
    });

  return {
    url,
    start,
    close,
    getSessionId: () => sessionId,
    getProtocolVersion: () => protocolVersion,
  };
}
