/**
 * A project's pages (docs/public/features/pages.md): the files under `pages/` of its directory, which the runner
 * lists, reads and keeps versions of (`pages.*`), and Yard's rows about them (`page`, `page_member`): who can open
 * their link and which version it shows. Comments on them are comment threads with a `page` anchor.
 */
import { isPagePath, pageFormat, RequestError } from "@yard/shared";
import type { Page, PageMemberDto, PageShare, PageVersion, SharedPage } from "@yard/shared/contract";
import type { PageEntry } from "@yard/shared/protocol";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { commentThread, org, orgMember, page as pageTable, pageMember, user, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import type { ContainerRow } from "../containers.ts";
import type { PageRow, PageStanding } from "./access.ts";

const MAX_VERSIONS = 500;

type Root = { workspaceId: string; scope: "container"; container: string };
const rootOf = (row: ContainerRow): Root => ({ workspaceId: row.workspaceId, scope: "container", container: row.slug });

export class Pages {
	constructor(private readonly deps: AppDeps) {}

	/** The project's runner, when it is connected. */
	private async runner(row: ContainerRow): Promise<string | null> {
		const ws = await this.deps.workspaces.where(row.workspaceId);
		return ws?.runnerId && this.deps.links.isOnline(ws.runnerId) ? ws.runnerId : null;
	}

	private async requireRunner(row: ContainerRow): Promise<string> {
		const runnerId = await this.runner(row);
		if (!runnerId) throw new RequestError(409, "runner_offline", "The machine this project runs on is not connected to Yard right now.");
		return runnerId;
	}

	private outdated(err: unknown): never {
		if ((err as { code?: string }).code === "unknown_method") throw new RequestError(409, "runner_outdated", "This project's runner is too old for pages: update it (yard update on its machine).");
		throw err;
	}

	link(id: string): string {
		return `${this.deps.env.PUBLIC_WEB_URL}/p/${id}`;
	}

	/** The rows of a project's pages, by path. */
	async rows(containerId: string): Promise<Map<string, PageRow>> {
		const rows = await this.deps.db.select().from(pageTable).where(eq(pageTable.containerId, containerId));
		return new Map(rows.map((r) => [r.path, r]));
	}

	async row(containerId: string, path: string): Promise<PageRow | null> {
		const [row] = await this.deps.db.select().from(pageTable).where(and(eq(pageTable.containerId, containerId), eq(pageTable.path, path)));
		return row ?? null;
	}

	async byId(id: string): Promise<PageRow | null> {
		const [row] = await this.deps.db.select().from(pageTable).where(eq(pageTable.id, id));
		return row ?? null;
	}

	/** The page's row, made the first time it is shared or commented on. */
	async ensureRow(project: ContainerRow, path: string, title?: string): Promise<PageRow> {
		const [made] = await this.deps.db
			.insert(pageTable)
			.values({ workspaceId: project.workspaceId, containerId: project.id, path, title: title ?? null })
			.onConflictDoNothing({ target: [pageTable.containerId, pageTable.path] })
			.returning();
		return made ?? (await this.row(project.id, path))!;
	}

	/** Open and resolved comment threads per page of a project. */
	private async commentCounts(containerId: string): Promise<Map<string, { open: number; resolved: number }>> {
		const rows = await this.deps.db
			.select({ path: sql<string>`${commentThread.anchor}->>'path'`, resolved: sql<boolean>`${commentThread.resolvedAt} is not null`, n: sql<number>`count(*)::int` })
			.from(commentThread)
			.where(and(eq(commentThread.containerId, containerId), sql`${commentThread.anchor}->>'kind' = 'page'`))
			.groupBy(sql`1`, sql`2`);
		const out = new Map<string, { open: number; resolved: number }>();
		for (const r of rows) {
			const c = out.get(r.path) ?? { open: 0, resolved: 0 };
			if (r.resolved) c.resolved += Number(r.n);
			else c.open += Number(r.n);
			out.set(r.path, c);
		}
		return out;
	}

	/** Every version of a page, newest first, numbered from the oldest. */
	async versions(project: ContainerRow, path: string): Promise<PageVersion[]> {
		const runnerId = await this.requireRunner(project);
		const { commits } = await this.deps.links.call(runnerId, "git.log", { root: rootOf(project), limit: MAX_VERSIONS, path }).catch((err) => this.outdated(err));
		return commits.map((c, i) => ({ n: commits.length - i, sha: c.sha, message: c.message, author: c.author, date: c.date }));
	}

	private dto(entry: Pick<PageEntry, "path" | "title" | "size" | "mtime"> & { versions: number; head: PageEntry["head"] }, row: PageRow | undefined, counts: { open: number; resolved: number } | undefined, pinned: PageVersion | null): Page {
		const visibility = row?.visibility ?? "project";
		return {
			id: row?.id ?? null,
			path: entry.path,
			title: entry.title,
			format: pageFormat(entry.path),
			size: entry.size,
			updatedAt: entry.mtime,
			latest: entry.head ? { n: entry.versions, sha: entry.head.sha, message: entry.head.message, author: entry.head.author, date: entry.head.date } : null,
			comments: counts ?? { open: 0, resolved: 0 },
			visibility,
			pinned,
			link: row && visibility !== "project" ? this.link(row.id) : null,
		};
	}

	/** A pinned version as a numbered one: its place among the page's versions. */
	private async pinnedOf(project: ContainerRow, row: PageRow | undefined): Promise<PageVersion | null> {
		if (!row?.pinnedSha) return null;
		const versions = await this.versions(project, row.path).catch(() => []);
		return versions.find((v) => v.sha === row.pinnedSha) ?? { n: 0, sha: row.pinnedSha, message: "", author: "", date: "" };
	}

	/** The project's pages: what the runner has now, with Yard's rows; only the rows while the runner is away. */
	async list(project: ContainerRow): Promise<{ pages: Page[]; runnerOnline: boolean }> {
		const [rows, counts, runnerId] = await Promise.all([this.rows(project.id), this.commentCounts(project.id), this.runner(project)]);
		if (!runnerId) {
			const pages = [...rows.values()].map((r) => this.dto({ path: r.path, title: r.title ?? r.path.split("/").pop()!, size: 0, mtime: r.createdAt.toISOString(), versions: 0, head: null }, r, counts.get(r.path), null));
			return { pages, runnerOnline: false };
		}
		const { pages } = await this.deps.links.call(runnerId, "pages.list", { root: rootOf(project) }, { timeoutMs: 30_000 }).catch((err) => this.outdated(err));
		// The title the link page shows while the runner is away.
		for (const entry of pages) {
			const row = rows.get(entry.path);
			if (row && row.title !== entry.title) await this.deps.db.update(pageTable).set({ title: entry.title }).where(eq(pageTable.id, row.id));
		}
		const out = await Promise.all(pages.map(async (entry) => this.dto(entry, rows.get(entry.path), counts.get(entry.path), await this.pinnedOf(project, rows.get(entry.path)))));
		return { pages: out, runnerOnline: true };
	}

	/** One page as the list shows it, or 404 when there is no such page. */
	async one(project: ContainerRow, path: string): Promise<Page> {
		const { pages } = await this.list(project);
		const found = pages.find((p) => p.path === path);
		if (!found) throw new RequestError(404, "page_not_found", "There is no such page in this project.");
		return found;
	}

	/** Puts a version back as the newest one, under the person's name. */
	async restore(project: ContainerRow, path: string, sha: string, by: { id: string; name: string }): Promise<PageVersion[]> {
		if (!isPagePath(path)) throw new RequestError(400, "invalid_path", "Not a page.");
		const runnerId = await this.requireRunner(project);
		const versions = await this.versions(project, path);
		const version = versions.find((v) => v.sha === sha || v.sha.startsWith(sha));
		if (!version) throw new RequestError(404, "version_not_found", "This page has no such version.");
		const old = await this.deps.links.call(runnerId, "pages.read", { root: rootOf(project), path, ref: version.sha }, { timeoutMs: 60_000 });
		if (!old.exists) throw new RequestError(404, "version_not_found", "This page has no such version.");
		await this.deps.links.call(runnerId, "fs.write", { root: rootOf(project), path, content: old.content, encoding: "base64", actor: { kind: "person", name: by.name, userId: by.id } }, { timeoutMs: 60_000 });
		await this.deps.links.call(runnerId, "pages.flush", { root: rootOf(project), author: { name: by.name, email: `${by.id}@users.noreply.yard` }, message: `Restore v${version.n} of ${path}` }, { timeoutMs: 60_000 });
		return this.versions(project, path);
	}

	private async members(pageId: string): Promise<PageMemberDto[]> {
		return this.deps.db.select({ id: user.id, name: user.name, email: user.email }).from(pageMember).innerJoin(user, eq(user.id, pageMember.userId)).where(eq(pageMember.pageId, pageId));
	}

	/** How many people can see the workspace: the share dialog's "12 people". */
	private async workspacePeople(project: ContainerRow): Promise<number> {
		const [ws] = await this.deps.db.select({ orgId: workspace.orgId, orgAccess: workspace.orgAccess }).from(workspace).where(eq(workspace.id, project.workspaceId));
		if (!ws) return 0;
		const people = await this.deps.db.select({ id: orgMember.userId }).from(orgMember).innerJoin(user, and(eq(user.id, orgMember.userId), isNull(user.disabledAt))).where(eq(orgMember.orgId, ws.orgId));
		let n = 0;
		const { workspaceAccess } = await import("../workspace-scope.ts");
		for (const p of people.slice(0, 500)) if (await workspaceAccess(this.deps.db, p.id, project.workspaceId)) n++;
		return n;
	}

	async shareState(project: ContainerRow, path: string, canEdit: boolean): Promise<PageShare> {
		const found = await this.one(project, path);
		const row = found.id ? await this.byId(found.id) : null;
		return { page: found, members: row ? await this.members(row.id) : [], workspacePeople: await this.workspacePeople(project), canEdit };
	}

	/** Shares a page (or stops sharing it): who can open its link, which version it shows, the people added. */
	async share(project: ContainerRow, by: string, input: { path: string; visibility: "project" | "workspace" | "people"; pinnedSha: string | null; members: string[] }): Promise<PageShare> {
		const found = await this.one(project, input.path);
		if (input.pinnedSha) {
			const versions = await this.versions(project, input.path);
			if (!versions.some((v) => v.sha === input.pinnedSha)) throw new RequestError(400, "version_not_found", "This page has no such version.");
		}
		const row = await this.ensureRow(project, input.path, found.title);
		await this.deps.db.update(pageTable).set({ visibility: input.visibility, pinnedSha: input.pinnedSha, sharedBy: by, sharedAt: new Date() }).where(eq(pageTable.id, row.id));
		// Only people of the page's organization can be added.
		const [ws] = await this.deps.db.select({ orgId: workspace.orgId }).from(workspace).where(eq(workspace.id, project.workspaceId));
		const wanted = input.visibility === "people" ? [...new Set(input.members)] : [];
		const allowed = wanted.length && ws ? await this.deps.db.select({ id: orgMember.userId }).from(orgMember).where(and(eq(orgMember.orgId, ws.orgId), inArray(orgMember.userId, wanted))) : [];
		await this.deps.db.delete(pageMember).where(eq(pageMember.pageId, row.id));
		if (allowed.length) await this.deps.db.insert(pageMember).values(allowed.map((m) => ({ pageId: row.id, userId: m.id, addedBy: by })));
		// Whoever lost the page is checked again at once on the pages host.
		for (const hook of this.deps.terminalAccessChanged) await hook({ workspaceId: project.workspaceId }).catch(() => {});
		return this.shareState(project, input.path, true);
	}

	/** A page reached by its link, for someone it opens for. */
	async shared(row: PageRow, project: ContainerRow, standing: PageStanding): Promise<SharedPage> {
		const [ws] = await this.deps.db.select({ id: workspace.id, slug: workspace.slug, name: workspace.name, orgSlug: org.slug }).from(workspace).innerJoin(org, eq(org.id, workspace.orgId)).where(eq(workspace.id, row.workspaceId));
		let title = row.title ?? row.path.split("/").pop()!;
		const runnerId = await this.runner(project);
		if (runnerId) {
			const { pages } = await this.deps.links.call(runnerId, "pages.list", { root: rootOf(project) }, { timeoutMs: 30_000 }).catch(() => ({ pages: [] as PageEntry[] }));
			title = pages.find((p) => p.path === row.path)?.title ?? title;
		}
		return {
			id: row.id,
			path: row.path,
			title,
			format: pageFormat(row.path),
			project: { id: project.id, slug: project.slug, name: project.title },
			workspace: { id: ws!.id, slug: ws!.slug, name: ws!.name, orgSlug: ws!.orgSlug },
			pinned: runnerId ? await this.pinnedOf(project, row).catch(() => null) : row.pinnedSha ? { n: 0, sha: row.pinnedSha, message: "", author: "", date: "" } : null,
			via: standing.via,
		};
	}
}
