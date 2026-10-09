# MCP servers in the agent CLIs: what the real CLIs did

Probed on 2026-10-08 with a stdio server and a Streamable-HTTP server that log what they receive
(environment, argv, request headers). The adapters' MCP mappings (`claude.ts`, `codex.ts`) follow this.

## Claude Code 2.1.292

    claude --mcp-config '<json>' --print --output-format stream-json --verbose

- `--mcp-config` takes an inline JSON string as well as a file; it is variadic, so another flag must follow it.
- `${VAR}` is expanded from the CLI's environment in a stdio server's `args` and `env`, and in an HTTP server's
  `headers` (`"Authorization": "Bearer ${MCP_1_AUTH}"` arrived as `Bearer tok123`).
- A stdio server inherits the CLI's environment.
- The `init` line lists the servers and their tools as `mcp__<server>__<tool>`: `claude-mcp-init.jsonl`.

## Codex CLI 0.160.1

    codex exec --json … -c 'mcp_servers.<name>.command="…"' -c 'mcp_servers.<name>.args=[…]' \
      -c 'mcp_servers.<name>.env_vars=["VAR"]' -c 'mcp_servers.<name>.url="…"' \
      -c 'mcp_servers.<name>.env_http_headers={"X-Api-Key"="VAR"}'

- A stdio server does not inherit the environment: only the variables named in `env_vars` pass through, under
  their own names. Values in `env = {…}` are literal (no expansion).
- `env_http_headers` maps a header to the variable holding its value (`Authorization` → `Bearer tok123` arrived).
- Servers start before the model is called (they were initialised and listed with an invalid API key).

## Cursor Agent 2026.10.01

`cursor-agent mcp list`: "No MCP servers configured (expected in .cursor/mcp.json or ~/.cursor/mcp.json)". There is
no flag and no config-directory variable for MCP servers, so Yard does not give Cursor turns MCP servers (writing
into the project or the home would leave a file in the workspace).
