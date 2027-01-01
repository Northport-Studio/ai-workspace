import { readOwner, releaseOwner } from "./data-dir-owner.ts";
import type { RunnerConfig } from "./config.ts";
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { HostExec } from "./exec.ts";
import { layoutMarker, PRIMARY_ORG } from "./layout.ts";
import { log } from "./log.ts";
import { JOURNAL, readJournal, rollbackMigration, runMigration } from "./migrate/index.ts";
import { fileMarker } from "./migrate/marker.ts";
import { loadPersistedConfig, type PersistedConfig, tokenHash, updatePersistedConfig } from "./persist.ts";

export { PRIMARY_ORG };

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

/** What the API said about a token: the runner it belongs to, a refusal, or no answer (`refused: false`). */
export type OrgTokenCheck = { ok: true; runnerId: string } | { ok: false; refused: boolean; reason: string };

/**
 * What `add-org` does with a token. `release`: the org's directory was claimed by another runner, which is gone (its
 * token refused) or is being replaced on purpose, so the new runner may claim it. `confirm`: a live runner would be
 * replaced, which needs `--replace` (or a yes on a terminal).
 */
export type AddOrgPlan =
	| { action: "add"; release: string | null }
	| { action: "unchanged" }
	| { action: "update"; replaces: string | null; release: string | null }
	| { action: "confirm"; runnerId: string; question: string }
	| { action: "refuse"; reason: string };

export interface AddOrgChecks {
	/** The new token. Left out: nothing is asked of the API, and an org already listed is refused as before. */
	next?: OrgTokenCheck;
	/** The token saved for this org, when it is already listed. */
	previous?: OrgTokenCheck;
	/** The runner id `orgs/<id>/state/owner.json` names, if it was claimed. */
	owner?: string | null;
	/** `--replace`, or a yes on the terminal. */
	replace?: boolean;
}

/**
 * Decides what `yard runner add-org <id> <token>` does, from the saved config and what the API said about the new and
 * the saved token. Nothing is written here; `applyAddOrg` does that. An org already listed is updated when its token
 * is a newer one of the same runner, or when its runner is gone; a runner that still works is only replaced on purpose.
 */
export function planAddOrg(saved: PersistedConfig | null, id: string, token: string, checks: AddOrgChecks = {}): AddOrgPlan {
	if (!validOrgId(id)) return { action: "refuse", reason: `invalid org id: ${id}` };
	if (id === PRIMARY_ORG) return { action: "refuse", reason: `${PRIMARY_ORG} is the first org's own namespace: pick another id` };
	if (token.trim().length < 3 || /\s/.test(token)) return { action: "refuse", reason: "that does not look like a computer token" };
	const orgs = saved?.orgs ?? [];
	const existing = orgs.find((o) => o.id === id);
	if (existing && (existing.token === token || existing.replacedTokens?.includes(tokenHash(token)))) return { action: "unchanged" };
	if (token === saved?.token || orgs.some((o) => o.id !== id && tokenHash(o.token) === tokenHash(token))) return { action: "refuse", reason: "this token is already used by another org" };
	const { next, previous, owner = null, replace = false } = checks;
	if (next && !next.ok) return { action: "refuse", reason: next.refused ? `the API refused this token: ${next.reason}` : `could not check the token (${next.reason}); nothing was changed` };
	if (!existing) {
		// A directory left by an earlier runner of this org (removed with `remove-org`, or a copy): whose it is now is not known.
		if (!next?.ok || !owner || owner === next.runnerId) return { action: "add", release: null };
		if (replace) return { action: "add", release: owner };
		return { action: "confirm", runnerId: owner, question: `orgs/${id} belongs to computer ${owner}. Let this token's computer (${next.runnerId}) take it over?` };
	}
	if (!next) return { action: "refuse", reason: `org ${id} is already added` };
	const release = owner && owner !== next.runnerId ? owner : null;
	if (!previous) return { action: "refuse", reason: "could not check the saved token; nothing was changed" };
	if (!previous.ok && !previous.refused) return { action: "refuse", reason: `could not check the saved token (${previous.reason}); nothing was changed` };
	// A rotated token, or the setup token, of the runner that is there.
	if (previous.ok && previous.runnerId === next.runnerId) return { action: "update", replaces: null, release };
	// The saved token's runner was deleted in Yard, or its token rotated away: nothing to lose.
	if (!previous.ok) return { action: "update", replaces: owner, release };
	if (replace) return { action: "update", replaces: previous.runnerId, release };
	return { action: "confirm", runnerId: previous.runnerId, question: `org ${id} is served here by computer ${previous.runnerId}, which still works. Replace it with this token's computer (${next.runnerId})?` };
}

