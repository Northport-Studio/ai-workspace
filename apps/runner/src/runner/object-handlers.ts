import { OBJECTS_FEATURE } from "@yard/shared/protocol";
import { createBundle, writeBundleFile } from "../objects/write.ts";
import { bundleTree, listBundles, readBundleFile } from "../objects/read.ts";
import { renameBundle, restoreBundle, trashBundle } from "../objects/rename.ts";
import type { Runner } from "../runner.ts";

/** What `capabilities.features` says this runner has (the API checks before it calls). */
export const OBJECT_FEATURES = [OBJECTS_FEATURE] as const;

/** `objects.*` (plan A3, `objects@1`): a project home's bundles, read and written through the jail. */
export function registerObjectHandlers(this: Runner): void {
	const r = this.registry;
	const home = (workspaceId: string) => this.account(workspaceId).home;
	r.method("objects.list", (p) => listBundles(home(p.workspaceId), p.kind));
	r.method("objects.tree", (p) => bundleTree(home(p.workspaceId), p.bundle));
	r.method("objects.read", (p) => readBundleFile(home(p.workspaceId), p.bundle, p.path, p.maxBytes));
	r.method("objects.write", (p) => {
		const account = this.account(p.workspaceId);
		return writeBundleFile(account.home, this.owner(account), p);
	});
	r.method("objects.create", (p) => {
		const account = this.account(p.workspaceId);
		return createBundle(account.home, this.owner(account), p);
	});
	r.method("objects.rename", (p) => {
		const account = this.account(p.workspaceId);
		return renameBundle(account.home, this.owner(account), p.bundle, p.stem);
	});
	r.method("objects.trash", (p) => {
		const account = this.account(p.workspaceId);
		return trashBundle(account.home, this.owner(account), p.bundle);
	});
	r.method("objects.restore", (p) => {
		const account = this.account(p.workspaceId);
		return restoreBundle(account.home, this.owner(account), p.trashed);
	});
}
