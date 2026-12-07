import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { layoutRoot } from "./layout.ts";
import { tokenFingerprint } from "./instance-lock.ts";
import { writeFileAtomic } from "./persist.ts";

/**
 * Which runner a data directory belongs to, kept for good in `<dataDir>/state/owner.json`.
 *
 * The pid lock (`instance-lock.ts`) only says who runs here right now. This says whose workspaces these are: once a
 * runner has connected from a data directory, another runner (a different runner id) refuses to serve from it, so it
 * can never list, archive or overwrite workspaces that are not its own. A copied, shared or reused `RUNNER_DATA_DIR`
 * is how workspaces were lost before.
 */
export interface DataDirOwner {
	/** Random, made on the first start: tells this data directory's boxes apart from another runner's on the same Docker host. */
	instanceId: string;
	/** The runner id the API welcomed this data directory with; null until the first connection. */
	runnerId: string | null;
	/** `tokenFingerprint` of the token that claimed it. */
	fingerprint: string | null;
	claimedAt: string | null;
	host: string;
}

/** `state/owner.json` of the data directory's first org (under `orgs/default` once the layout was migrated). */
export const ownerPath = (dataDir: string) => join(layoutRoot(dataDir), "state", "owner.json");

export function readOwner(dataDir: string): DataDirOwner | null {
	const file = ownerPath(dataDir);
	if (!existsSync(file)) return null;
	try {
		const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<DataDirOwner>;
		if (typeof parsed.instanceId !== "string" || !parsed.instanceId) return null;
		return { instanceId: parsed.instanceId, runnerId: typeof parsed.runnerId === "string" ? parsed.runnerId : null, fingerprint: typeof parsed.fingerprint === "string" ? parsed.fingerprint : null, claimedAt: typeof parsed.claimedAt === "string" ? parsed.claimedAt : null, host: typeof parsed.host === "string" ? parsed.host : "" };
	} catch {
		// Unreadable: never guess an owner from it, and never overwrite it either (see `ensureOwner`).
		return null;
	}
}

const write = (dataDir: string, owner: DataDirOwner) => writeFileAtomic(ownerPath(dataDir), `${JSON.stringify(owner, null, 2)}\n`);

/** The owner record, made (unclaimed, with a fresh instance id) on the first start of a data directory. */
export function ensureOwner(dataDir: string): DataDirOwner {
	const existing = readOwner(dataDir);
	if (existing) return existing;
	// A file that is there but unreadable is kept for a person to look at; this process works with an id of its own.
	const owner: DataDirOwner = { instanceId: randomBytes(6).toString("hex"), runnerId: null, fingerprint: null, claimedAt: null, host: hostname() };
	if (!existsSync(ownerPath(dataDir))) write(dataDir, owner);
	return owner;
}

/**
 * Called with the runner id from the API's welcome, before any request is served. Null when this runner may serve
 * from the data directory (claiming it on the first connection); otherwise why not. `orgId`: the directory is that
 * org's under `orgs/` (a session added with `add-org`), whose way out is another command than the first org's.
 */
export function verifyOwner(dataDir: string, runnerId: string, token: string, orgId?: string): string | null {
	const owner = ensureOwner(dataDir);
	if (owner.runnerId === runnerId) return null;
	if (owner.runnerId === null) {
		write(dataDir, { ...owner, runnerId, fingerprint: tokenFingerprint(token), claimedAt: new Date().toISOString(), host: hostname() });
		return null;
	}
	const claimed = `${dataDir} belongs to computer ${owner.runnerId} (claimed ${owner.claimedAt ?? "earlier"} on ${owner.host || "another host"}), not to ${runnerId}.`;
	if (orgId)
		return `${claimed} If ${owner.runnerId} was removed in Yard, run: yard runner add-org ${orgId} <token> again (it checks both tokens and takes the directory over), or: yard runner adopt-data-dir --org ${orgId} --yes`;
	return `${claimed} Two computers must never share a data directory: give this one its own RUNNER_DATA_DIR. If this computer really takes the directory over, run: yard runner adopt-data-dir`;
}

/** `yard runner adopt-data-dir`: forgets who owned the data directory, so the next runner to connect claims it. */
export function releaseOwner(dataDir: string): DataDirOwner | null {
	const owner = readOwner(dataDir);
	if (!owner) return null;
	write(dataDir, { ...owner, runnerId: null, fingerprint: null, claimedAt: null });
	return owner;
}
