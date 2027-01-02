import { criterionKey, RequestError } from "@yard/shared";
import { addBlock, Block, keepsDocs, DEFAULT_HEIGHT, DEFAULT_WIDTH, pageBlockIds, pageFragment, placeInDoc, readDocs, docIds, emptySpot, readBlocks } from "@yard/shared/canvas";
import { type ChatGitEvent, type ContainerReport, type UnmanagedWorktree } from "@yard/shared/contract";
import { and, eq } from "drizzle-orm";
import type * as Y from "yjs";
import { containerRepo, repo, workspaceRepo } from "../../db/schema/index.ts";
import { followUpEntries } from "../feedback-inbox.ts";
import { provisionInput } from "../workspaces.ts";
import type { WorkspaceRow } from "../workspace-scope.ts";
import { type ContainerRow, sameProgress, canonical } from "./helpers.ts";
import { ContainersPulls } from "./pulls.ts";

/** Measuring a project: its branches and checkouts as the runner sees them, its criteria, progress and report. */
export abstract class ContainersMeasure extends ContainersPulls {
	/** The project's own verification depth (null: the workspace's), told to its agent from its next turn. */
	setVerificationDepth(row: ContainerRow, depth: ContainerRow["verificationDepth"]): Promise<ContainerRow> {
		return this.set(row.id, { verificationDepth: depth });
	}

	/**
	 * Gives the project's box limits of its own (each null field: the workspace's). The runner hears it at once and
	 * restarts that box with them, so it has to be online.
	 */
	async setLimits(row: ContainerRow, limits: { cpus: number | null; memoryMb: number | null; shmMb: number | null }): Promise<ContainerRow> {
		if (row.limitCpus === limits.cpus && row.limitMemoryMb === limits.memoryMb && row.shmMb === limits.shmMb) return row;
		const ws = await this.workspaceOf(row);
		if (ws.status !== "ready" || !ws.runnerId || !this.deps.links.isOnline(ws.runnerId)) throw new RequestError(409, "runner_offline", "The computer is offline, so this cannot be changed right now.");
		const next = await this.set(row.id, { limitCpus: limits.cpus, limitMemoryMb: limits.memoryMb, shmMb: limits.shmMb });
		await this.deps.links.call(ws.runnerId, "workspace.provision", await provisionInput(this.deps.db, ws), { timeoutMs: 180_000 });
		this.announce(next);
		return next;
	}

	/**
	 * Marks a Done project ready to merge, or puts it back among the projects to review. Only finished work can be: a
	 * project still being worked on, or one whose agent asks something, is refused.
	 */
	async setReadyToMerge(row: ContainerRow, ready: boolean): Promise<ContainerRow> {
		if (!ready) return row.readyToMergeAt ? this.set(row.id, { readyToMergeAt: null }) : row;
		if (row.readyToMergeAt) return row;
		if (row.closedAt) throw new RequestError(409, "container_closed", "This project is closed. Reopen it first.");
		if (row.status !== "done" || row.agentState === "running" || row.agentState === "awaiting_input") throw new RequestError(409, "not_done", "Only a Done project can be marked ready to merge.");
		return this.set(row.id, { readyToMergeAt: new Date() });
	}

	async rename(row: ContainerRow, title: string): Promise<ContainerRow> {
		const next = await this.set(row.id, { title });
		await this.syncBlock(next);
		return next;
	}

	// ---- measured state ----------------------------------------------------------------

	/**
	 * Asks the runner for branch state and reads the spec's checklist; stores both on the rows. A project is measured
	 * by one refresh at a time, in the order asked: two that overlapped could otherwise store the older measure last
	 * (a merge read as half done just before its commit, kept after it), and nothing would read it again.
	 */
	override refresh(row: ContainerRow): Promise<ContainerRow> {
		const before = this.measures.get(row.id);
		// One that waited reads the row again: the refresh before it changed it.
		const run = (before ?? Promise.resolve()).then(async () => this.measure(before ? ((await this.byId(row.id)) ?? row) : row));
		const kept = run.catch(() => {});
		this.measures.set(row.id, kept);
		void kept.then(() => {
			if (this.measures.get(row.id) === kept) this.measures.delete(row.id);
		});
		return run;
	}

