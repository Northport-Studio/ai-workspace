import { randomBytes } from "node:crypto";
import { PEER_PAGE, type PeerEntry, SYNC_V2_PROTOCOL } from "@yard/shared/protocol";
import { and, eq, sql } from "drizzle-orm";
import { machine, machineOrg, machineProject, syncPeerState, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { canStreamFiles, readRunnerFile, streamToRunner } from "./file-stream.ts";

/**
 * Sync v2 rounds between a project's Primary machines (DM30/DM31). The API never reads a file: it asks the machine
 * whose files changed for its manifest v2 (`sync.manifest`), offers it to each peer (`sync.offer`), relays each file
 * a peer wants from one runner link to the other (`fs.readStream` → `sync.receive`) and has the peer apply it
 * (`sync.apply`), which decides by version vectors and keeps both sides of a conflict.
 *
 * Peers: the project's home runner and every machine that keeps the project (`machine_project.keep`) with the
 * Primary role in its org, linked here with protocol 4 and holding the project's account. The bucket sync stays as it
 * is (Yard Cloud backup, from the home runner). `YARD_SYNC_V2=false` turns the rounds off (Decision 6: on for every
 * org; the switch goes at cut-over).
 */
export class SyncPeers {
	private readonly running = new Map<string, Promise<void>>();
	private readonly again = new Set<string>();

	constructor(private readonly deps: AppDeps) {}

	install(): void {
		const { links } = this.deps;
		links.on("sync.changed", async (runnerId, p) => {
			if (!(await isSyncPeer(this.deps, runnerId, p.workspaceId))) return;
			this.kick(p.workspaceId, runnerId);
		});
		links.on("sync.conflict", async (runnerId, p) => {
			if (!(await isSyncPeer(this.deps, runnerId, p.workspaceId))) return;
			console.log(JSON.stringify({ tag: "sync_conflict", workspaceId: p.workspaceId, runnerId, path: p.path, conflictPath: p.conflictPath, from: p.from }));
		});
	}

	/** Runs a round from `source`; one at a time per project, a change heard meanwhile runs one more after it. */
	kick(workspaceId: string, source: string): void {
		if (!this.deps.env.YARD_SYNC_V2) return;
		const key = `${workspaceId}:${source}`;
		if (this.running.has(key)) {
			this.again.add(key);
			return;
		}
		const run = this.round(workspaceId, source)
			.catch((err) => console.warn(JSON.stringify({ tag: "sync_round_failed", workspaceId, source, error: String(err) })))
			.finally(() => {
				this.running.delete(key);
				if (this.again.delete(key)) this.kick(workspaceId, source);
			});
		this.running.set(key, run);
	}

	/** The machines a project is kept on, with what people call them. */
	async peers(workspaceId: string): Promise<{ id: string; name: string }[]> {
		const { db } = this.deps;
		const [ws] = await db.select({ orgId: workspace.orgId, runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, workspaceId));
		if (!ws) return [];
		const kept = await db
			.select({ id: machine.id, name: sql<string>`coalesce(${machine.displayName}, ${machine.name})` })
			.from(machineProject)
			.innerJoin(machine, eq(machine.id, machineProject.machineId))
			.innerJoin(machineOrg, and(eq(machineOrg.machineId, machine.id), eq(machineOrg.orgId, ws.orgId)))
			.where(and(eq(machineProject.projectId, workspaceId), eq(machineProject.keep, true), eq(machineOrg.role, "primary")));
		const out = new Map(kept.map((m) => [m.id, m]));
		if (ws.runnerId && !out.has(ws.runnerId)) {
			const [home] = await db.select({ id: machine.id, name: sql<string>`coalesce(${machine.displayName}, ${machine.name})` }).from(machine).where(eq(machine.id, ws.runnerId));
			if (home) out.set(home.id, home);
		}
		return [...out.values()];
	}

	private ready(runnerId: string): boolean {
		const { links } = this.deps;
		return links.isOnline(runnerId) && (links.protocol(runnerId) ?? 0) >= SYNC_V2_PROTOCOL && canStreamFiles(links, runnerId);
	}

	async round(workspaceId: string, sourceId: string): Promise<void> {
		const { links } = this.deps;
		const peers = await this.peers(workspaceId);
		const source = peers.find((p) => p.id === sourceId);
		if (!source || peers.length < 2 || !this.ready(sourceId)) return;
		const entries: PeerEntry[] = [];
		let cursor: string | undefined;
		do {
			const page = await links.call(sourceId, "sync.manifest", { workspaceId, self: sourceId, cursor, limit: PEER_PAGE });
			entries.push(...page.entries);
			cursor = page.next ?? undefined;
		} while (cursor);
		await this.touch(sourceId, workspaceId, "synced");
		for (const target of peers) {
			if (target.id === sourceId || !this.ready(target.id)) continue;
			const status = await links.call(target.id, "workspace.status", { workspaceId }).catch(() => null);
			if (!status?.provisioned) continue;
			await this.touch(target.id, workspaceId, "catching_up");
			const from = { machineId: sourceId, name: source.name };
			let applied = 0;
			for (let i = 0; i < entries.length; i += PEER_PAGE) {
				const page = entries.slice(i, i + PEER_PAGE);
				const offer = await links.call(target.id, "sync.offer", { workspaceId, self: target.id, from, entries: page });
				for (const path of offer.want) {
					const entry = page.find((e) => e.path === path);
					if (!entry) continue;
					const receipt = randomBytes(16).toString("hex");
					try {
						const file = await readRunnerFile(links, sourceId, { workspaceId, scope: "workspace" }, path);
						await streamToRunner(links, target.id, { method: "sync.receive", params: { workspaceId, receipt, size: file.size } }, file.size, file.body);
						// The file read may be newer than the manifest said: the peer checks the hash and drops it if so.
						await links.call(target.id, "sync.apply", { workspaceId, self: target.id, from, entry, receipt });
						applied++;
					} catch (err) {
						console.warn(JSON.stringify({ tag: "sync_file_failed", workspaceId, source: sourceId, target: target.id, path, error: String(err) }));
					}
				}
			}
			await this.touch(target.id, workspaceId, "synced");
			if (applied) console.log(JSON.stringify({ tag: "sync_round", workspaceId, source: sourceId, target: target.id, applied }));
		}
	}

	/** `sync_peer_state` of one machine for a project: when it was last seen, its bytes, how far it is. */
	private async touch(machineId: string, workspaceId: string, state: "synced" | "catching_up"): Promise<void> {
		const status = await this.deps.links.call(machineId, "sync.status", { workspaceId }).catch(() => null);
		const values = { machineId, projectId: workspaceId, vector: { v: 1 as const, clocks: {} }, lastSeenAt: new Date(), state, ...(status ? { bytesUsed: status.bytes } : {}) };
		await this.deps.db
			.insert(syncPeerState)
			.values(values)
			.onConflictDoUpdate({ target: [syncPeerState.machineId, syncPeerState.projectId], set: { lastSeenAt: values.lastSeenAt, state, ...(status ? { bytesUsed: status.bytes } : {}) } });
	}
}

/** True when `runnerId` is the project's home runner or keeps it as a Primary machine of its org: a sync peer. */
export async function isSyncPeer(deps: Pick<AppDeps, "db">, runnerId: string, workspaceId: string): Promise<boolean> {
	const [row] = await deps.db
		.select({ home: workspace.runnerId, keep: machineProject.keep, role: machineOrg.role })
		.from(workspace)
		.leftJoin(machineProject, and(eq(machineProject.projectId, workspace.id), eq(machineProject.machineId, runnerId)))
		.leftJoin(machineOrg, and(eq(machineOrg.machineId, runnerId), eq(machineOrg.orgId, workspace.orgId)))
		.where(eq(workspace.id, workspaceId));
	if (!row) return false;
	return row.home === runnerId || (row.keep === true && row.role === "primary");
}
