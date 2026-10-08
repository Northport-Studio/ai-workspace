import type { ResolvedMcp } from "@yard/shared/protocol";

/**
 * An MCP server as an adapter writes it into its CLI's configuration: every secret is a variable of the turn's
 * environment, named here, so no argv, file or log line holds a value (`__fixtures__/mcp-probes.md`).
 */
export interface McpLaunch {
	name: string;
	transport: "http" | "stdio";
	url?: string;
	command?: string;
	args: string[];
	/** Header → the variable holding its value. */
	headers: Record<string, string>;
	/** The server's variable → the variable holding its value. */
	env: Record<string, string>;
	/** Variables of the turn's own environment the server needs as they are. */
	passEnv: string[];
}

/**
 * The launches, the variables to add to the turn's environment, and the values to keep out of every log. `yard-mcp`
 * (the bridge for connected services) is started from the runner's tools directory, where every driver has it.
 */
export function prepareMcp(servers: readonly ResolvedMcp[] | undefined, toolsDir?: string): { launches: McpLaunch[]; env: Record<string, string>; secrets: string[] } {
	const env: Record<string, string> = {};
	const secrets: string[] = [];
	const launches = (servers ?? []).map((server, i): McpLaunch => {
		const hold = (kind: "H" | "E", values: Record<string, string>) =>
			Object.fromEntries(
				Object.entries(values).map(([name, value], j) => {
					const variable = `YARD_MCP_${i + 1}_${kind}${j + 1}`;
					env[variable] = value;
					secrets.push(value);
					return [name, variable];
				}),
			);
		const bridge = toolsDir && server.transport === "stdio" && server.command === "yard-mcp";
		return {
			name: server.name,
			transport: server.transport,
			url: server.url,
			command: bridge ? "bun" : server.command,
			args: bridge ? [`${toolsDir}/yard-mcp.ts`, ...(server.args ?? [])] : (server.args ?? []),
			headers: hold("H", server.headers ?? {}),
			env: hold("E", server.env ?? {}),
			passEnv: server.passEnv ?? [],
		};
	});
	return { launches, env, secrets };
}

/** Claude Code's `--mcp-config` document: `${VAR}` is expanded from the CLI's environment, which stdio servers also inherit. */
export function claudeMcpConfig(launches: readonly McpLaunch[]): string {
	const ref = (map: Record<string, string>) => Object.fromEntries(Object.entries(map).map(([name, variable]) => [name, `\${${variable}}`]));
	const servers = Object.fromEntries(
		launches.map((l) => [l.name, l.transport === "http" ? { type: "http", url: l.url, headers: ref(l.headers) } : { type: "stdio", command: l.command, args: l.args, env: ref(l.env) }]),
	);
	return JSON.stringify({ mcpServers: servers });
}

/**
 * Codex's `-c mcp_servers.<name>.…` overrides (TOML values; JSON strings and arrays are valid TOML). Codex passes a
 * stdio server only the variables named in `env_vars`, under their own names, and takes `env` values literally: a
 * server's own variables are mapped by a small `sh` wrapper from the turn's.
 */
export function codexMcpArgs(launches: readonly McpLaunch[]): string[] {
	const out: string[] = [];
	const set = (name: string, key: string, value: string) => out.push("-c", `mcp_servers.${name}.${key}=${value}`);
	const table = (map: Record<string, string>) => `{${Object.entries(map).map(([k, v]) => `${JSON.stringify(k)}=${JSON.stringify(v)}`).join(",")}}`;
	for (const l of launches) {
		if (l.transport === "http") {
			set(l.name, "url", JSON.stringify(l.url ?? ""));
			if (Object.keys(l.headers).length) set(l.name, "env_http_headers", table(l.headers));
			continue;
		}
		const mapped = Object.entries(l.env);
		const wrap = mapped.length > 0;
		const command = wrap ? "sh" : (l.command ?? "");
		const args = wrap ? ["-c", `exec env ${mapped.map(([name, variable]) => `${name}="$${variable}"`).join(" ")} "$0" "$@"`, l.command ?? "", ...l.args] : l.args;
		set(l.name, "command", JSON.stringify(command));
		set(l.name, "args", JSON.stringify(args));
		const pass = [...mapped.map(([, variable]) => variable), ...l.passEnv];
		if (pass.length) set(l.name, "env_vars", JSON.stringify(pass));
	}
	return out;
}
