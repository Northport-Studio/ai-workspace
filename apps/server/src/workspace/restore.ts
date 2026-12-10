import { mkdirSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import type { WorkspaceAccount } from "@yard/shared/protocol";
import type { BoxDriver, BoxSpec } from "../box/driver.ts";
import { assertChildOfRoot } from "../fs/jail.ts";
import type { Git } from "../git/run.ts";
import { log } from "../log.ts";
import { RpcError } from "../rpc.ts";
import type { Manifest } from "../sync/manifest.ts";

export interface RestoreDeps {
	sign(workspaceId: string, items: { op: "get"; path: string }[]): Promise<{ urls: { path: string; url: string }[]; configured: boolean }>;
	chown(path: string, account: WorkspaceAccount): void;
	git: Git;
	driver: BoxDriver;
}

const BATCH = 200;

async function download(url: string, target: string): Promise<boolean> {
	const res = await fetch(url);
	if (!res.ok || !res.body) return false;
	mkdirSync(dirname(target), { recursive: true });
	const writer = Bun.file(target).writer();
	for await (const chunk of res.body) writer.write(chunk);
	await writer.end();
	return true;
}

/**
 * Refills a freshly provisioned workspace home from the org bucket: every
 * file in the manifest, then the canvas history from its git bundle. Used
 * when a workspace moves to this runner.
 */
export async function restoreWorkspace(deps: RestoreDeps, account: WorkspaceAccount, spec: BoxSpec): Promise<{ files: number }> {
	const { workspaceId, home } = account;
	const signedManifest = await deps.sign(workspaceId, [{ op: "get", path: "manifest.json" }]);
	if (!signedManifest.configured) throw new RpcError("storage_required", "The organization has no storage bucket to restore from.");
	const manifestRes = await fetch(signedManifest.urls[0]!.url);
	if (!manifestRes.ok) throw new RpcError("nothing_to_restore", "No backup of this workspace was found in storage.");
	const manifest = (await manifestRes.json()) as Manifest;

	let files = 0;
	for (let i = 0; i < manifest.files.length; i += BATCH) {
		const batch = manifest.files.slice(i, i + BATCH);
		const signed = await deps.sign(workspaceId, batch.map((f) => ({ op: "get" as const, path: `files/${f.path}` })));
		const urls = new Map(signed.urls.map((u) => [u.path, u.url]));
		for (const file of batch) {
			const url = urls.get(`files/${file.path}`);
			// The manifest comes from the bucket, so its paths are checked like any other untrusted path.
			const target = assertChildOfRoot(home, file.path);
			if (url && (await download(url, target))) files++;
			else log.warn("restore_file_missing", { workspaceId, path: file.path });
		}
	}

	const bundle = await deps.sign(workspaceId, [{ op: "get", path: "git/workspace.bundle" }]);
	const hostBundle = join(spec.runDir, "restore.bundle");
	if (bundle.urls[0] && (await download(bundle.urls[0].url, hostBundle))) {
		deps.chown(hostBundle, account);
		const inBox = posix.join(deps.driver.runPath(spec), "restore.bundle");
		const fetched = await deps.git.run(spec, home, ["fetch", "-q", inBox, "+refs/heads/main:refs/remotes/backup/main"], { allowFail: true });
		// Keep the working files exactly as downloaded; only history moves.
		if (fetched.code === 0) await deps.git.run(spec, home, ["reset", "-q", "--soft", "refs/remotes/backup/main"], { allowFail: true });
	}

	for (const dir of ["canvas", "uploads", "contexts", ".yard"]) deps.chown(join(home, dir), account);
	return { files };
}
