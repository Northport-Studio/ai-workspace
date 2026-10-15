/**
 * The listen address of a runner that runs behind another proxy. Several runners can share one server, each needs
 * its own port, and the proxy in front (Coolify's Traefik) has a route to exactly that port: the choice is made once,
 * written down, and never silently changed afterwards.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isPrivateHost } from "@yard/shared/protocol";
import { writeFileAtomic } from "../persist.ts";

/** Where a runner behind another proxy listens first (on 127.0.0.1); the next free port when it is taken. */
export const BEHIND_PROXY_PORT = 8443;
/** How many ports after the first one are looked at. */
export const PORT_SEARCH = 50;

const file = (dataDir: string) => join(dataDir, "behind-listen.json");

/** The address chosen earlier for this runner, or null (none, or a file that is not one). */
export function readChosenListen(dataDir: string): string | null {
	try {
		const v = JSON.parse(readFileSync(file(dataDir), "utf8")) as { listen?: unknown };
		return typeof v.listen === "string" && /^[^\s:]+:\d{1,5}$/.test(v.listen) && isPrivateHost(v.listen.slice(0, v.listen.lastIndexOf(":"))) ? v.listen : null;
	} catch {
		return null;
	}
}

/** Writes the address down; a read-only disk only costs the stability, so it never throws. */
export function writeChosenListen(dataDir: string, listen: string): void {
	try {
		writeFileAtomic(file(dataDir), `${JSON.stringify({ listen, at: new Date().toISOString() })}\n`, 0o600);
	} catch {
		// The next start picks a port again.
	}
}

/** The first port from `start` for which `taken` says false, or null when none of the next `PORT_SEARCH` is free. */
export async function firstFreePort(start: number, taken: (port: number) => Promise<boolean>): Promise<number | null> {
	for (let port = start; port < start + PORT_SEARCH && port <= 65535; port++) {
		if (!(await taken(port))) return port;
	}
	return null;
}

/**
 * The address to suggest for a listen address that is taken: always a loopback or private host (the host in use when
 * it is one, else 127.0.0.1; never 0.0.0.0), on the next port after it, or from 8443 for a port below that.
 */
export function suggestionFor(listen: string): { host: string; start: number } {
	const i = listen.lastIndexOf(":");
	const host = listen.slice(0, i);
	const port = Number(listen.slice(i + 1));
	const private_ = host !== "0.0.0.0" && host !== "[::]" && isPrivateHost(host);
	return { host: private_ ? host : "127.0.0.1", start: port >= BEHIND_PROXY_PORT ? port + 1 : BEHIND_PROXY_PORT };
}
