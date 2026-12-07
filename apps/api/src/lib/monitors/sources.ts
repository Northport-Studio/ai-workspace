import { compareVersions, RequestError } from "@yard/shared";
import type { MonitorKind, MonitorSource } from "@yard/shared/contract";
import { and, asc, eq, inArray } from "drizzle-orm";
import { monitorSource, repo, runner, workspace, workspaceRepo } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";

/**
 * Linked files (docs/monitors.md): the repository files a monitor was written from. After a fetch moves the
 * workspace's copy of a repository, the runner is asked which blob each linked path is now (`repo.blobs`); a path
 * whose blob differs from the linked one is shown as changed, with the commit that did it. That is all a change
 * does: nothing here reads or writes a monitor's status, schedule or alert state.
 */

/** The first runner version with `repo.blobs`. */
export const LINKED_FILES_RUNNER_VERSION = "0.23.0";

export type SourceRow = typeof monitorSource.$inferSelect;
export interface MonitorRef {
	kind: MonitorKind;
	id: string;
}

const outdated = () => new RequestError(409, "runner_outdated", `This workspace's computer is too old to check linked files: update it to ${LINKED_FILES_RUNNER_VERSION} or newer.`);

/** Whether the file differs from the one the monitor was written from. One never seen on the workspace's copy has not changed. */
export const sourceChanged = (row: Pick<SourceRow, "linkedBlob" | "currentBlob" | "checkedAt">): boolean => row.checkedAt !== null && row.linkedBlob !== null && row.currentBlob !== row.linkedBlob;

export class MonitorSources {
	constructor(private readonly deps: AppDeps) {}

	/** A fetch that moved a repository's head checks that repository's linked files. */
	install(): void {
		this.deps.repos.headChanged.push((ws, row) => {
			void this.check(ws.id, row).catch((err) => {
				// Offline or too old: the files are checked the next time a fetch brings something.
				if (!(err instanceof RequestError)) console.error(JSON.stringify({ tag: "linked_files_check_failed", workspaceId: ws.id, repoId: row.id, error: String(err) }));
			});
		});
	}

	private dto(row: SourceRow, r: { slug: string; fullName: string }): MonitorSource {
		const changed = sourceChanged(row);
		return {
			id: row.id,
			repoId: row.repoId,
			repo: r.slug,
			repoFullName: r.fullName,
			path: row.path,
			linkedBlob: row.linkedBlob,
			currentBlob: row.currentBlob,
			changed,
			gone: changed && row.gone,
			commit: changed && row.commitSha ? { sha: row.commitSha, author: row.commitAuthor, at: row.commitAt?.toISOString() ?? null, url: `${this.deps.env.GITHUB_WEB_URL.replace(/\/+$/, "")}/${r.fullName}/commit/${row.commitSha}` } : null,
			checkedAt: row.checkedAt?.toISOString() ?? null,
		};
	}

	/** The linked files of several monitors of one kind, by monitor id. */
	async forMonitors(kind: MonitorKind, ids: string[]): Promise<Map<string, MonitorSource[]>> {
		const out = new Map<string, MonitorSource[]>();
		if (!ids.length) return out;
		const rows = await this.deps.db
			.select({ source: monitorSource, slug: repo.slug, fullName: repo.fullName })
			.from(monitorSource)
			.innerJoin(repo, eq(repo.id, monitorSource.repoId))
			.where(and(eq(monitorSource.monitorKind, kind), inArray(monitorSource.monitorId, ids)))
			.orderBy(asc(repo.slug), asc(monitorSource.path));
		for (const r of rows) out.set(r.source.monitorId, [...(out.get(r.source.monitorId) ?? []), this.dto(r.source, r)]);
		return out;
	}

	async list(ref: MonitorRef): Promise<MonitorSource[]> {
		return (await this.forMonitors(ref.kind, [ref.id])).get(ref.id) ?? [];
	}

	async get(id: string): Promise<SourceRow | null> {
		const [row] = await this.deps.db.select().from(monitorSource).where(eq(monitorSource.id, id));
		return row ?? null;
	}

	/** A repository mounted in the workspace, by id or by its directory name. */
	async mounted(workspaceId: string, by: { repoId: string } | { slug: string }): Promise<typeof repo.$inferSelect | null> {
		const [found] = await this.deps.db
			.select({ repo })
			.from(workspaceRepo)
			.innerJoin(repo, eq(repo.id, workspaceRepo.repoId))
			.where(and(eq(workspaceRepo.workspaceId, workspaceId), "repoId" in by ? eq(repo.id, by.repoId) : eq(repo.slug, by.slug)));
		return found?.repo ?? null;
	}

