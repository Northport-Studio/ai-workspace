import type { ContextEntity } from "@yard/shared/contract";
import { RequestError } from "@yard/shared";
import { SINGLE_FRAME_FILE_BYTES } from "../file-stream.ts";
import { docsPlace } from "../sheets.ts";
import { addBlock, Block, deleteBlocks, docIds, emptySpot, getBlock, noteFragmentName, readBlocks, SPEC_FRAGMENT, specSummary, updateBlock, titleOfBlock } from "@yard/shared/canvas";
import { type ContainerArchive, type FileConflict } from "@yard/shared/contract";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import { workspaceHost } from "../chat/context-host.ts";
import { entitiesOfBody } from "../chat/entities/of-body.ts";
import { trackGiven } from "../container-attachments.ts";
import { mergeManifest, projectContextOf } from "../project-plan.ts";
import { resolveContext } from "@yard/shared/entity";
import { and, asc, count, eq, gte, isNull, isNotNull, sql } from "drizzle-orm";
import { CreateContainerBody } from "@yard/shared/contract";
import { chat, chatMessage, container, containerRepo, repo, workspace, workspaceRepo, notification } from "../../db/schema/index.ts";
import { notify, settle, subjects } from "../notify.ts";
import { checkParent, liftChildren, openChildren } from "../sub-projects.ts";
import type { WorkspaceRow } from "../workspace-scope.ts";
import { type ContainerRow, type UserRef } from "./helpers.ts";
import { ContainersTurns } from "./turns.ts";

/** Linking blocks into a project, and closing, reopening, archiving and deleting it. */
export abstract class ContainersClose extends ContainersTurns {
	// ---- linked blocks -----------------------------------------------------------------

