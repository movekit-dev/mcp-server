# @movekit-dev/mcp-server

[![npm version](https://img.shields.io/npm/v/%40movekit-dev%2Fmcp-server.svg)](https://www.npmjs.com/package/@movekit-dev/mcp-server)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js >= 18](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](package.json)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](package.json)

Official zero-dependency Model Context Protocol (MCP) server for [MoveKit](https://movekit.com): <!-- movekit:count -->711<!-- /movekit:count --> looping 3D exercise animations, muscle and equipment filters, form cues, coverage checks, and interactive workout views.

Works out of the box with **no API key** in Claude Desktop, Claude Code, Cursor, VS Code, Codex, and ChatGPT.

- **Official MCP Registry:** `com.movekit/exercise-catalog`
- **npm package:** `@movekit-dev/mcp-server`
- **Direct Streamable HTTP endpoints:** `https://movekit.com/mcp/catalog` (keyless) and `https://movekit.com/mcp` (account / sample)
- **Docs:** [movekit.com/docs/agents/mcp](https://movekit.com/docs/agents/mcp)

## How it works

`@movekit-dev/mcp-server` is a lightweight, zero-dependency stdio-to-Streamable-HTTP bridge written in plain Node.js ESM (Node 18+):

- **Keyless mode (default):** Forwards MCP JSON-RPC requests over HTTPS to `https://movekit.com/mcp/catalog`. Exposes 9 read-only catalogue and visual workout tools with no account required.
- **API key mode:** Set `MOVEKIT_API_KEY` (or pass `--api-key`) to automatically connect to `https://movekit.com/mcp` with `Authorization: Bearer <key>`. Adds `list_owned`, `get_buying_facts`, and per-exercise `owned` flags.
- **Custom URL:** Pass `--url <url>` or set `MOVEKIT_MCP_URL` to target any Streamable HTTP MCP endpoint.

If your client natively supports Streamable HTTP MCP servers (Claude Code, Cursor, VS Code, Codex, ChatGPT), you can connect directly to `https://movekit.com/mcp/catalog` or `https://movekit.com/mcp` without installing anything. Use `@movekit-dev/mcp-server` when your host expects a local stdio command (such as Claude Desktop, Docker, or local MCP runners).

## Quick setup

### Claude Desktop

Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "movekit": {
      "command": "npx",
      "args": ["-y", "@movekit-dev/mcp-server"]
    }
  }
}
```

With an optional MoveKit API key to check owned exercises:

```json
{
  "mcpServers": {
    "movekit": {
      "command": "npx",
      "args": ["-y", "@movekit-dev/mcp-server"],
      "env": {
        "MOVEKIT_API_KEY": "mk_live_your_key"
      }
    }
  }
}
```

### Claude Code

Direct Streamable HTTP (recommended, no install):

```bash
claude mcp add --transport http movekit https://movekit.com/mcp/catalog
```

Or via this stdio package:

```bash
claude mcp add movekit -- npx -y @movekit-dev/mcp-server
```

With your MoveKit API key (direct HTTP):

```bash
claude mcp add --transport http movekit https://movekit.com/mcp \
  --header "Authorization: Bearer $MOVEKIT_API_KEY"
```

### Cursor

Add to `.cursor/mcp.json` (stdio):

```json
{
  "mcpServers": {
    "movekit": {
      "command": "npx",
      "args": ["-y", "@movekit-dev/mcp-server"]
    }
  }
}
```

Or direct Streamable HTTP:

```json
{
  "mcpServers": {
    "movekit": {
      "url": "https://movekit.com/mcp"
    }
  }
}
```

### VS Code

Add to `.vscode/mcp.json` (stdio):

```json
{
  "servers": {
    "movekit": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@movekit-dev/mcp-server"]
    }
  }
}
```

Or direct Streamable HTTP:

```json
{
  "servers": {
    "movekit": {
      "type": "http",
      "url": "https://movekit.com/mcp"
    }
  }
}
```

### Codex

Direct Streamable HTTP:

```bash
codex mcp add movekit --url https://movekit.com/mcp
```

Or via this stdio package:

```bash
codex mcp add movekit -- npx -y @movekit-dev/mcp-server
```

With your MoveKit API key:

```bash
codex mcp add movekit --url https://movekit.com/mcp \
  --bearer-token-env-var MOVEKIT_API_KEY
```

### ChatGPT

In ChatGPT, open **Settings -> Apps / Connectors -> Create** (custom MCP server) and enter:

- **URL:** `https://movekit.com/mcp/catalog`
- **Authentication:** None (no API key required)

## Available tools

| Tool | Endpoints | Description |
| --- | --- | --- |
| `search_exercises` | `/mcp/catalog`, `/mcp` | Search <!-- movekit:count -->711<!-- /movekit:count --> exercises by name, muscle, or equipment with preview links |
| `get_exercise` | `/mcp/catalog`, `/mcp` | Read public metadata fields for one exercise by ID or slug |
| `get_exercise_cues` | `/mcp/catalog`, `/mcp` | Read audited step-by-step form cues, summary, and common mistakes |
| `find_alternatives` | `/mcp/catalog`, `/mcp` | Find swap exercises targeting the same primary muscles |
| `check_coverage` | `/mcp/catalog`, `/mcp` | Match up to 200 exercise names conservatively against the catalogue |
| `list_filters` | `/mcp/catalog`, `/mcp` | List all muscle and equipment filter labels with exercise counts |
| `render_workout_plan` | `/mcp/catalog`, `/mcp` | Render a compact 3D looping workout card in MCP Apps hosts |
| `show_exercise` | `/mcp/catalog`, `/mcp` | Render a single-exercise 3D looping demo with muscles and cues |
| `browse_exercises` | `/mcp/catalog`, `/mcp` | Open an interactive 3D exercise picker in MCP Apps hosts |
| `list_owned` | `/mcp` | Count and list exercises owned by the authenticated account (or sample account) |
| `get_buying_facts` | `/mcp` | Read file formats, license terms, USD list prices, and delivery options |

## CLI options and environment variables

```text
Usage:
  npx -y @movekit-dev/mcp-server [options]

Options:
  --api-key <key>     MoveKit API key (switches default endpoint to https://movekit.com/mcp)
  --url <url>         Custom Streamable HTTP MCP endpoint URL
  --timeout <ms>      Per-request HTTP timeout in milliseconds (default: 30000)
  -v, --version       Print version and exit
  -h, --help          Show help and exit

Environment variables:
  MOVEKIT_API_KEY         Optional MoveKit API key
  MOVEKIT_MCP_URL         Optional custom Streamable HTTP endpoint URL
  MOVEKIT_MCP_TIMEOUT_MS  Optional request timeout in milliseconds
```

Precedence: CLI flags override environment variables. Diagnostics are written exclusively to `stderr`; `stdout` carries only newline-delimited JSON-RPC 2.0 frames.

## Free vs Paid

MoveKit keeps catalogue discovery free and sells clean, unwatermarked commercial assets as one-time purchases (with an optional hosting add-on if you want MoveKit to serve your owned files by URL).

| Tier | What you get | Price |
| --- | --- | --- |
| **Free catalogue and MCP** | Full search across all <!-- movekit:count -->711<!-- /movekit:count --> exercises via MCP and `/catalog.json`, watermarked preview videos and posters for evaluation and development, 2-exercise free sample ZIP (`pull-ups`, `dumbbell-chest-fly`), and CC BY 4.0 metadata in `movekit-dev/exercise-database`. Rate limits on `/mcp/catalog`: 30 req/min and 1,000 req/day (60 cue reads/day). | $0 (no key required) |
| **Individual clips** | Clean, unwatermarked high-resolution H.264 MP4 video (loopable, not seamless), first-frame PNG poster, print-grade poster, JSON/CSV metadata, and API key access. Commercial use with no attribution required; self-hosting allowed. | $<!-- movekit:price-clip -->4.99<!-- /movekit:price-clip --> per exercise (one-time) |
| **Exercise packs** | Starter Pack (<!-- movekit:pack-starter -->176<!-- /movekit:pack-starter --> exercises, $<!-- movekit:price-starter -->199<!-- /movekit:price-starter -->), Home Pack (<!-- movekit:pack-home -->389<!-- /movekit:pack-home --> exercises, $<!-- movekit:price-home -->269<!-- /movekit:price-home -->), Gym Pack (<!-- movekit:pack-gym -->484<!-- /movekit:pack-gym --> exercises, $<!-- movekit:price-gym -->329<!-- /movekit:price-gym -->), Complete Pack (<!-- movekit:pack-complete -->711<!-- /movekit:pack-complete --> exercises, $<!-- movekit:price-complete -->399<!-- /movekit:price-complete -->). Includes API access and 12 months of qualifying new releases on new pack purchases; everything added stays licensed permanently (renewal is optional). | $<!-- movekit:price-starter -->199<!-- /movekit:price-starter --> to $<!-- movekit:price-complete -->399<!-- /movekit:price-complete --> (one-time) |

See [movekit.com/pricing](https://movekit.com/pricing) and [movekit.com/license](https://movekit.com/license) for full details.

## Docker

A lightweight `node:22-alpine` non-root `Dockerfile` is included:

```bash
docker build -t movekit-mcp-server .
docker run -i --rm movekit-mcp-server
```

Pass `-e MOVEKIT_API_KEY=mk_live_...` to connect to `https://movekit.com/mcp`.

## Related MoveKit packages

- [movekit (npm)](https://www.npmjs.com/package/movekit): Zero-dependency TypeScript SDK and `npx movekit` CLI importer
- [movekit-dev/exercise-database](https://github.com/movekit-dev/exercise-database): Open CC BY 4.0 JSON and CSV exercise metadata dataset
- [movekit-dev/agent-skills](https://github.com/movekit-dev/agent-skills): Official agent skills and plugins for Claude Code, Cursor, and Codex
- [MoveKit MCP docs](https://movekit.com/docs/agents/mcp): Full reference and interactive examples

## License

MIT. See [LICENSE](LICENSE).
