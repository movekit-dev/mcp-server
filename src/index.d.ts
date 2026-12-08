export declare const VERSION: string;
export declare const DEFAULT_CATALOG_URL: "https://movekit.com/mcp/catalog";
export declare const DEFAULT_ACCOUNT_URL: "https://movekit.com/mcp";
export declare const DEFAULT_TIMEOUT_MS: number;
export declare const HELP_TEXT: string;

export interface CliConfig {
  url: string;
  apiKey?: string;
  timeoutMs: number;
  help: boolean;
  version: boolean;
}

export interface BridgeOptions {
  url?: string;
  apiKey?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  input?: NodeJS.ReadableStream;
  output?: NodeJS.WritableStream;
  errOutput?: NodeJS.WritableStream;
  userAgent?: string;
}

export interface BridgeInstance {
  readonly url: string;
  start(): Promise<void>;
  close(): void;
  getSessionId(): string | null;
  getProtocolVersion(): string | null;
}

export declare function parseCliArgs(
  argv: string[],
  env?: Record<string, string | undefined>,
): CliConfig;

export declare function parseSseStream(
  body: ReadableStream<Uint8Array>,
  onData: (data: string) => void,
): Promise<void>;

export declare function createBridge(options?: BridgeOptions): BridgeInstance;
