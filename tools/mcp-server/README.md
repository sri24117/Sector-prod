# SEctOr MCP server (stub)

Design and guardrails: [`docs/specs/mcp-server.md`](../../docs/specs/mcp-server.md).

`server.mjs` is a dependency-free stdio MCP server. It lists the planned tools with
their input schemas and answers every call with "not implemented yet". It reads no
data and calls no API, so it is safe to connect anywhere. It sits outside the pnpm
workspace on purpose: it adds nothing to the lockfile or CI until it is built for real.

```sh
# Smoke test (prints four JSON-RPC replies)
node tools/mcp-server/server.mjs < tools/mcp-server/smoke.jsonl

# Review the catalogue in Claude Code
claude mcp add sector-stub -- node "$PWD/tools/mcp-server/server.mjs"
```

Checked 2026-12-11: `claude mcp list` shows it as Connected.
