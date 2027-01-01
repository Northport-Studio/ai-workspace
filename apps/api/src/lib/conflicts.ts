import { conflictHref, notFound } from "@yard/shared";
import type { FileConflict, ResolveConflictBody } from "@yard/shared/contract";
import type { ConflictRecord, GitAuthor } from "@yard/shared/protocol";
import { and, desc, eq, inArray } from "drizzle-orm";
import { fileConflict, org, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { notify, settle, subjects } from "./notify.ts";
import { isSyncPeer } from "./sync-peers.ts";
import { workspaceAccess } from "./workspace-scope.ts";

export type ConflictRow = typeof fileConflict.$inferSelect;

export const toFileConflict = (row: ConflictRow): FileConflict => ({
	id: row.id,
	workspaceId: row.workspaceId,
	container: row.container,
	path: row.path,
	title: row.title,
	kind: row.kind,
	source: row.source,
	blockId: row.blockId,
	ours: row.ours,
	theirs: row.theirs,
	hasBase: row.hasBase,
	status: row.status,
	resolution: row.resolution,
	resolvedBy: row.resolvedBy,
	resolvedAt: row.resolvedAt?.toISOString() ?? null,
	createdAt: row.createdAt.toISOString(),
});

const fileName = (path: string) => path.split("/").pop() || path;

/**
 * Conflicts between two writers of one file, as the API knows them. The
 * runner finds them (when a project's note comes back, a file is saved, an
 * agent writes a note someone is typing in) and keeps the versions; it
 * announces each one, and the answer of a call that made one carries it
 * too. Either way it lands here once: a row, a `conflict.opened` event for
 * everyone in the workspace, and a notification for the people involved.
 */
export class Conflicts {
	constructor(private readonly deps: AppDeps) {}

	/** Takes in a conflict the runner reported. Idempotent: the event and the RPC answer may both bring it. */
	async record(conflict: ConflictRecord, opts: { notifyUserId?: string } = {}): Promise<FileConflict> {
		const { db, broker } = this.deps;
		const [inserted] = await db
			.insert(fileConflict)
			.values({
				id: conflict.id,
				workspaceId: conflict.workspaceId,
				container: conflict.container,
				path: conflict.path,
				title: conflict.title ?? null,
				kind: conflict.kind,
				source: conflict.source,
				blockId: conflict.blockId,
				ours: conflict.ours,
				theirs: conflict.theirs,
				hasBase: conflict.hasBase,
				createdAt: new Date(conflict.createdAt),
			})
			.onConflictDoNothing()
			.returning();
		if (!inserted) {
			const [row] = await db.select().from(fileConflict).where(eq(fileConflict.id, conflict.id));
			return toFileConflict(row!);
		}
		const dto = toFileConflict(inserted);
		broker.publish(`ws:${conflict.workspaceId}`, "conflict.opened", dto);
		await this.tell(dto, opts.notifyUserId).catch((err) => console.error(JSON.stringify({ tag: "conflict_notify_failed", id: dto.id, error: String(err) })));
		return dto;
	}

	/** Who hears about it: the people named on either side, or whoever caused it; else the workspace's creator. */
	private async tell(conflict: FileConflict, caller?: string): Promise<void> {
		const { db } = this.deps;
		const [place] = await db.select({ ws: workspace.slug, org: org.slug, createdBy: workspace.createdBy }).from(workspace).innerJoin(org, eq(org.id, workspace.orgId)).where(eq(workspace.id, conflict.workspaceId));
		if (!place) return;
		const named = [conflict.ours.userId, conflict.theirs.userId, caller].filter((id): id is string => !!id);
		const people = [...new Set(named.length ? named : place.createdBy ? [place.createdBy] : [])];
		const href = conflictHref(place.org, place.ws, conflict.id);
		const where = conflict.container ? ` in ${conflict.container}` : "";
		for (const userId of people) {
			if (!(await workspaceAccess(db, userId, conflict.workspaceId))) continue;
			await notify(this.deps, {
				userId,
				workspaceId: conflict.workspaceId,
				kind: "needs_input",
				title: `Conflict in ${conflict.title ?? fileName(conflict.path)}`,
				body: `${conflict.theirs.name} and ${conflict.ours.name} both changed ${conflict.title ? `the note "${conflict.title}"` : conflict.path}${where}. Both versions are kept until you pick what stays.`,
				href,
				email: "conflicts",
				subject: subjects.conflict(conflict.id),
			});
		}
	}

	/** The runner settled (or replaced) one. */
	async resolved(workspaceId: string, id: string, resolution: NonNullable<FileConflict["resolution"]>, by: string | null): Promise<FileConflict | null> {
		const { db, broker } = this.deps;
		const [row] = await db
			.update(fileConflict)
			.set({ status: "resolved", resolution, resolvedBy: by, resolvedAt: new Date() })
			.where(and(eq(fileConflict.id, id), eq(fileConflict.workspaceId, workspaceId), eq(fileConflict.status, "open")))
			.returning();
		if (!row) return null;
		const dto = toFileConflict(row);
		broker.publish(`ws:${workspaceId}`, "conflict.resolved", dto);
		await settle(this.deps, subjects.conflict(id));
		return dto;
	}

	async list(workspaceId: string, status: "open" | "resolved" | "all" = "open"): Promise<FileConflict[]> {
		const where = status === "all" ? eq(fileConflict.workspaceId, workspaceId) : and(eq(fileConflict.workspaceId, workspaceId), eq(fileConflict.status, status));
		const rows = await this.deps.db.select().from(fileConflict).where(where).orderBy(desc(fileConflict.createdAt)).limit(200);
		return rows.map(toFileConflict);
	}

	/** One conflict of this workspace. Another workspace's id is not found, like one that does not exist. */
	async get(workspaceId: string, id: string): Promise<ConflictRow> {
		const [row] = await this.deps.db.select().from(fileConflict).where(and(eq(fileConflict.id, id), eq(fileConflict.workspaceId, workspaceId)));
		if (!row) throw notFound("not_found");
		return row;
	}

	/** Settles it on the runner, which writes the result and commits it; the row follows. */
	async resolve(runnerId: string, row: ConflictRow, body: ResolveConflictBody, author: GitAuthor): Promise<{ conflict: FileConflict; keptAs: string | null; sha: string | null }> {
		const result = await this.deps.links.call(runnerId, "conflict.resolve", { workspaceId: row.workspaceId, id: row.id, resolution: body, author }, { timeoutMs: 120_000 });
		const how = "content" in body ? "merged" : body.pick;
		const dto = (await this.resolved(row.workspaceId, row.id, how, author.name)) ?? toFileConflict((await this.deps.db.select().from(fileConflict).where(eq(fileConflict.id, row.id)))[0]!);
		return { conflict: dto, keptAs: result.keptAs, sha: result.sha };
	}

	/** Rows still open that the runner no longer has (settled while the API missed it) are closed; ones it has that are missing here are added. */
	private async reconcile(runnerId: string, workspaceIds: string[]): Promise<void> {
		const { db, links } = this.deps;
		for (const workspaceId of workspaceIds) {
			try {
				const { conflicts } = await links.call(runnerId, "conflict.list", { workspaceId });
				for (const conflict of conflicts) await this.record(conflict);
				const open = await db.select({ id: fileConflict.id }).from(fileConflict).where(and(eq(fileConflict.workspaceId, workspaceId), eq(fileConflict.status, "open")));
				const known = new Set(conflicts.map((c) => c.id));
				const gone = open.filter((row) => !known.has(row.id)).map((row) => row.id);
				if (gone.length) await db.update(fileConflict).set({ status: "resolved", resolution: "superseded", resolvedAt: new Date() }).where(inArray(fileConflict.id, gone));
			} catch {
				// An older runner without conflicts, or one that is busy: the next reconnect tries again.
			}
		}
	}

	install(): void {
		const { links, workspaces, db } = this.deps;
		links.on("conflict.opened", async (runnerId, p) => {
			// The home runner, or (a sync conflict) any Primary machine that keeps the project.
			if (!(await isSyncPeer(this.deps, runnerId, p.workspaceId)) || p.conflict.workspaceId !== p.workspaceId) return;
			if (p.conflict.source !== "sync" && !(await workspaces.hostedBy(runnerId, p.workspaceId))) return;
			await this.record(p.conflict);
		});
		links.on("conflict.resolved", async (runnerId, p) => {
			if (!(await workspaces.hostedBy(runnerId, p.workspaceId))) return;
			await this.resolved(p.workspaceId, p.id, p.resolution, p.by);
		});
		links.onStatus(async (runnerId, online) => {
			if (!online) return;
			const hosted = await db.select({ id: workspace.id }).from(workspace).where(and(eq(workspace.runnerId, runnerId), eq(workspace.status, "ready")));
			await this.reconcile(
				runnerId,
				hosted.map((w) => w.id),
			);
		});
	}
}