	/**
	 * Links files to a monitor (one already linked stays as it is) and asks the runner for their blobs. Returns why
	 * that could not be asked just now, if it could not: the files are linked all the same and checked later.
	 */
	async add(workspaceId: string, ref: MonitorRef, items: { repoId: string; path: string }[], userId: string | null): Promise<string | null> {
		if (!items.length) return null;
		await this.deps.db
			.insert(monitorSource)
			.values(items.map((item) => ({ workspaceId, monitorKind: ref.kind, monitorId: ref.id, repoId: item.repoId, path: item.path, createdBy: userId })))
			.onConflictDoNothing();
		let note: string | null = null;
		for (const repoId of new Set(items.map((item) => item.repoId))) {
			const row = await this.mounted(workspaceId, { repoId });
			if (!row) continue;
			await this.check(workspaceId, row, ref).catch((err) => {
				if (!(err instanceof RequestError)) throw err;
				note = err.message;
			});
		}
		this.changed(workspaceId, ref);
		return note;
	}

	async remove(row: SourceRow): Promise<void> {
		await this.deps.db.delete(monitorSource).where(eq(monitorSource.id, row.id));
		this.changed(row.workspaceId, { kind: row.monitorKind, id: row.monitorId });
	}

	/** With a monitor that is deleted. */
	async removeFor(ref: MonitorRef): Promise<void> {
		await this.deps.db.delete(monitorSource).where(and(eq(monitorSource.monitorKind, ref.kind), eq(monitorSource.monitorId, ref.id)));
	}

	/**
	 * "Still correct", and what an applied change does: the monitor now stands for the files as they are, so the
	 * notice goes until one of them changes again. Returns how many files that settled.
	 */
	async confirm(workspaceId: string, ref: MonitorRef): Promise<number> {
		const rows = await this.deps.db.select().from(monitorSource).where(and(eq(monitorSource.monitorKind, ref.kind), eq(monitorSource.monitorId, ref.id)));
		const changed = rows.filter(sourceChanged);
		for (const row of changed) await this.deps.db.update(monitorSource).set({ linkedBlob: row.currentBlob, gone: false, commitSha: null, commitAuthor: null, commitAt: null }).where(eq(monitorSource.id, row.id));
		if (changed.length) this.changed(workspaceId, ref);
		return changed.length;
	}

	/**
	 * Asks the runner which blob each linked path of a repository is now, and records it. `only`: one monitor's
	 * files. Throws `runner_offline` or `runner_outdated` (a `RequestError`) when the runner cannot be asked.
	 */
	async check(workspaceId: string, r: { id: string; slug: string }, only?: MonitorRef): Promise<void> {
		const { db, links } = this.deps;
		const where = and(eq(monitorSource.workspaceId, workspaceId), eq(monitorSource.repoId, r.id), only ? and(eq(monitorSource.monitorKind, only.kind), eq(monitorSource.monitorId, only.id)) : undefined);
		const rows = await db.select().from(monitorSource).where(where);
		if (!rows.length) return;
		const [host] = await db.select({ runnerId: workspace.runnerId, version: runner.version }).from(workspace).leftJoin(runner, eq(runner.id, workspace.runnerId)).where(eq(workspace.id, workspaceId));
		if (!host?.runnerId || !links.isOnline(host.runnerId)) throw new RequestError(409, "runner_offline", "This workspace's computer is offline, so the linked files could not be checked. They are checked after the next fetch.");
		const version = links.version(host.runnerId) ?? host.version;
		if (version && compareVersions(version, LINKED_FILES_RUNNER_VERSION) < 0) throw outdated();
		const paths = [...new Map(rows.map((row) => [row.path, { path: row.path, ...(row.linkedBlob ? { known: row.linkedBlob } : {}) }])).values()];
		const result = await links.call(host.runnerId, "repo.blobs", { workspaceId, slug: r.slug, paths }, { timeoutMs: 60_000 }).catch((err) => {
			if (err instanceof RequestError && err.code === "unknown_method") throw outdated();
			throw err;
		});
		const found = new Map(result.files.map((f) => [f.path, f]));
		const now = new Date();
		const touched = new Map<string, MonitorRef>();
		for (const row of rows) {
			const file = found.get(row.path);
			if (!file) continue;
			const was = sourceChanged(row);
			// Not seen on the workspace's copy before (a file a project wrote and has not merged): what is there now is what it was written from.
			const linkedBlob = row.linkedBlob ?? file.blob;
			const differs = linkedBlob !== null && file.blob !== linkedBlob;
			const next = {
				linkedBlob,
				currentBlob: file.blob,
				gone: differs && file.blob === null,
				commitSha: differs ? (file.commit?.sha ?? null) : null,
				commitAuthor: differs ? (file.commit?.author ?? null) : null,
				commitAt: differs && file.commit?.at && !Number.isNaN(Date.parse(file.commit.at)) ? new Date(file.commit.at) : null,
				checkedAt: now,
			};
			await db.update(monitorSource).set(next).where(eq(monitorSource.id, row.id));
			if (was !== differs || row.currentBlob !== file.blob) touched.set(`${row.monitorKind}:${row.monitorId}`, { kind: row.monitorKind, id: row.monitorId });
		}
		for (const ref of touched.values()) this.changed(workspaceId, ref);
	}

	private changed(workspaceId: string, ref: MonitorRef): void {
		this.deps.broker.publish(`ws:${workspaceId}`, "monitor.changed", { workspaceId, kind: ref.kind, id: ref.id });
	}
}
