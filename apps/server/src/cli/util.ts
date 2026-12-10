/** Small helpers the `yard` CLI's commands share. */
import { normalizeServer, serverFromEnv } from "../config.ts";

/** The official Yard. `--server` / `YARD_SERVER` point the CLI at another (self-hosted) one. */
export const DEFAULT_API_URL = "https://api.useyard.app";

/** How a server is shown to people: `useyard.app` for the official one, else its host. */
export function serverLabel(url: string): string {
	if (url === DEFAULT_API_URL) return "useyard.app";
	try {
		const u = new URL(url);
		return u.protocol === "https:" ? u.host : url;
	} catch {
		return url;
	}
}

export const say = (line: string) => console.log(line);
export const fail = (line: string) => console.error(`yard: ${line}`);

export function arg(name: string): string | undefined {
	const i = process.argv.indexOf(name.length === 1 ? `-${name}` : `--${name}`);
	return i > -1 ? process.argv[i + 1] : undefined;
}
export const has = (name: string) => process.argv.includes(`--${name}`);

/** `--server`. */
export const serverArg = () => arg("server");

/** The Yard a command talks to: the flag, then `YARD_SERVER`, then `saved` (read only when needed), then the official one. */
export function serverFor(saved: string | null | undefined | (() => string | null | undefined)): string {
	const flag = serverArg();
	return flag ? normalizeServer(flag) : (serverFromEnv() ?? (typeof saved === "function" ? saved() : saved) ?? DEFAULT_API_URL);
}

/** Positional arguments after the command words, skipping `--flag value` pairs. */
export function positionals(skip: number, flagsWithValues: string[] = []): string[] {
	const out: string[] = [];
	const args = process.argv.slice(2 + skip);
	for (let i = 0; i < args.length; i++) {
		const a = args[i]!;
		if (a.startsWith("--")) {
			if (flagsWithValues.includes(a.slice(2))) i++;
			continue;
		}
		out.push(a);
	}
	return out;
}
