import type { Runner } from "../runner.ts";
import { evictProject, pullProject } from "../sync/pull.ts";

/** `sync.*`: this machine's side of sync v2 (`sync/peer`). The API runs the rounds and relays the files. */
export function registerSyncHandlers(this: Runner): void {
	const r = this.registry;
	r.method("sync.manifest", (p) => this.peer.manifest(this.account(p.workspaceId), p.self, p.cursor, p.limit));
	r.method("sync.offer", (p) => this.peer.offer(this.account(p.workspaceId), p.self, p.from, p.entries));
	r.stream("sync.receive", (p, stream) => this.peer.receive(this.account(p.workspaceId), p.receipt, p.size, stream));
	r.method("sync.apply", (p) => this.peer.apply(this.account(p.workspaceId), p.self, p.from, p.entry, p.receipt));
	r.method("sync.status", (p) => this.peer.status(this.account(p.workspaceId)));
	// Storage modes (plan O, O22): fill from the bucket, or let go of what the mode no longer wants.
	const sign = (workspaceId: string, items: { op: "get"; path: string }[]) => this.api.call("storage.sign", { workspaceId, items });
	r.method("sync.pull", async (p) => {
		const { files: _files, ...result } = await pullProject({ sign }, this.account(p.workspaceId).home, p.workspaceId, p.policy, { opened: p.opened, paths: p.paths });
		return result;
	});
	r.method("sync.evict", (p) => evictProject({ sign }, this.account(p.workspaceId).home, p.workspaceId, p.policy));
}
