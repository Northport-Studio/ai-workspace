import { MetaWriter } from "../meta/writer.ts";
import type { Runner } from "../runner.ts";

/**
 * `meta.write`: the API's mirrors of the database (item, chat, comments, runs) into bundles' `.meta/` (DM23). Queued
 * and written within 5 s; a call with `now` or `replace` (the per-project move, DM24) returns once they are on disk.
 */
export function registerMetaHandlers(this: Runner): void {
	this.meta = new MetaWriter({
		account: (workspaceId) => this.accounts.lookup(workspaceId) ?? null,
		chown: (abs, account) => this.accounts.chownTree(abs, account),
	});
	this.registry.method("meta.write", (p) => {
		this.account(p.workspaceId);
		if (p.now || p.replace) return this.meta.writeNow(p.workspaceId, p.files, { replace: p.replace, createItems: p.createItems });
		this.meta.enqueue(p.workspaceId, p.files);
		return { written: 0, skipped: 0 };
	});
}
