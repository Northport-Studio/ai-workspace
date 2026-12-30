/**
 * A76: prototypes become `.yproto` bundles. Per project on layout v2, each v1 prototype folder
 * (`prototypes/<slug>/prototype.json`, paths relative to that folder) is copied to `.yard/prototypes/<slug>.yproto/`:
 * its files (rounds, pages, shots) keep their paths inside the bundle, and `prototype.json` is written last as
 * `yard/proto@2` (`protoFromV1`: screen ids kept, so comments still find their screen). The v1 folder is left as it
 * is, so a rollback is removing the bundle. The bundle's `object` row (kind `prototype`) is made as the objects list
 * makes it (ref = bundle path).
 *
 * The runner owns the files: everything goes through link methods (`fs.*`, `objects.write`). A project whose runner is
 * offline is not offered (`scopes`), so its run stays pending; a call that fails part-way fails the run, which the pass
 * retries. Idempotent: a bundle that has its `prototype.json` is never written again (someone may have edited it); a
 * bundle left half-copied (no `prototype.json` yet) has the parts it copied replaced and is finished.
 */
import { bundlePathOf, readProtoManifest } from "@yard/shared/objects";
import type { RootRef } from "@yard/shared/protocol";
import { and, eq, ne } from "drizzle-orm";
import { object, project, workspace } from "../../../db/schema/index.ts";
import type { AppDeps } from "../../../deps.ts";
import { ensureObject } from "../../objects.ts";
import type { MigrationDeps, MigrationJob } from "../registry.ts";

type FileDeps = Pick<AppDeps, "db" | "links">;

/** The pass hands every job the whole of `AppDeps`; a job that writes files needs its `links`. */
export function fileDeps(deps: MigrationDeps): FileDeps | null {
	const links = (deps as Partial<FileDeps>).links;
	return links ? { db: deps.db, links } : null;
}

/** Layout v2 projects whose runner is online now, and where it is. */
export async function onlineV2Projects(deps: MigrationDeps): Promise<{ id: string; orgId: string; runnerId: string }[]> {
	const files = fileDeps(deps);
	if (!files) return [];
	const rows = await deps.db.select({ id: workspace.id, orgId: workspace.orgId, runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.layoutVersion, 2));
	return rows.filter((r): r is { id: string; orgId: string; runnerId: string } => !!r.runnerId && files.links.isOnline(r.runnerId));
}

/**
 * The object row of a bundle, ref'd by its path as `v1/objects.ts` lists it. The ref is unique per org, not per project:
 * when another project of the org holds that path's row already, this one is ref'd `<project>:<path>` instead.
 */
export async function ensureBundleObject(deps: MigrationDeps, at: { orgId: string; projectId: string; kind: string; path: string; title: string }): Promise<string> {
	const [other] = await deps.db
		.select({ id: object.id })
		.from(object)
		.where(and(eq(object.orgId, at.orgId), eq(object.kind, at.kind), eq(object.refId, at.path), ne(object.projectId, at.projectId)));
	const refId = other ? `${at.projectId}:${at.path}` : at.path;
	return ensureObject(deps.db, { kind: at.kind, refId, orgId: at.orgId, projectId: at.projectId, title: at.title, path: at.path });
}

const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;
const MANIFEST_MAX = 4 * 1024 * 1024;

export type ProtoMigrateOutcome = { slug: string; state: "written" | "exists" | "invalid"; path: string | null; error?: string };

/** Migrates one project's v1 prototypes; what happened to each. */
export async function migrateProjectPrototypes(deps: FileDeps, at: { id: string; orgId: string; runnerId: string }, onEach?: (done: number, total: number) => Promise<void>): Promise<ProtoMigrateOutcome[]> {
	const root: RootRef = { workspaceId: at.id, scope: "workspace" };
	const call = deps.links.call.bind(deps.links);
	const dir = await call(at.runnerId, "fs.stat", { root, path: "prototypes" });
	if (!dir.exists || !dir.entry?.dir) return [];
	const { entries } = await call(at.runnerId, "fs.list", { root, path: "prototypes", recursive: false, includeHidden: false });
	const slugs = entries.filter((e) => e.dir && SLUG.test(e.name)).map((e) => e.name).sort();
	const out: ProtoMigrateOutcome[] = [];
	for (const [i, slug] of slugs.entries()) {
		out.push(await migrateOne(deps, at, root, slug));
		await onEach?.(i + 1, slugs.length);
	}
	return out;
}