/** Writes what `planAddOrg` decided: the org's token, its directory, and the directory's owner released when asked. */
export function applyAddOrg(dataDir: string, id: string, token: string, plan: AddOrgPlan): OrgEntry | null {
	if (plan.action === "refuse") throw new Error(plan.reason);
	if (plan.action === "confirm") throw new Error(plan.question);
	const orgs = listOrgs(dataDir);
	if (plan.action === "unchanged") return orgs.find((o) => o.id === id) ?? null;
	const prior = orgs.find((o) => o.id === id);
	const entry: OrgEntry = prior
		? { ...prior, token, failed: undefined, replacedTokens: [...new Set([...(prior.replacedTokens ?? []), tokenHash(prior.token)])].slice(-20) }
		: { id, token };
	updatePersistedConfig(dataDir, { orgs: prior ? orgs.map((o) => (o.id === id ? entry : o)) : [...orgs, entry] });
	const dir = orgNamespace(dataDir, id).dir;
	mkdirSync(dir, { recursive: true });
	if (plan.release) releaseOwner(dir);
	return entry;
}

/** Stores another org's token without asking the API. The same token twice, or the same id twice, is refused. */
export function addOrg(dataDir: string, id: string, token: string): OrgEntry {
	return applyAddOrg(dataDir, id, token, planAddOrg(loadPersistedConfig(dataDir), id, token)) as OrgEntry;
}

/** Stops serving the org; its data directory stays. */
export function removeOrg(dataDir: string, id: string): void {
	const orgs = listOrgs(dataDir);
	if (!orgs.some((o) => o.id === id)) throw new Error(`org ${id} is not added`);
	updatePersistedConfig(dataDir, { orgs: orgs.filter((o) => o.id !== id) });
}

/** What the single-org layout keeps at the top of the data directory and the per-org layout keeps under `orgs/<id>/`. */
const MOVED = ["state", "home", "archive", "trash", "vault.key"];

const ORG_BACKUP = "backup-pre-orgs";
const orgMarker = (dataDir: string, orgId = "") => fileMarker(dataDir, layoutMarker(dataDir).slice(dataDir.length + 1), () => orgId);

/**
 * Moves the single-org layout under `orgs/<id>/` in place, with the migration framework (`migrate/`): state is copied
 * to `backup-pre-orgs/` first, the moves are journaled, and the marker `orgs/.migrated` is written last, so a crash is
 * finished by the next start. `rollbackOrgLayout` restores it. Idempotent.
 */
export function migrateToOrgLayout(dataDir: string, orgId: string, opts: { skip?: string[] } = {}): { migrated: boolean; backup?: string } {
	const ns = orgNamespace(dataDir, orgId);
	const backup = join(dataDir, ORG_BACKUP);
	const result = runMigration({
		name: "org-layout",
		root: dataDir,
		backupDir: backup,
		marker: orgMarker(dataDir, orgId),
		plan: () => {
			const moved = MOVED.filter((name) => !opts.skip?.includes(name) && existsSync(join(dataDir, name)));
			const prefix = ns.dir.slice(dataDir.length + 1);
			return { backup: moved, ops: moved.map((name) => ({ op: "move" as const, from: name, to: `${prefix}/${name}` })), meta: { orgId, moved } };
		},
	});
	mkdirSync(ns.dir, { recursive: true });
	return result.migrated ? { migrated: true, backup } : { migrated: false };
}

/** Restores the backup taken by the migration. Stop the new version first, then start the old one. */
export function rollbackOrgLayout(dataDir: string): void {
	const backup = join(dataDir, ORG_BACKUP);
	if (existsSync(join(backup, JOURNAL)) && readJournal(backup)) {
		rollbackMigration({ backupDir: backup, marker: orgMarker(dataDir), root: dataDir });
		return;
	}
	// A backup made before the framework (runners before layout v2): `moved.json` and a copy of each moved name.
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

/**
 * First start under the per-org layout: the single-org state moves to `orgs/default/` (after a backup, see
 * `migrateToOrgLayout`) and the config follows. Boxes made by the old layout have their homes mounted from the old
 * paths, so this runner's own boxes are removed once; they are made again when a workspace is next used (their
 * files are in the homes, which moved). Nothing else changes: hosting and the proxy stay where they were.
 */
export async function adoptOrgLayout(config: RunnerConfig, exec: HostExec): Promise<{ migrated: boolean; backup?: string }> {
	const skip = config.homeRoot === join(config.dataDir, "home") ? [] : ["home"];
	const result = migrateToOrgLayout(config.dataDir, PRIMARY_ORG, { skip });
	const ns = orgNamespace(config.dataDir, PRIMARY_ORG);
	config.orgId = PRIMARY_ORG;
	config.orgDir = ns.dir;
	if (!skip.includes("home")) config.homeRoot = join(ns.dir, "home");
	if (result.migrated && config.driver === "docker") {
		try {
			const owner = readOwner(ns.dir);
			if (owner) {
				const ps = await exec(["docker", "ps", "-aq", "--filter", `label=yard.runner=${owner.instanceId}`]);
				const ids = ps.stdout.split(/\s+/).filter(Boolean);
				if (ids.length) await exec(["docker", "rm", "-f", ...ids]);
				log.info("org_layout_boxes_removed", { count: ids.length });
			}
		} catch (err) {
			log.warn("org_layout_boxes_not_removed", { error: String(err) });
		}
	}
	if (result.migrated) log.info("org_layout_migrated", { org: PRIMARY_ORG, backup: result.backup, rollback: "stop Yard, run `yard runner org-layout rollback`, start the previous version" });
	return result;
}
