import type { Runner } from "../runner.ts";

/** `sync.*`: this machine's side of sync v2 (`sync/peer`). The API runs the rounds and relays the files. */
export function registerSyncHandlers(this: Runner): void {
	const r = this.registry;
	r.method("sync.manifest", (p) => this.peer.manifest(this.account(p.workspaceId), p.self, p.cursor, p.limit));
	r.method("sync.offer", (p) => this.peer.offer(this.account(p.workspaceId), p.self, p.from, p.entries));
	r.stream("sync.receive", (p, stream) => this.peer.receive(this.account(p.workspaceId), p.receipt, p.size, stream));
	r.method("sync.apply", (p) => this.peer.apply(this.account(p.workspaceId), p.self, p.from, p.entry, p.receipt));
	r.method("sync.status", (p) => this.peer.status(this.account(p.workspaceId)));
}