async function migrateOne(deps: FileDeps, at: { id: string; orgId: string; runnerId: string }, root: RootRef, slug: string): Promise<ProtoMigrateOutcome> {
	const call = deps.links.call.bind(deps.links);
	const from = `prototypes/${slug}`;
	const manifestAt = await call(at.runnerId, "fs.stat", { root, path: `${from}/prototype.json` });
	// A folder without a manifest is not a prototype (an agent's half-made one): left alone.
	if (!manifestAt.exists || manifestAt.entry?.dir) return { slug, state: "invalid", path: null, error: "no prototype.json" };
	const raw = await call(at.runnerId, "fs.read", { root, path: `${from}/prototype.json`, maxBytes: MANIFEST_MAX, encoding: "auto" });
	let parsed: unknown;
	try {
		parsed = raw.encoding === "utf8" && !raw.truncated ? JSON.parse(raw.content) : null;
	} catch {
		parsed = null;
	}
	const read = readProtoManifest(parsed);
	if (!read.ok) return { slug, state: "invalid", path: null, error: read.error };
	const bundle = bundlePathOf("proto", slug);
	const title = read.manifest.title;
	const done = await call(at.runnerId, "fs.stat", { root, path: `${bundle}/prototype.json` });
	if (!done.exists) {
		await call(at.runnerId, "fs.mkdir", { root, path: bundle });
		const { entries } = await call(at.runnerId, "fs.list", { root, path: from, recursive: false, includeHidden: true });
		for (const e of entries) {
			if (e.name === "prototype.json") continue;
			const there = `${bundle}/${e.name}`;
			// Copied by a run that was cut off: copied again, whole (a transfer onto a taken name would add a suffix).
			if ((await call(at.runnerId, "fs.stat", { root, path: there })).exists) await call(at.runnerId, "fs.remove", { root, path: there });
			await call(at.runnerId, "fs.transfer", { from: root, fromPath: `${from}/${e.name}`, to: root, toDir: bundle, move: false }, { timeoutMs: 300_000 });
		}
		const wrote = await call(at.runnerId, "objects.write", { workspaceId: at.id, bundle, path: "prototype.json", content: `${JSON.stringify(read.manifest, null, 2)}\n`, encoding: "utf8" });
		if (!wrote.ok) throw new Error(`${bundle}: prototype.json was refused (${wrote.reason})`);
	}
	await ensureBundleObject(deps, { orgId: at.orgId, projectId: at.id, kind: "prototype", path: bundle, title });
	return { slug, state: done.exists ? "exists" : "written", path: bundle };
}

export const prototypesToYprotoJob: MigrationJob = {
	name: "prototypes-to-yproto",
	scope: "project",
	async scopes(deps) {
		return (await onlineV2Projects(deps)).map((p) => p.id);
	},
	async run({ deps, scopeId, progress }) {
		const files = fileDeps(deps);
		if (!files) throw new Error("no runner link in this process");
		const [p] = await deps.db.select({ id: project.id, orgId: project.orgId, runnerId: project.runnerId, layoutVersion: project.layoutVersion }).from(project).where(eq(project.id, scopeId!));
		if (!p) return;
		if (!p.runnerId || p.layoutVersion !== 2) throw new Error("the project is not on layout v2 with a runner yet");
		await migrateProjectPrototypes(files, { id: p.id, orgId: p.orgId, runnerId: p.runnerId }, progress);
		await progress(1, 1);
	},
};