	/** Copies blocks of a sheet (the workspace canvas unless `sheetId`) into the project. The caller has checked the sheet is the person's to read. */
	/**
	 * Links things into a project after it was made, the way it was made: blocks of a sheet, and things and files
	 * given as context, each resolved with everything it depends on (a doc and what it references), as `actor` may
	 * open them. The repositories that context reads are checked out read only when the project has no checkout of
	 * them yet. Returns how many blocks were linked.
	 */
	async link(row: ContainerRow, actor: UserRef, input: { blockIds: string[]; sheetId?: string | null; context?: ContextEntity[]; contextPaths?: string[] }): Promise<number> {
		const { db, links } = this.deps;
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		const sheetId = input.sheetId ?? null;
		const mounted = await db.select({ repo, status: workspaceRepo.status, readOnly: workspaceRepo.readOnly }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, ws.id));
		const docsHome = await docsPlace(db, actor.id, ws.id, sheetId);
		const host = workspaceHost(this.deps, { runnerId, userId: actor.id, workspaceId: ws.id }, { home: sheetId, docSheets: [...new Set([docsHome?.sheetId ?? null, null])], repos: mounted.map((m) => ({ repoId: m.repo.id, slug: m.repo.slug })) });
		const given = [...entitiesOfBody({ others: [{ sheetId, blockIds: input.blockIds }], context: input.context, contextPaths: input.contextPaths }, { lookup: await host.lookup() })];
		const resolved = await projectContextOf(await resolveContext(given, host), host);
		const copied = (await links.call(runnerId, "container.applyPlan", { workspaceId: ws.id, slug: row.slug, plan: resolved.plan })).copied;
		// What the linked context reads of a repository is there to read: a read-only checkout when the project has none.
		const have = new Set((await this.reposOf(row.id)).filter(({ link }) => !link.stats?.removed).map(({ repo: r }) => r.id));
		const missing = resolved.repos.flatMap((slug) => mounted.find((m) => m.repo.slug === slug && m.status !== "error" && !have.has(m.repo.id))?.repo.id ?? []);
		if (missing.length) await this.attachRepos(row, actor, missing.map((repoId) => ({ repoId, mode: "readonly" as const }))).catch((err) => console.error(JSON.stringify({ tag: "link_repos_failed", container: row.id, error: String(err) })));
		const current = await this.withoutFrame(await this.byId(row.id) ?? row);
		await this.set(row.id, { links: [...new Set([...current.links, ...resolved.linked])], context: mergeManifest(current.context, resolved.plan.manifest) });
		await trackGiven(this.deps, row, runnerId, actor, resolved.plan);
		return copied;
	}

	async unlink(row: ContainerRow, blockId: string): Promise<void> {
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		const current = await this.withoutFrame(row);
		await this.deps.rooms.edit(docIds.container(ws.id, row.slug), runnerId, (doc) => deleteBlocks(doc, [blockId]));
		await this.set(row.id, { links: current.links.filter((id) => id !== blockId) });
	}

	/**
	 * Takes given things out of the project again by their manifest keys (a drop's Undo): out of the row's Context
	 * and `.yard/context.json`, and the files Yard wrote for them (`.yard/run/…`) removed. Files copied in are kept:
	 * the agent may have changed them.
	 */
	async forget(row: ContainerRow, keys: readonly string[]): Promise<number> {
		const { links } = this.deps;
		const drop = new Set(keys);
		const current = await this.withoutFrame(row);
		const gone = current.context.filter((entry) => drop.has(entry.key));
		if (!gone.length) return 0;
		await this.set(row.id, { context: current.context.filter((entry) => !drop.has(entry.key)) });
		const runnerId = this.runnerOf(await this.workspaceOf(row));
		if (!runnerId || !links.isOnline(runnerId)) return gone.length;
		const root = { workspaceId: row.workspaceId, scope: "container" as const, container: row.slug };
		const kept = new Set(current.context.filter((entry) => !drop.has(entry.key)).flatMap((entry) => entry.files));
		for (const path of new Set(gone.flatMap((entry) => entry.files))) if (path.startsWith(".yard/run/") && !kept.has(path)) await links.call(runnerId, "fs.remove", { root, path }).catch(() => {});
		const read = await links.call(runnerId, "fs.read", { root, path: ".yard/context.json" }).catch(() => null);
		const manifest = (() => {
			try {
				return read && read.encoding === "utf8" && !read.truncated ? (JSON.parse(read.content) as { key?: string }[]) : null;
			} catch {
				return null;
			}
		})();
		if (Array.isArray(manifest)) await links.call(runnerId, "fs.write", { root, path: ".yard/context.json", content: `${JSON.stringify(manifest.filter((entry) => !drop.has(entry?.key ?? "")), null, 2)}\n` }).catch(() => {});
		return gone.length;
	}

	/**
	 * Brings container-canvas edits to the workspace originals (merged with what the workspace changed meanwhile;
	 * what cannot be merged comes back as conflicts), or throws them away.
	 */
	async copy(row: ContainerRow, direction: "syncBack" | "discard", blockIds: string[], actor?: UserRef): Promise<{ copied: number; merged: number; conflicts: FileConflict[] }> {
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		// Discarding is linking again: the workspace copy replaces the edited one.
		const result = await this.deps.links.call(runnerId, "container.copyBlocks", {
			workspaceId: ws.id,
			slug: row.slug,
			direction: direction === "syncBack" ? "syncBack" : "link",
			blockIds,
			...(direction === "syncBack" ? { actor: { kind: "project" as const, name: row.title, container: row.slug, containerId: row.id, ...(actor ? { userId: actor.id } : {}) } } : {}),
		});
		const conflicts: FileConflict[] = [];
		for (const conflict of result.conflicts ?? []) conflicts.push(await this.deps.conflicts.record(conflict, { notifyUserId: actor?.id }));
		return { copied: result.copied, merged: result.merged ?? 0, conflicts };
	}

	/** Puts the conversation on the workspace canvas as a chat-log block, beside the container's frame. Once: asking again returns the block that is there. */
	async exportChatLog(row: ContainerRow, actor: UserRef): Promise<ContainerRow> {
		const { rooms } = this.deps;
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		const author = await this.deps.githubUsers.author(actor);
		const blockId = await rooms.edit(
			docIds.workspace(ws.id),
			runnerId,
			(doc) => {
				const blocks = readBlocks(doc);
				const existing = blocks.find((b) => b.type === "chatlog" && b.containerId === row.id);
				if (existing) return existing.id;
				const frame = row.blockId ? blocks.find((b) => b.id === row.blockId) : undefined;
				const beside = frame ? { x: frame.x + frame.w + 24, y: frame.y } : null;
				const free = beside && !blocks.some((b) => !b.parent && b.x < beside.x + 300 && b.x + b.w > beside.x && b.y < beside.y + 120 && b.y + (b.h ?? 120) > beside.y);
				const spot = beside && free ? beside : emptySpot(blocks, 300, 120);
				return addBlock(doc, { type: "chatlog", x: spot.x, y: spot.y, containerId: row.id, title: row.title }).id;
			},
			author,
		);
		return this.set(row.id, { chatLogBlockId: blockId });
	}

	/** Work that exists only in this container's worktrees. */
	private async unsavedWork(row: ContainerRow): Promise<string[]> {
		await this.refresh(row).catch(() => {});
		return (await this.reposOf(row.id)).filter(({ link }) => link.mode === "worktree" && link.stats && !link.stats.removed && (link.stats.dirty > 0 || link.stats.unpushed > 0) && link.prState !== "merged").map((l) => l.repo.slug);
	}

	/**
	 * Closes a container: it leaves the sidebar and the canvas, its box and
	 * worktrees go, and its directory — spec, canvas, everything made in it —
	 * moves to the workspace's archive. Nothing is deleted, and `reopen` brings
	 * it back. Refuses to drop worktree changes that are not on GitHub, unless forced.
	 */
	/**
	 * Closes the project. Its open sub-projects are closed too with `children: "close"` (each with the same choices, so
	 * one with unpushed work stops it all unless `force`); with `"keep"` (the default) they move up a level.
	 */
	async close(row: ContainerRow, options: { force: boolean; outputs?: "merge" | "delete"; actorId?: string | null; children?: "close" | "keep" }): Promise<ContainerRow> {
		if (row.closedAt) return row;
		if (options.children === "close") for (const child of await openChildren(this.deps.db, row.id)) await this.close(child, options);
		const closed = await this.closeOne(row, options);
		await this.liftAndAnnounce(closed, { open: true });
		return closed;
	}

	/** Children of a project leaving the tree move up a level, and everyone hears it. */
	private async liftAndAnnounce(row: ContainerRow, only?: { open?: boolean }): Promise<void> {
		const moved = await liftChildren(this.deps.db, row, only);
		for (const id of moved) {
			await this.followItem(id);
			const child = await this.byId(id);
			if (child) this.announce(child);
		}
	}

	/**
	 * Moves a project under another one of its workspace (a sub-project), or back to the top level (`null`). The rules
	 * (same workspace, open parent, no cycle, at most `MAX_PROJECT_DEPTH` levels) are `checkParent`'s.
	 */
	async setParent(row: ContainerRow, parentId: string | null): Promise<ContainerRow> {
		if (parentId === (row.parentId ?? null)) return row;
		if (parentId) await checkParent(this.deps.db, row.workspaceId, parentId, row);
		const moved = await this.set(row.id, { parentId });
		this.announce(moved);
		return moved;
	}

	/**
	 * The worktrees a sub-project of `parent` starts with: each of the parent's repositories, in its mode. With
	 * `base: "parent"`, a repository whose branch the parent works on and has not merged starts from that branch (pushed
	 * first when it has commits GitHub does not have), and the child's worktree follows the parent's (`followsId`), so it
	 * is rebased as the parent moves and moves onto the base when the parent merges. Uncommitted changes in the parent
	 * are refused (409): they would not be in the child. A branch with no commits yet, a merged one, or `base: "main"`
	 * starts from the workspace's branch as a top-level project does.
	 */
	async childRepos(parent: ContainerRow, actor: UserRef, base: "parent" | "main" = "parent"): Promise<{ repos: { repoId: string; mode: "worktree" | "readonly"; base?: string }[]; follows: Map<string, { linkId: string; sha: string | null }> }> {
		const follows = new Map<string, { linkId: string; sha: string | null }>();
		let rows = (await this.reposOf(parent.id)).filter(({ link }) => !link.stats?.removed && !link.dir);
		const stacked = (r: (typeof rows)[number]) => base === "parent" && r.link.mode === "worktree" && r.link.prState !== "merged";
		if (rows.some(stacked) && !parent.convertedAt && parent.status !== "creating") {
			const fresh = await this.refresh(parent).catch(() => parent);
			rows = (await this.reposOf(fresh.id)).filter(({ link }) => !link.stats?.removed && !link.dir);
			const dirty = rows.filter((r) => stacked(r) && (r.link.stats?.dirty ?? 0) > 0);
			if (dirty.length) throw new RequestError(409, "uncommitted_changes", `“${parent.title}” has uncommitted changes in ${dirty.map((r) => r.repo.slug).join(", ")}. Commit or discard them first: a sub-project starts from what is on its branch.`);
			const ahead = rows.filter((r) => stacked(r) && (r.link.stats?.commits ?? 0) > 0);
			if (ahead.some((r) => !r.link.stats?.pushed || (r.link.stats?.unpushed ?? 0) > 0)) {
				await this.push(fresh, actor);
				rows = (await this.reposOf(fresh.id)).filter(({ link }) => !link.stats?.removed && !link.dir);
			}
		}
		const repos = rows.map((r) => {
			const onParent = stacked(r) && (r.link.stats?.commits ?? 0) > 0;
			if (onParent) follows.set(r.link.repoId, { linkId: r.link.id, sha: r.link.stats?.head ?? null });
			// A sub-project never shares its parent's direct checkout: it gets a worktree of its own.
			return { repoId: r.link.repoId, mode: r.link.mode === "direct" ? ("worktree" as const) : r.link.mode, ...(onParent ? { base: r.link.branch } : {}) };
		});
		// One worktree per repository: a follow-up worktree of the parent's is not given twice.
		return { repos: repos.filter((r, at) => repos.findIndex((o) => o.repoId === r.repoId) === at), follows };
	}

	/**
	 * Sub-projects of `parent`, made in one go: each unstarted (no agent turn runs for any of them until someone opens
	 * it), with its instructions as its spec draft, the parent's repositories (`childRepos`), linked blocks and agent
	 * choice. These are projects of their own, not crew children of the parent's turn.
	 */
	async createChildren(parent: ContainerRow, actor: UserRef, items: { title: string; instructions: string }[], options: { base?: "parent" | "main"; fromBox?: boolean; repos?: string[]; attachments?: string[]; blockIds?: string[] } = {}): Promise<ContainerRow[]> {
		const { db } = this.deps;
		if (parent.closedAt) throw new RequestError(409, "parent_closed", `“${parent.title}” is closed. Reopen it first.`);
		await checkParent(db, parent.workspaceId, parent.id);
		const ws = await this.workspaceOf(parent);
		const { repos, follows } = await this.childRepos(parent, actor, options.base ?? "parent");
		const chosen = options.repos ? repos.filter((r) => options.repos!.includes(r.repoId)) : repos;
		const choice = { ...(parent.provider ? { provider: parent.provider } : {}), ...(parent.model ? { model: parent.model } : {}), ...(parent.effort ? { effort: parent.effort } : {}) };
		const made: ContainerRow[] = [];
		for (const item of items) {
			const body = CreateContainerBody.parse({ title: item.title, instructions: item.instructions, start: false, flow: "spec", parentId: parent.id, repos: chosen, blockIds: options.blockIds ?? parent.links, attachments: options.attachments ?? [], ...choice });
			const row = await this.create(ws, actor, body, { instructionsAsSpec: true, basesMade: true, fromBox: options.fromBox });
			for (const [repoId, from] of follows) await db.update(containerRepo).set({ followsId: from.linkId, followsSha: from.sha }).where(and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, repoId)));
			made.push(row);
		}
		this.announce(parent);
		return made;
	}

	private async closeOne(row: ContainerRow, options: { force: boolean; outputs?: "merge" | "delete"; actorId?: string | null }): Promise<ContainerRow> {
		const { links, rooms, chats } = this.deps;
		if (row.closedAt) return row;
		// Monitors it made and never merged: the person says what happens to them, before anything is stopped (409 `unmerged_outputs`).
		await this.deps.monitors.drafts.requireChoice(row, options.actorId ?? null, options.outputs);
		const ws = await this.workspaceOf(row);
		// From an old chat: no directory, so nothing on the runner to put away.
		if (row.convertedAt) {
			for (const chatRow of await chats.ofContainer(row.id)) await chats.close(chatRow.id);
			return this.set(row.id, { closedAt: new Date(), agentState: "idle" });
		}
		const runnerId = this.runnerOf(ws);
		const chatRows = await chats.ofContainer(row.id);
		// Closing stops whatever the agents were doing; what they had written so far stays in the project's files.
		for (const chatRow of chatRows) await chats.close(chatRow.id);
		if (row.status !== "creating" && !options.force) {
			const losing = await this.unsavedWork(row);
			if (losing.length) throw new RequestError(409, "unpushed_changes", `${losing.join(", ")} ${losing.length === 1 ? "has" : "have"} changes that are not on GitHub. Push them, or close anyway (they are discarded with the worktree).`);
		}
		for (const chatRow of chatRows) await chats.close(chatRow.id);
		await this.deps.monitors.drafts.settle(row, options.actorId ?? null, options.outputs, "close");
		for (const hook of this.deps.containerClosing) await hook(row);
		// Its spec block keeps the text to show while the project's own document is in the archive.
		await this.returnSpec(row, ws, runnerId, false);
		const rows = await this.reposOf(row.id);
		await links.call(runnerId, "container.close", { workspaceId: ws.id, slug: row.slug, repos: rows.map(({ link, repo: r }) => ({ slug: r.slug, branch: link.branch, deleteBranch: link.mode === "worktree" && !!link.stats?.pushed })) }, { timeoutMs: 5 * 60_000 });
		// The runner let go of its direct checkouts (and locked them again): another project may take them now.
		await this.releaseDirect(row.id);
		row = await this.withoutFrame(row);
		rooms.drop(docIds.container(ws.id, row.slug));
		for (const { link, repo: r } of rows) if (link.mode === "worktree" && link.stats) await this.deps.db.update(containerRepo).set({ stats: { ...link.stats, removed: true } }).where(and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, r.id), eq(containerRepo.dir, link.dir)));
		const closed = await this.set(row.id, { closedAt: new Date(), blockId: null, agentState: "idle" });
		await this.settleAsks(row.id);
		return closed;
	}

	/**
	 * What a closed project keeps, to read on its page: spec.md as it was when it was closed, and the top-level blocks
	 * of its document (its context, and what it made). Read from the runner's archive directory, `~/.archived/<slug>`:
	 * the copy of the document the runner wrote there last (`.yard/snapshot.json`), else spec.md alone.
	 */
	async archive(row: ContainerRow): Promise<ContainerArchive> {
		if (!row.closedAt) throw new RequestError(409, "not_closed", "This project is open: its spec and context are on its page.");
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		const root = { workspaceId: ws.id, scope: "workspace" as const };
		const read = (path: string) =>
			this.deps.links
				.call(runnerId, "fs.read", { root, path: `.archived/${row.slug}/${path}`, maxBytes: SINGLE_FRAME_FILE_BYTES })
				.then((file) => (file.encoding === "utf8" && !file.truncated ? file.content : null))
				.catch(() => null);
		const json = (text: string | null): unknown => {
			try {
				return text === null ? null : JSON.parse(text);
			} catch {
				return null;
			}
		};
		const snapshot = json(await read(".yard/snapshot.json")) as { updatedAt?: unknown; blocks?: unknown; notes?: unknown; spec?: unknown } | null;
		if (!snapshot || !Array.isArray(snapshot.blocks)) {
			const spec = await read("spec.md");
			if (spec === null) throw new RequestError(404, "archive_not_found", "This project's files are no longer in the archive.");
			return { spec, blocks: [], savedAt: null };
		}
		const notes = snapshot.notes && typeof snapshot.notes === "object" ? (snapshot.notes as Record<string, unknown>) : {};
		const blocks = snapshot.blocks.flatMap((value) => {
			const parsed = Block.safeParse(value);
			if (!parsed.success) return [];
			const block = parsed.data;
			if (block.parent || block.archived || block.type === "setup" || block.type === "container" || block.type === "chatlog" || block.type === "mirror") return [];
			const text = notes[block.id];
			const title = titleOfBlock(block, typeof text === "string" ? text : null);
			const detail = block.type === "link" ? block.url : block.type === "file" || block.type === "image" ? block.file : block.type === "code" ? (block.repo ?? null) : null;
			return [{ id: block.id, type: block.type, title, detail }];
		});
		return { spec: typeof snapshot.spec === "string" ? snapshot.spec : await read("spec.md"), blocks, savedAt: typeof snapshot.updatedAt === "string" ? snapshot.updatedAt : null };
	}

	/** Deletes every closed container of a workspace for good. */
	async purgeClosed(workspaceId: string): Promise<number> {
		const closed = await this.listClosed(workspaceId);
		for (const row of closed) await this.remove(row, { force: true, outputs: "delete" });
		return closed.length;
	}

	/**
	 * Deletes for good the closed projects whose workspace keeps them for fewer days than they have been closed
	 * (`closedProjectRetentionDays`; null keeps them). Only where the runner is online, so their files go with them;
	 * a workspace whose runner is away is caught up on a later sweep. Returns how many were deleted.
	 */
	async sweepRetention(now = new Date()): Promise<number> {
		const { db, links } = this.deps;
		await this.warnRetention(now);
		const due = await db
			.select({ c: container, days: workspace.closedProjectRetentionDays, runnerId: workspace.runnerId })
			.from(container)
			.innerJoin(workspace, eq(workspace.id, container.workspaceId))
			.where(
				and(
					isNotNull(workspace.closedProjectRetentionDays),
					eq(workspace.status, "ready"),
					isNull(container.deletedAt),
					isNotNull(container.closedAt),
					sql`${container.closedAt} <= ${now.toISOString()}::timestamptz - make_interval(days => ${workspace.closedProjectRetentionDays})`,
				),
			);
		let deleted = 0;
		for (const { c, runnerId } of due) {
			if (!runnerId || !links.isOnline(runnerId)) continue;
			try {
				await this.remove(c, { force: true, outputs: "delete", wait: true });
				deleted++;
			} catch (err) {
				console.error(JSON.stringify({ tag: "closed_retention_delete_failed", containerId: c.id, error: String(err) }));
			}
		}
		return deleted;
	}

	/**
	 * Whoever started a closed project hears a day ahead that it is about to be deleted, once for each time it was
	 * closed. A project that is overdue already (a retention just shortened) gets no notice: it goes on this sweep.
	 */
	private async warnRetention(now: Date): Promise<void> {
		const { db } = this.deps;
		const soon = await db
			.select({ c: container })
			.from(container)
			.innerJoin(workspace, eq(workspace.id, container.workspaceId))
			.where(
				and(
					isNotNull(workspace.closedProjectRetentionDays),
					eq(workspace.status, "ready"),
					isNull(container.deletedAt),
					isNotNull(container.closedAt),
					sql`${container.closedAt} > ${now.toISOString()}::timestamptz - make_interval(days => ${workspace.closedProjectRetentionDays})`,
					sql`${container.closedAt} <= ${now.toISOString()}::timestamptz - make_interval(days => ${workspace.closedProjectRetentionDays} - 1)`,
				),
			);
		for (const { c } of soon) {
			const subject = subjects.retention(c.id);
			const [told] = await db.select({ id: notification.id }).from(notification).where(and(eq(notification.subject, subject), gte(notification.createdAt, c.closedAt!))).limit(1);
			const who = c.startedBy ?? c.createdBy;
			if (told || !who) continue;
			await notify(this.deps, { userId: who, workspaceId: c.workspaceId, kind: "needs_input", title: `“${c.title}” will be deleted within a day`, body: "It was closed and this workspace deletes closed projects after a set time. Reopen it to keep it.", href: await this.href(c), subject });
		}
	}

	/** Brings a closed container back: its directory and its worktrees (from their branches). */
	async reopen(row: ContainerRow, actor: UserRef): Promise<ContainerRow> {
		const { db, links } = this.deps;
		if (!row.closedAt) return row;
		// From an old chat, never set up: its next message makes its directory.
		await settle(this.deps, subjects.retention(row.id));
		if (row.convertedAt) return this.set(row.id, { closedAt: null });
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		const rows = await this.reposOf(row.id);
		// While it was closed, another project may have taken one of its branches: git checks a branch out in one place only.
		for (const { link, repo: r } of rows) {
			if (link.mode !== "worktree") continue;
			const other = await this.branchHolder(ws.id, r.id, link.branch, row.id);
			if (other) throw new RequestError(409, "branch_in_use", `“${other.title}” works on ${link.branch} of ${r.fullName} now. A branch can be checked out in one project only: close that project first, then reopen this one.`);
		}
		// Its direct checkouts are its own again, unless another project holds one now.
		for (const { link, repo: r } of rows) {
			if (link.mode !== "direct" || (await this.claimDirect(ws.id, r.id, row.id))) continue;
			const holder = await this.directHolder(ws.id, r.id);
			throw new RequestError(409, "repo_held_direct", `${r.slug} is checked out directly by “${holder?.title ?? "another project"}”. Close that project first, or wait.`);
		}
		for (const { repo: r } of rows) await this.deps.repos.sync(ws, r, actor.id);
		await links.call(runnerId, "container.reopen", { workspaceId: ws.id, slug: row.slug, repos: rows.map(({ link, repo: r }) => ({ slug: r.slug, mode: link.mode, branch: link.branch, base: link.base })) }, { timeoutMs: 15 * 60_000 });
		for (const { link, repo: r } of rows) {
			if (!link.stats?.removed) continue;
			const { removed: _gone, ...stats } = link.stats;
			await db.update(containerRepo).set({ stats }).where(and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, r.id), eq(containerRepo.dir, link.dir)));
		}
		const next = await this.set(row.id, { closedAt: null });
		await this.refresh(next).catch(() => {});
		return next;
	}

	/**
	 * Deletes a container: its box, worktrees and directory go; its chat and the chat-log block stay. Refuses when
	 * work would be lost, unless forced. What can refuse it is checked at once; then the project is marked deleting
	 * (`deletingAt`: off-limits, shown as such, its sub-projects a level up) and the call returns, while its agent,
	 * apps, box and files go in the background (`finishRemove`), which a slow computer can take minutes over. It is
	 * deleted (`deletedAt`) once they are. `wait`: resolve only then (the retention sweep, tests).
	 */
	async remove(row: ContainerRow, options: { force: boolean; outputs?: "merge" | "delete"; actorId?: string | null; wait?: boolean }): Promise<void> {
		const { db, links } = this.deps;
		// Asked again while it is being deleted: it already is.
		if (row.deletingAt) {
			if (options.wait) await this.removals.get(row.id);
			return;
		}
		const ws = await this.workspaceOf(row);
		// As for closing: unmerged monitors are merged or deleted by choice, never dropped silently (409 `unmerged_outputs`).
		await this.deps.monitors.drafts.requireChoice(row, options.actorId ?? null, options.outputs);
		const online = !!ws.runnerId && links.isOnline(ws.runnerId);

		// A closed project has no worktrees left to lose anything from.
		if (online && row.status !== "creating" && !options.force && !row.closedAt) {
			await this.refresh(row).catch(() => {});
			const fresh = await this.reposOf(row.id);
			const losing = fresh.filter(({ link }) => link.mode === "worktree" && link.stats && (link.stats.dirty > 0 || link.stats.unpushed > 0) && link.prState !== "merged");
			if (losing.length) throw new RequestError(409, "unpushed_changes", `${losing.map((l) => l.repo.slug).join(", ")} ${losing.length === 1 ? "has" : "have"} changes that are not on GitHub. Push them, or delete anyway.`);
		}
		if (!online && !options.force) throw new RequestError(409, "runner_offline", "The computer is offline, so the project's files cannot be removed. Delete anyway to remove it from Yard.");

		await this.deps.monitors.drafts.settle(row, options.actorId ?? null, options.outputs, "delete");
		// Its sub-projects are not deleted with it: they move up to its parent, in the same transaction as the mark.
		let lifted: string[] = [];
		const [marked] = await db.transaction(async (tx) => {
			const done = await tx.update(container).set({ deletingAt: new Date(), agentState: "idle", parentId: null }).where(and(eq(container.id, row.id), isNull(container.deletingAt), isNull(container.deletedAt))).returning();
			if (done.length) lifted = await liftChildren(tx as unknown as typeof db, row);
			return done;
		});
		for (const id of lifted) {
			await this.followItem(id);
			const child = await this.byId(id);
			if (child) this.announce(child);
		}
		// Someone else started deleting it a moment ago.
		if (!marked) return;
		await this.followItem(marked.id);
		this.announce(marked);
		const job = this.finishInBackground(marked);
		if (options.wait) await job;
	}

	/** Runs the background half of a delete once per project in this process; its failure is logged and left to `sweepDeleting`. */
	private finishInBackground(row: ContainerRow): Promise<void> {
		const running = this.removals.get(row.id);
		if (running) return running;
		const job = this.finishRemove(row)
			.catch((err) => console.error(JSON.stringify({ tag: "container_delete_failed", containerId: row.id, error: String(err instanceof Error ? err.message : err) })))
			.finally(() => this.removals.delete(row.id));
		this.removals.set(row.id, job);
		return job;
	}

	/** The project's files and runtime are being removed in this process: resolves once it is deleted (tests). */
	async removed(id: string): Promise<void> {
		await this.removals.get(id);
	}

	/**
	 * The slow half of a delete, on a project marked deleting: its chats stop, what hangs on it lets go (apps, the
	 * merge queue, published ports), the runner removes its box, worktrees and directory, and the row is deleted.
	 */
	private async finishRemove(row: ContainerRow): Promise<void> {
		const { db, links, rooms, chats } = this.deps;
		const ws = await this.workspaceOf(row);
		const online = !!ws.runnerId && links.isOnline(ws.runnerId);
		const rows = await this.reposOf(row.id);
		for (const chatRow of await chats.ofContainer(row.id)) await chats.close(chatRow.id).catch((err) => console.error(JSON.stringify({ tag: "container_delete_chat_failed", containerId: row.id, error: String(err) })));
		for (const hook of this.deps.containerRemoving) await hook(row).catch((err) => console.error(JSON.stringify({ tag: "container_delete_hook_failed", containerId: row.id, error: String(err) })));
		if (online && !row.convertedAt) {
			const runnerId = ws.runnerId!;
			// Discarding the project gives its spec block the draft back, with what the spec says now.
			await this.returnSpec(row, ws, runnerId, true);
			await links
				.call(runnerId, "container.remove", { workspaceId: ws.id, slug: row.slug, repos: rows.map(({ link, repo: r }) => ({ slug: r.slug, branch: link.branch, deleteBranch: link.mode === "worktree" && ws.deleteWorktreesWhenDone })) }, { timeoutMs: 5 * 60_000 })
				.catch((err) => console.error(JSON.stringify({ tag: "container_remove_failed", containerId: row.id, error: String(err) })));
			if (row.blockId) await rooms.edit(docIds.workspace(ws.id), runnerId, (doc) => deleteBlocks(doc, [row.blockId!])).catch(() => {});
		}
		await this.releaseDirect(row.id);
		rooms.drop(docIds.container(ws.id, row.slug));
		// A sub-project made while it was being deleted (it cannot be, but a race) moves up too.
		const [gone] = await db.transaction(async (tx) => {
			await liftChildren(tx as unknown as typeof db, row);
			return tx.update(container).set({ deletedAt: new Date(), agentState: "idle" }).where(and(eq(container.id, row.id), isNull(container.deletedAt))).returning();
		});
		if (gone) this.announce(gone, true);
		// Its item goes to the trash with it (a task's item stays: the task is the one of record).
		await this.followItem(row.id);
		await this.settleAsks(row.id);
	}

	/**
	 * Finishes the deletes whose background half was cut short (the API restarted, the call failed): projects marked
	 * deleting for longer than `staleMs` that this process is not removing now. Only where the runner is online, so
	 * the files go with them. Returns how many were finished.
	 */
	async sweepDeleting(now = new Date(), staleMs = 10 * 60_000): Promise<number> {
		const { db, links } = this.deps;
		const due = await db
			.select({ c: container, runnerId: workspace.runnerId })
			.from(container)
			.innerJoin(workspace, eq(workspace.id, container.workspaceId))
			.where(and(isNotNull(container.deletingAt), isNull(container.deletedAt), sql`${container.deletingAt} <= ${new Date(now.getTime() - staleMs).toISOString()}::timestamptz`));
		let finished = 0;
		for (const { c, runnerId } of due) {
			if (this.removals.has(c.id) || (runnerId && !links.isOnline(runnerId))) continue;
			await this.finishInBackground(c);
			if (!(await this.byId(c.id))) finished++;
		}
		return finished;
	}

	/**
	 * Copies a project's current spec into the spec block it was made from (`specBlockId` on the tab `sourceSheetId`).
	 * `release`: the block is a draft of its own again (the project is being deleted); otherwise it keeps mirroring
	 * the project and only has the text to show while the project is closed. Never fails the caller.
	 */
	private async returnSpec(row: ContainerRow, ws: WorkspaceRow, runnerId: string, release: boolean): Promise<void> {
		if (!row.specBlockId) return;
		const { rooms } = this.deps;
		try {
			// A closed project's document is in the archive: the block already has the text from when it was closed.
			const spec = row.closedAt ? null : await rooms.read(docIds.container(ws.id, row.slug), runnerId, (doc) => fragmentToMarkdown(doc.getXmlFragment(SPEC_FRAGMENT))).catch(() => null);
			await rooms.edit(docIds.sheet(ws.id, row.sourceSheetId), runnerId, (doc) => {
				const block = getBlock(doc, row.specBlockId!);
				if (block?.type !== "spec" || block.containerId !== row.id) return;
				if (spec !== null && spec.trim()) applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(block.id)), spec, "api");
				const title = spec?.trim() ? specSummary(spec).title || block.title : block.title;
				updateBlock(doc, block.id, (release ? { title, containerId: undefined, slug: undefined } : { title }) as Parameters<typeof updateBlock>[2]);
			});
		} catch (err) {
			console.error(JSON.stringify({ tag: "spec_return_failed", containerId: row.id, error: String(err instanceof Error ? err.message : err) }));
		}
	}

	/** What the chat-log blocks on a workspace canvas show, including for containers that were deleted. */
	async chatLogs(workspaceId: string): Promise<{ containerId: string; chatId: string; title: string; deleted: boolean; messages: number; last: { role: string; text: string }[] }[]> {
		const { db } = this.deps;
		const all = await db.select({ c: container, chatId: chat.id }).from(container).innerJoin(chat, eq(chat.containerId, container.id)).where(eq(container.workspaceId, workspaceId)).orderBy(asc(chat.createdAt), asc(chat.id));
		// A chat-log block shows the project's first chat: the one its spec was written in.
		const seen = new Set<string>();
		const rows = all.filter(({ c }) => !seen.has(c.id) && !!seen.add(c.id));
		const out = [];
		for (const { c, chatId } of rows) {
			const [n] = await db.select({ n: count() }).from(chatMessage).where(eq(chatMessage.chatId, chatId));
			const { messages } = await this.deps.chats.messages(chatId);
			out.push({
				containerId: c.id,
				chatId,
				title: c.title,
				deleted: !!c.deletedAt,
				messages: n?.n ?? 0,
				last: messages.slice(-3).map((m) => ({ role: m.role === "user" ? (m.author?.name ?? "Someone") : m.role === "agent" ? "Agent" : "Yard", text: m.text.replace(/\s+/g, " ").slice(0, 160) })),
			});
		}
		return out;
	}
}
