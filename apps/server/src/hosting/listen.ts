/**
 * The listen address of a runner that runs behind another proxy. Several runners can share one server, each needs
 * its own port, and the proxy in front (Coolify's Traefik) has a route to exactly that port: the choice is made once,
 * written down, and never silently changed afterwards.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isPrivateHost } from "@yard/shared/protocol";
import { writeFileAtomic } from "../persist.ts";

/** Where a runner behind another proxy listens first (on 127.0.0.1); the next free port when it is taken. */
export const BEHIND_PROXY_PORT = 8443;
/** How many ports after the first one are looked at. */
export const PORT_SEARCH = 50;

const file = (dataDir: string) => join(dataDir, "listen.json");
/** Where earlier versions wrote the choice (only for a runner behind another proxy); read when there is no `listen.json`. */
const oldFile = (dataDir: string) => join(dataDir, "behind-listen.json");

/** The address chosen earlier for this runner, or null (none, or a file that is not one). */
export function readChosenListen(dataDir: string): string | null {
	try {
		const v = JSON.parse(readFileSync(existsSync(file(dataDir)) ? file(dataDir) : oldFile(dataDir), "utf8")) as { listen?: unknown };
		return typeof v.listen === "string" && /^[^\s:]+:\d{1,5}$/.test(v.listen) && isPrivateHost(v.listen.slice(0, v.listen.lastIndexOf(":"))) ? v.listen : null;
	} catch {
		return null;
	}
}

/** Writes the address down; a read-only disk only costs the stability, so it never throws. `host` says why this one. */
export function writeChosenListen(dataDir: string, listen: string, why = "auto"): void {
	try {
		writeFileAtomic(file(dataDir), `${JSON.stringify({ listen, why, at: new Date().toISOString() })}\n`, 0o600);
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
 * The host a runner behind another proxy binds. A front proxy in a container (Coolify's Traefik) cannot reach the
 * host's loopback: a 127.0.0.1 upstream answers 502 from there. So when a container (or something Docker's own
 * `docker-proxy` listens for) holds the port, the Docker bridge gateway (typically 172.17.0.1) is the address both
 * sides reach. Loopback only when a process of the host itself holds it (nothing in a container has to get here),
 * or when Docker has no bridge gateway to offer. Never 0.0.0.0.
 */
export function bindHostBehind(owner: { kind: "container" | "process" | "unknown" }, gateway: string | null): string {
	if (owner.kind === "process") return "127.0.0.1";
	return gateway && isPrivateHost(gateway) ? gateway : "127.0.0.1";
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