	private async measure(row: ContainerRow): Promise<ContainerRow> {
		const { db, links } = this.deps;
		const ws = await this.workspaceOf(row);
		// A workspace in error (its runner does not have it, say) has nothing to measure; asking would only fail again.
		// Nor has a project from an old chat, which has no directory yet.
		if (row.convertedAt || !ws.runnerId || !links.isOnline(ws.runnerId) || row.status === "creating" || ws.status === "error") return row;
		const scan = row.closedAt ? null : await this.adoptWorktrees(row, ws, ws.runnerId);
		const adopted = scan?.changed ?? false;
		// Null when the runner could not say: what was found before stays.
		const unmanaged = scan?.unmanaged ?? row.unmanagedWorktrees ?? [];
		const unmanagedChanged = canonical(unmanaged) !== canonical(row.unmanagedWorktrees ?? []);
		if (unmanagedChanged && unmanaged.length) console.warn(JSON.stringify({ tag: "worktree_unmanaged", containerId: row.id, worktrees: unmanaged.map((w) => `${w.repo}:${w.path}@${w.branch ?? "detached"}`) }));
		const rows = await this.reposOf(row.id);
		const status = await links.call(ws.runnerId, "container.status", { workspaceId: ws.id, slug: row.slug, repos: rows.filter((r) => r.link.mode === "worktree" || r.link.mode === "direct").map((r) => ({ slug: r.repo.slug, base: r.link.base })) }, { timeoutMs: 60_000 });
		let additions = 0;
		let deletions = 0;
		let filesChanged = 0;
		const pushes: ChatGitEvent[] = [];
		for (const s of status.repos) {
			const match = rows.find((r) => r.repo.slug === s.slug);
			if (!match) continue;
			additions += s.additions;
			deletions += s.deletions;
			filesChanged += s.files;
			// Everything on GitHub now that was not before: a push, from here, by the agent or in a terminal. Nothing is
			// said on the first measure (nothing to compare with).
			const old = match.link.stats;
			if (old && !old.removed && s.pushed && s.unpushed === 0 && s.commits > 0 && (!old.pushed || old.unpushed > 0)) {
				const key = `${row.id}:${match.repo.id}`;
				const hint = this.pushers.get(key);
				this.pushers.delete(key);
				const by = hint && Date.now() - hint.at < 2 * 60_000 ? hint.name : null;
				pushes.push({ kind: "pushed", repo: match.repo.slug, branch: match.link.branch, commits: old.pushed ? old.unpushed : s.commits, by, onGitHub: false });
			}
			await db
				.update(containerRepo)
				.set({ stats: { head: s.head, additions: s.additions, deletions: s.deletions, files: s.files, commits: s.commits, dirty: s.dirty, pushed: s.pushed, unpushed: s.unpushed, aheadBase: s.aheadBase, behindBase: s.behindBase, upstreamBehind: s.upstreamBehind, operation: s.operation, conflicted: s.conflicted.slice(0, 200) } })
				.where(eq(containerRepo.id, match.link.id));
		}
		// Follow-ups move with what they follow, once this measure has its head.
		void this.syncFollowUps(row).catch((err) => console.warn(JSON.stringify({ tag: "follow_up_sync_failed", containerId: row.id, error: String(err instanceof Error ? err.message : err) })));
		// Sub-projects made from this project's branch move with it too.
		void this.syncChildren(row).catch((err) => console.warn(JSON.stringify({ tag: "child_sync_failed", containerId: row.id, error: String(err instanceof Error ? err.message : err) })));
		for (const event of pushes) await this.gitEvent(row, event);
		const criteria = await this.readCriteria(row, ws.id, ws.runnerId);
		await this.attachBlocks(row.id, criteria);
		// What the git actions show (behind the base, a merge half done) has no column of its own to compare: the stored measure is.
		const gitState = (list: { link: { stats: unknown } }[]) => canonical(list.map((r) => r.link.stats));
		// "Accept as is" was about the criteria as they were: once they change, it no longer holds.
		const criteriaChanged = criteria.done !== row.criteriaDone || criteria.total !== row.criteriaTotal || canonical(criteria.open) !== canonical(row.criteriaOpen);
		// A skip goes once its criterion is ticked or gone from the spec. Read fresh: a skip made since `row` was read stays.
		const skippedNow = ((await this.byId(row.id)) ?? row).criteriaSkipped;
		const skippedKept = skippedNow.filter((item) => criteria.skippedKeys.has(criterionKey(item.text)));
		const skipsChanged = skippedKept.length !== skippedNow.length;
		// The progress file as it is now: a `container.progress` event that was missed (a reconnect) is made up for here.
		const progress = status.progress === undefined || sameProgress(status.progress, row.progress) ? undefined : status.progress;
		// The report file, made up for the same way. A closed project's files are gone, not its report.
		const report = status.report === undefined || row.closedAt || status.report === (row.report ?? null) ? undefined : status.report;
		// By content: a jsonb column hands keys back in its own order, and a read that always "changed" announces itself for ever.
		const breakdownChanged = canonical(criteria.breakdown) !== canonical(row.criteriaBreakdown ?? null);
		const changed = unmanagedChanged || additions !== row.additions || deletions !== row.deletions || filesChanged !== row.filesChanged || criteriaChanged || breakdownChanged || skipsChanged || progress !== undefined || report !== undefined || gitState(rows) !== gitState(await this.reposOf(row.id));
		// Nothing new: nothing is written, so nobody is told. Every read measures; a write here would announce the item,
		// whose readers would read again, for ever.
		const next = !changed ? ((await this.byId(row.id)) ?? row) : await this.set(row.id, { additions, deletions, filesChanged, criteriaDone: criteria.done, criteriaTotal: criteria.total, criteriaOpen: criteria.open, criteriaBreakdown: criteria.breakdown, ...(skipsChanged ? { criteriaSkipped: skippedKept } : {}), ...(criteriaChanged ? { criteriaAcceptedAt: null } : {}), ...(progress !== undefined ? { progress } : {}), ...(report !== undefined ? { report, reportAt: report === null ? null : new Date() } : {}), ...(unmanagedChanged ? { unmanagedWorktrees: unmanaged } : {}) }, { quiet: true });
		if (progress !== undefined) this.publishProgress(next);
		if (report !== undefined) this.reportChanged(row, next);
		if (changed || adopted) this.announce(next);
		// The pull requests say which criteria are open, and are drafts until none are.
		if (criteriaChanged && rows.some(({ link }) => link.prState === "open" && link.prNumber)) this.syncCriteriaPullsSoon(next);
		return next;
	}

