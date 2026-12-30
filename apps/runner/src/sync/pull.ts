/**
 * Filling a machine from the bucket (plan O, O22): a primary takes what its storage mode wants of a project, and an
 * on-demand machine takes the whole project when someone opens it there. Files already here with the manifest's size
 * and mtime are left alone; the rest are downloaded through `safeWriteStream`, so a bucket path can never land
 * outside the home (the manifest is untrusted, `readManifest` drops bad paths first).
 */
import { lstatSync } from "node:fs";
import { assertEntryUnderRoot } from "../fs/jail.ts";
import { safeWriteStream } from "../fs/safe.ts";
import { log } from "../log.ts";
import { RpcError } from "../rpc.ts";
import { type Manifest, readManifest, walkFiles } from "./manifest.ts";
import { applyEviction, planEviction, type PolicyFile, type StoragePolicy, wantedFiles } from "./policy.ts";

export interface PullDeps {
	sign(workspaceId: string, items: { op: "get"; path: string }[]): Promise<{ urls: { path: string; url: string }[]; configured: boolean }>;
	fetch?: typeof fetch;
}

export interface PullResult {
	pulled: number;
	bytes: number;
	/** Already here, unchanged. */
	present: number;
	missing: number;
	/** The manifest's files, for the caller's eviction pass. */
	files: PolicyFile[];
}

const BATCH = 200;

/** The file is here as the manifest has it (same size, mtime within a second): nothing to fetch. */
function upToDate(home: string, f: PolicyFile): boolean {
	try {
		const st = lstatSync(assertEntryUnderRoot(home, f.path));
		return st.isFile() && st.size === f.size && Math.abs(st.mtimeMs - f.mtimeMs) < 1000;
	} catch {
		return false;
	}
}

async function bucketManifest(deps: PullDeps, workspaceId: string): Promise<Manifest & { keep: string[] }> {
	const get = deps.fetch ?? fetch;
	const signed = await deps.sign(workspaceId, [{ op: "get", path: "manifest.json" }]);
	if (!signed.configured) throw new RpcError("storage_required", "The organization has no storage bucket to fill this machine from.");
	const res = await get(signed.urls[0]!.url);
	if (!res.ok) throw new RpcError("nothing_to_pull", "No copy of this project was found in storage.");
	const manifest = readManifest(await res.json());
	if (!manifest || manifest.workspaceId !== workspaceId) throw new RpcError("bad_manifest", "The project's manifest in storage could not be read.");
	return manifest;
}

export async function pullProject(deps: PullDeps, home: string, workspaceId: string, policy: StoragePolicy, opts: { opened?: boolean; paths?: string[] } = {}): Promise<PullResult> {
	const get = deps.fetch ?? fetch;
	const manifest = await bucketManifest(deps, workspaceId);

	const keep = [...policy.keep, ...manifest.keep];
	let want = wantedFiles(manifest.files, { ...policy, keep }, opts.opened ?? false);
	if (opts.paths?.length) {
		const only = opts.paths;
		want = manifest.files.filter((f) => only.some((p) => f.path === p || f.path.startsWith(`${p}/`)));
	}
	const todo = want.filter((f) => !upToDate(home, f));
	const result: PullResult = { pulled: 0, bytes: 0, present: want.length - todo.length, missing: 0, files: manifest.files };

	for (let i = 0; i < todo.length; i += BATCH) {
		const batch = todo.slice(i, i + BATCH);
		const urls = new Map((await deps.sign(workspaceId, batch.map((f) => ({ op: "get" as const, path: `files/${f.path}` })))).urls.map((u) => [u.path, u.url]));
		for (const f of batch) {
			const url = urls.get(`files/${f.path}`);
			const body = url ? await get(url).catch(() => null) : null;
			if (!body?.ok || !body.body) {
				result.missing++;
				log.warn("pull_file_missing", { workspaceId, path: f.path });
				continue;
			}
			try {
				result.bytes += await safeWriteStream(home, f.path, body.body as AsyncIterable<Uint8Array>);
				result.pulled++;
			} catch (err) {
				result.missing++;
				log.warn("pull_file_refused", { workspaceId, path: f.path, error: (err as Error).message });
			}
		}
	}
	return result;
}

/**
 * Lets go of the files `policy` no longer wants. Only a file the bucket holds as it is here (same size and mtime in
 * the bucket's manifest) may go: one changed or made since the last sync is kept until it is backed up.
 */
export async function evictProject(deps: PullDeps, home: string, workspaceId: string, policy: StoragePolicy): Promise<{ evicted: number; freedBytes: number }> {
	const manifest = await bucketManifest(deps, workspaceId);
	const backedUp = new Map(manifest.files.map((f) => [f.path, f]));
	const keep = [...policy.keep, ...manifest.keep];
	const present = walkFiles(home, ["."]).map((f) => ({ ...f, path: f.path.replace(/^\.\//, "") }));
	const safe = present.filter((f) => {
		const b = backedUp.get(f.path);
		return !!b && b.size === f.size && Math.abs(b.mtimeMs - f.mtimeMs) < 1000;
	});
	return applyEviction(home, planEviction(safe, { ...policy, keep }), keep);
}
