/**
 * Who this runner's proxy is. Several runners can share one Docker daemon, so the proxy's container and network
 * carry a per-runner id: `yard-proxy-<id>`. The id is written once to `<dataDir>/runner-id` and read on every start, so
 * moving or renaming the data directory keeps the proxy's name, and the routes in front of it stay where they are.
 * It does not come from the registered runner id (not known before the first connect) or from a hash of the path
 * (a moved directory would change it and orphan the proxy).
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "../persist.ts";

/** What an id may be: it ends up in container and network names. */
const ID = /^[a-z0-9][a-z0-9_.-]{0,39}$/;
/** A container named exactly like a proxy of an earlier version. */
export const LEGACY_PROXY = "yard-proxy";

export interface ProxyNames {
	id: string;
	container: string;
	network: string;
}

export const runnerIdFile = (dataDir: string) => join(dataDir, "runner-id");

/** `yard-proxy-<id>` (the same for the network); a `suffix` when the plain name belongs to another runner. */
export function proxyNames(id: string, suffix = 0): ProxyNames {
	const name = suffix > 0 ? `${LEGACY_PROXY}-${id}-${suffix + 1}` : `${LEGACY_PROXY}-${id}`;
	return { id, container: name, network: name };
}

/**
 * The id of this runner's proxy: `RUNNER_HOSTING_PROXY_NAME` when set, else the one in `<dataDir>/runner-id`, which
 * is made (8 random hex characters) the first time. A file that is not an id is replaced; a disk that cannot be
 * written costs the stability only (a new id at the next start), never the start.
 */
export function readRunnerId(dataDir: string, env: Record<string, string | undefined> = process.env): string {
	const override = env.RUNNER_HOSTING_PROXY_NAME?.trim().toLowerCase().replace(/^yard-proxy-/, "");
	if (override && ID.test(override)) return override;
	const file = runnerIdFile(dataDir);
	try {
		if (existsSync(file)) {
			const id = readFileSync(file, "utf8").trim();
			if (ID.test(id)) return id;
		}
	} catch {
		// Made again below.
	}
	const id = randomBytes(4).toString("hex");
	try {
		writeFileAtomic(file, `${id}\n`, 0o600);
	} catch {
		// A read-only disk: the id lives for this process.
	}
	return id;
}

/** The id in `<dataDir>/runner-id` (or the override), without making one: for the doctor, which must not change anything. */
export function peekRunnerId(dataDir: string, env: Record<string, string | undefined> = process.env): string | null {
	const override = env.RUNNER_HOSTING_PROXY_NAME?.trim().toLowerCase().replace(/^yard-proxy-/, "");
	if (override && ID.test(override)) return override;
	try {
		const id = readFileSync(runnerIdFile(dataDir), "utf8").trim();
		return ID.test(id) ? id : null;
	} catch {
		return null;
	}
}