	/**
	 * Checkouts made in the project without Yard (an agent's own `git worktree add`) become the project's: a
	 * repository of the workspace checked out at `<slug>/<repo>` with no row gets one, and a read-only row whose
	 * checkout is now on a branch becomes a worktree on it. `changed` when a row changed. Any other checkout of a
	 * workspace repository in the project's directory (beside the project's own, or deeper) is `unmanaged`: listed on
	 * the project so its work is not missed. Null when the runner could not be asked.
	 */
	private async adoptWorktrees(row: ContainerRow, ws: WorkspaceRow, runnerId: string): Promise<{ changed: boolean; unmanaged: UnmanagedWorktree[] } | null> {
		const { db, links } = this.deps;
		const found = await links.call(runnerId, "container.worktrees", { workspaceId: ws.id, slug: row.slug }, { timeoutMs: 60_000 }).catch((err) => {
			// A runner from before the scan cannot say: said once per runner, so an outdated one is noticed.
			const code = err instanceof RequestError ? err.code : "error";
			if (code === "unknown_method" && !this.scanUnsupported.has(runnerId)) {
				this.scanUnsupported.add(runnerId);
				console.warn(JSON.stringify({ tag: "worktree_scan_unsupported", runnerId, note: "update this runner: checkouts made in a project without Yard are not picked up until then" }));
			} else if (code === "workspace_not_provisioned") {
				// Said once per workspace and runner, not on every refresh: the workspace itself is marked (lib/workspaces.ts).
				const key = `${runnerId}:${ws.id}`;
				if (!this.missingOnRunner.has(key)) {
					this.missingOnRunner.add(key);
					console.error(JSON.stringify({ tag: "workspace_missing_on_runner", workspaceId: ws.id, runnerId, containerId: row.id }));
				}
			} else if (code !== "unknown_method") console.warn(JSON.stringify({ tag: "worktree_scan_failed", containerId: row.id, error: String(err instanceof Error ? err.message : err) }));
			return null;
		});
		if (!found) return null;
		if (!found.worktrees.length) return { changed: false, unmanaged: [] };
		const mounted = await db.select({ repo, branch: workspaceRepo.branch, readOnly: workspaceRepo.readOnly }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, ws.id));
		const existing = await this.reposOf(row.id);
		// The project's own checkouts, a follow-up's under its own directory name included.
		const own = new Set(existing.map((e) => e.repo.slug));
		const unmanaged = found.worktrees
			.filter((tree) => tree.dir !== tree.repo && !own.has(tree.dir))
			.map((tree) => ({ repo: tree.repo, path: tree.dir, branch: tree.branch }))
			.sort((a, b) => a.path.localeCompare(b.path));
		let changed = false;
		for (const tree of found.worktrees) {
			if (tree.dir !== tree.repo) continue;
			const m = mounted.find((x) => x.repo.slug === tree.repo);
			if (!m) continue;
			// A read-only repository's checkout made by hand stays the agent's own: never adopted as the project's worktree.
			if (m.readOnly && tree.branch) {
				const key = `${row.id}:${m.repo.id}`;
				if (!this.adoptRefused.has(key)) {
					this.adoptRefused.add(key);
					console.warn(JSON.stringify({ tag: "worktree_adopt_refused_read_only", containerId: row.id, repo: tree.repo }));
				}
				continue;
			}
			const from = m.branch ?? m.repo.defaultBranch;
			const have = existing.find((e) => e.repo.id === m.repo.id);
			if (!have) {
				await db.insert(containerRepo).values({ containerId: row.id, repoId: m.repo.id, mode: tree.branch ? "worktree" : "readonly", branch: tree.branch ?? from, base: `origin/${from}` }).onConflictDoNothing();
			} else if (have.link.mode === "readonly" && tree.branch) {
				await db.update(containerRepo).set({ mode: "worktree", branch: tree.branch }).where(and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, m.repo.id)));
			} else continue;
			changed = true;
			console.log(JSON.stringify({ tag: "worktree_adopted", containerId: row.id, repo: tree.repo, branch: tree.branch }));
			this.deps.broker.publish(`ws:${ws.id}`, "git.changed", { workspaceId: ws.id, container: row.slug, repo: tree.repo });
		}
		return { changed, unmanaged };
	}

	protected publishProgress(row: ContainerRow): void {
		this.deps.broker.publish(`ws:${row.workspaceId}`, "container.progress", { workspaceId: row.workspaceId, containerId: row.id, progress: row.progress ?? null });
	}

	/** A report written or removed: everyone's cards read it again, and a first one goes up large beside the project (`placeReport`). */
	protected reportChanged(before: ContainerRow, row: ContainerRow): void {
		this.publishReport(row);
		if (before.report || !row.report) return;
		void this.placeReport(row).catch((err) => console.error(JSON.stringify({ tag: "report_block_failed", containerId: row.id, error: String(err instanceof Error ? err.message : err) })));
	}

	private publishReport(row: ContainerRow): void {
		this.deps.broker.publish(`ws:${row.workspaceId}`, "container.report", { workspaceId: row.workspaceId, containerId: row.id, container: row.slug, reportAt: row.report ? (row.reportAt?.toISOString() ?? null) : null });
	}

	/** The project's report, as the agent wrote it. Read from the project's row: a closed project still has it. */
	async report(row: ContainerRow): Promise<ContainerReport> {
		if (!row.report) throw new RequestError(404, "report_not_found", "This project has no report yet. The agent writes one when the work is done.");
		return { text: row.report, updatedAt: (row.reportAt ?? row.createdAt).toISOString(), followUps: await followUpEntries(this.deps, row) };
	}

	/** Refreshes soon, once, however many changes arrive in the meantime. */
	protected refreshSoon(containerId: string): void {
		if (this.refreshing.has(containerId)) return;
		this.refreshing.set(
			containerId,
			setTimeout(() => {
				this.refreshing.delete(containerId);
				// Best effort: the runner or the database may be gone by now (shutdown).
				void this.byId(containerId)
					.then((row) => (row ? this.refresh(row) : null))
					.catch(() => {});
			}, 1500),
		);
	}

	/** Drops links whose copy is no longer on the project's canvas. */
	protected async pruneLinks(workspaceId: string, slug: string, runnerId: string): Promise<void> {
		const row = await this.bySlug(workspaceId, slug);
		// While it is being created the runner is still copying the linked blocks in.
		if (!row || row.closedAt || row.status === "creating" || !row.links.length) return;
		const present = await this.deps.rooms.read(docIds.container(workspaceId, slug), runnerId, (doc) => new Set(readBlocks(doc).map((b) => b.origin ?? b.id)));
		const kept = row.links.filter((id) => present.has(id));
		if (kept.length !== row.links.length) await this.set(row.id, { links: kept });
	}

	/**
	 * Puts a report block in the document the project came from (`sourceSheetId`: a tab of docs kept apart, or the workspace's own) and
	 * on the project's own canvas. The block holds only the project: it reads the report from the API, so a later report
	 * shows in the same block. Once per document: one that already has one for this project keeps it. There it goes
	 * beside the project's block (its spec block, its chat log) or a block it was made from, or, in a document with
	 * docs, in the first doc that places the spec block or a block it links; a document with neither gets none (a block
	 * dropped in an empty spot would only pile up).
	 */
	async placeReport(row: ContainerRow): Promise<string[]> {
		const { rooms } = this.deps;
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		const W = DEFAULT_WIDTH.report;
		const H = DEFAULT_HEIGHT.report ?? 560;
		/** `beside`: the block it goes next to; `source`: in the document it came from, where a report with no place there is left out. */
		const place = (doc: Y.Doc, beside: Block | undefined, source: boolean): string | null => {
			const blocks = readBlocks(doc);
			if (blocks.some((b) => b.type === "report" && b.containerId === row.id)) return null;
			const near = [row.specBlockId, ...row.links].filter((b): b is string => !!b);
			const target = keepsDocs(doc) ? readDocs(doc).find((meta) => pageBlockIds(pageFragment(doc, meta.id)).some((b) => near.includes(b))) : undefined;
			if (source && !beside && !target) return null;
			const spot = beside ? { x: beside.x + beside.w + 24, y: beside.y } : null;
			const free = spot && !blocks.some((b) => !b.parent && b.x < spot.x + W && b.x + b.w > spot.x && b.y < spot.y + H && b.y + (b.h ?? 120) > spot.y);
			const at = spot && free ? spot : emptySpot(blocks, W, H);
			const id = addBlock(doc, { type: "report", x: at.x, y: at.y, w: W, h: H, containerId: row.id, slug: row.slug, title: row.title, by: "Agent" }).id;
			if (target) placeInDoc(doc, target.id, [id], "end");
			return id;
		};
		const added: string[] = [];
		const from = await rooms.edit(docIds.sheet(ws.id, row.sourceSheetId), runnerId, (doc) => {
			const blocks = readBlocks(doc);
			// Beside the project's own block, else a block it was made from.
			const beside = blocks.find((b) => (row.blockId && b.id === row.blockId) || (row.specBlockId && b.id === row.specBlockId) || (b.type === "chatlog" && b.containerId === row.id)) ?? blocks.find((b) => !b.parent && row.links.includes(b.id));
			return place(doc, beside, true);
		});
		if (from) added.push(from);
		const own = await rooms.edit(docIds.container(ws.id, row.slug), runnerId, (doc) => place(doc, undefined, false));
		if (own) added.push(own);
		return added;
	}
}
