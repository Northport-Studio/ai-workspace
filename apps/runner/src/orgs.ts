import { cpSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { loadPersistedConfig, tokenHash, updatePersistedConfig } from "./persist.ts";

/** The first org's namespace under `orgs/` (the layout of a single-org runner moves there). */
export const PRIMARY_ORG = "default";

const ORG_ID = /^[a-z0-9][a-z0-9_-]{0,62}$/i;
export const validOrgId = (id: string) => ORG_ID.test(id);

/** Per-org namespace: directory, Docker label, name prefixes. One proxy and listen address stay per process. */
export function orgNamespace(dataDir: string, orgId: string) {
	if (!validOrgId(orgId)) throw new Error(`invalid org id: ${orgId}`);
	return {
		dir: join(dataDir, "orgs", orgId),
		label: { "yard.org": orgId },
		containerPrefix: `yard-${orgId}-`,
		networkPrefix: `yard-net-${orgId}-`,
		accountPrefix: `yo${orgId.slice(0, 8).replace(/[^a-z0-9]/gi, "")}-`,
		/** Route key in the shared proxy; keeps routes of two orgs apart even if names collide. */
		routeKey: (host: string) => `${orgId}:${host}`,
	};
}

/** True when a Docker resource (by its labels) belongs to this org. Cross-org lookups must fail. */
export const ownedBy = (orgId: string, labels: Record<string, string> | undefined) => labels?.["yard.org"] === orgId;

export type OrgEntry = NonNullable<ReturnType<typeof loadPersistedConfig>>["orgs"] extends (infer E)[] | undefined ? E : never;

export function listOrgs(dataDir: string): OrgEntry[] {
	return loadPersistedConfig(dataDir)?.orgs ?? [];
}

/** Stores another org's token. The same token twice, or the same id twice, is refused. */
export function addOrg(dataDir: string, id: string, token: string): OrgEntry {
	if (!validOrgId(id)) throw new Error(`invalid org id: ${id}`);
	if (id === PRIMARY_ORG) throw new Error(`${PRIMARY_ORG} is the first org's own namespace: pick another id`);
	if (token.trim().length < 3 || /\s/.test(token)) throw new Error("that does not look like a runner token");
	const saved = loadPersistedConfig(dataDir);
	const orgs = saved?.orgs ?? [];
	if (orgs.some((o) => o.id === id)) throw new Error(`org ${id} is already added`);
	if (token === saved?.token || orgs.some((o) => tokenHash(o.token) === tokenHash(token))) throw new Error("this token is already used by another org");
	const entry = { id, token };
	updatePersistedConfig(dataDir, { orgs: [...orgs, entry] });
	mkdirSync(orgNamespace(dataDir, id).dir, { recursive: true });
	return entry;
}

/** Stops serving the org; its data directory stays. */
export function removeOrg(dataDir: string, id: string): void {
	const orgs = listOrgs(dataDir);
	if (!orgs.some((o) => o.id === id)) throw new Error(`org ${id} is not added`);
	updatePersistedConfig(dataDir, { orgs: orgs.filter((o) => o.id !== id) });
}

const MOVED = ["state", "home", "archive", "trash"];

/**
 * Moves the single-org layout under `orgs/<id>/` in place. State is copied to `backup-<id>/` first; `rollbackOrgLayout`
 * restores it. Idempotent: a marker file records a finished migration.
 */
export function migrateToOrgLayout(dataDir: string, orgId: string): { migrated: boolean; backup?: string } {
	const ns = orgNamespace(dataDir, orgId);
	const marker = join(dataDir, "orgs", ".migrated");
	if (existsSync(marker)) return { migrated: false };
	const backup = join(dataDir, `backup-pre-orgs`);
	mkdirSync(backup, { recursive: true });
	const moved: string[] = [];
	for (const name of MOVED) {
		const from = join(dataDir, name);
		if (!existsSync(from)) continue;
		cpSync(from, join(backup, name), { recursive: true });
		moved.push(name);
	}
	writeFileSync(join(backup, "moved.json"), JSON.stringify({ orgId, moved }));
	mkdirSync(ns.dir, { recursive: true });
	for (const name of moved) renameSync(join(dataDir, name), join(ns.dir, name));
	mkdirSync(join(dataDir, "orgs"), { recursive: true });
	writeFileSync(marker, orgId);
	return { migrated: true, backup };
}

/** Restores the backup taken by the migration. Stop the new version first, then start the old one. */
export function rollbackOrgLayout(dataDir: string): void {
	const backup = join(dataDir, "backup-pre-orgs");
	const info = JSON.parse(readFileSync(join(backup, "moved.json"), "utf8")) as { orgId: string; moved: string[] };
	const ns = orgNamespace(dataDir, info.orgId);
	for (const name of info.moved) {
		rmSync(join(dataDir, name), { recursive: true, force: true });
		rmSync(join(ns.dir, name), { recursive: true, force: true });
		cpSync(join(backup, name), join(dataDir, name), { recursive: true });
	}
	rmSync(join(dataDir, "orgs", ".migrated"), { force: true });
	if (existsSync(ns.dir) && readdirSync(ns.dir).length === 0) rmSync(ns.dir, { recursive: true });
}
