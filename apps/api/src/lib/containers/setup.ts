import type { SetupFailureDetail } from "@yard/shared/contract";
import { containerBranch, mainWorktreeSlug, progressFinished, RequestError, titleFromInstructions } from "@yard/shared";
import type { ProjectPlan } from "@yard/shared/protocol";
import { docHome, docsPlace, sheetPlace } from "../sheets.ts";
import { docIds, SPEC_FRAGMENT, specLinks, specSummary, updateBlock } from "@yard/shared/canvas";
import { type AgentChoice } from "@yard/shared/contract";
import { fragmentToMarkdown, sameMarkdown } from "@yard/shared/doc";
import { byTab, givenOfSheet } from "../chat/context.ts";
import { workspaceHost } from "../chat/context-host.ts";
import { entitiesOfBody, placeFieldsOf } from "../chat/entities/of-body.ts";
import { trackGiven } from "../container-attachments.ts";
import { projectContextOf } from "../project-plan.ts";
import { resolveContext } from "@yard/shared/entity";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import type { z } from "zod";
import { CreateContainerBody } from "@yard/shared/contract";
import { syncLinks } from "../links.ts";
import { adoptContainer } from "../items/sync.ts";
import { container, containerRepo, repo, user, workspaceRepo, workspaceRunner } from "../../db/schema/index.ts";
import { readOnlyError } from "../repos.ts";
import type { TurnMode } from "../../db/schema/index.ts";
import { getPull } from "../github/pulls.ts";
import { buildNamePrompt, canName, isSlugBranch, namedBranch, suggestName, uniqueBranch, type NameInput } from "../naming.ts";
import { markStartedFrom } from "../feedback-inbox.ts";
import { decideRunsOn, runsOnFor } from "../runs-on.ts";
import { checkParent } from "../sub-projects.ts";
import type { WorkspaceRow } from "../workspace-scope.ts";
import { type ContainerRow, type UserRef, assertTransition, checkedOutBranch, openCriteriaMessage, setupErrorText, storedDetail } from "./helpers.ts";
import { ContainersCriteria } from "./criteria.ts";

/** Creating a project and setting it up: its branches and worktrees, its name, starting and stopping its agent. */
export abstract class ContainersSetup extends ContainersCriteria {
	// ---- creating ----------------------------------------------------------------------

	async create(ws: WorkspaceRow, creator: UserRef, body: z.infer<typeof CreateContainerBody>, opts: { /** spec.md starts as the instructions, the draft people see before the project starts (`yard project create`). */ instructionsAsSpec?: boolean; /** The caller made each `base` on GitHub itself just now (a goal's base branches): not checked again. */ basesMade?: boolean; /** Asked from a box (`yard project create`, `yard goal project add`): GitHub is read with the installation's token only, never the person's (`repos.boxReadToken`). */ fromBox?: boolean; /** The item whose work starts: it takes the container, so none is made for it and no number is used up. */ itemId?: string } = {}): Promise<ContainerRow> {
		const { db, rooms, chats, agents } = this.deps;
		const runnerId = this.runnerOf(ws);
		const start = body.start !== false;
		// Fail now, not after the container exists, when nobody could write the spec. A project that is not started
		// needs no agent yet: whoever starts it is asked then.
		if (start) await agents.resolve(creator.id, body, await agents.defaultsFor(ws));

		const mounted = await db.select({ repo, status: workspaceRepo.status, error: workspaceRepo.error, branch: workspaceRepo.branch, readOnly: workspaceRepo.readOnly }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, ws.id));
		type Chosen = { repoId: string; mode: "worktree" | "readonly" | "direct"; row: (typeof mounted)[number]["repo"]; from: string; pull?: Awaited<ReturnType<typeof getPull>>; branch?: string };
		// "Checkout": the project's own choice, else the workspace's. It is kept on the project, so a later change of the setting leaves it as it is.
		const checkoutMode = body.checkoutMode ?? ws.checkoutMode;
		const directBranch = body.directBranch ?? "workspace";
		const chosen: Chosen[] = [];
		for (const r of body.repos) {
			const found = mounted.find((m) => m.repo.id === r.repoId);
			if (!found) throw new RequestError(404, "repo_not_found", "That repository is not mounted in this workspace.");
			if (found.status === "error") throw new RequestError(409, "repo_not_ready", `${found.repo.fullName} could not be cloned${found.error ? `: ${found.error}` : ""}. Fetch it again in Settings → Repositories.`);
			if (found.status !== "ready") throw new RequestError(409, "repo_not_ready", `${found.repo.fullName} is still being cloned. It can be chosen once the clone has finished (Settings → Repositories shows how far it is).`);
			// A project starts from the branch the workspace reads the repository at (or the one asked for), and its pull
			// request goes back to it. One made from a pull request works on that pull request's own branch.
			// A read-only repository is only ever checked out for reading.
			const mode = found.readOnly ? ("readonly" as const) : r.mode;
			const pull = r.pull ? await this.pullToWorkOn(ws, creator, found.repo, found.branch ?? found.repo.defaultBranch, r.pull, mode, opts.fromBox) : undefined;
			const workspaceBranch = found.branch ?? found.repo.defaultBranch;
			// A read-only checkout of another branch: only read, so any branch on `origin` will do (the workspace's, or
			// one another project works on). It is checked out detached at that branch, with no branch of its own.
			if (mode === "readonly" && r.branch) {
				const reading = await this.readOnlyBranch(ws, creator, found.repo, workspaceBranch, r.branch, opts.fromBox);
				chosen.push({ repoId: r.repoId, mode, row: found.repo, from: reading });
				continue;
			}
			// An existing branch of the remote: worked on as it is, its pull request going back to the workspace's branch.
			const branch = r.branch ? await this.branchToWorkOn(ws, creator, found.repo, workspaceBranch, r.branch, mode, opts.fromBox) : undefined;
			// Another branch to start a new one from: it must be on `origin`, and its pull request goes back into it.
			const base = r.base && !pull ? (opts.basesMade ? r.base : await this.baseToStartFrom(ws, creator, found.repo, workspaceBranch, r.base, opts.fromBox)) : undefined;
			chosen.push({ repoId: r.repoId, mode, row: found.repo, from: pull?.base ?? base ?? workspaceBranch, ...(pull ? { pull } : {}), ...(branch ? { branch } : {}) });
		}

		// What the project is made from, resolved like any context (`resolveContext`): the selected blocks of the sheet it
		// was made on, blocks picked on other tabs, and what the request gives as things and files. The project itself is
		// not a block on the canvas: it is listed in the sidebar, and what it links is kept on its row. The repositories
		// its context reads are checked out in it, or the agent is told about a directory that is not there.
		const place = await sheetPlace(db, creator.id, ws.id, body.sheetId ?? null);
		if (!place) throw new RequestError(404, "sheet_not_found");
		// Blocks named with their tab (`blocks`, or given as things): those of this tab are given like `blockIds`, the others from their own tab.
		// The stored thing it was started from (a `jira.issue`) is context like any other.
		const fromContext = body.from ? [{ kind: body.from.kind as NonNullable<typeof body.context>[number]["kind"], id: body.from.id }] : [];
		const asked = placeFieldsOf({ contextBlockIds: body.blockIds, blocks: body.blocks, context: body.context || fromContext.length ? [...(body.context ?? []), ...fromContext] : undefined });
		const picked = byTab(place.sheetId, asked.contextBlockIds ?? [], asked.blocks);
		for (const tab of picked.others) if (!(await sheetPlace(db, creator.id, ws.id, tab.sheetId))) throw new RequestError(404, "sheet_not_found", "One of the blocks is on a tab that is gone, or that you may not open.");
		const docsHome = await docsPlace(db, creator.id, ws.id, place.sheetId);
		const host = workspaceHost(this.deps, { runnerId, userId: creator.id, workspaceId: ws.id }, { home: place.sheetId, docSheets: [...new Set([docsHome?.sheetId ?? null, null])], repos: mounted.map((m) => ({ repoId: m.repo.id, slug: m.repo.slug })) });
		const homeSnap = await host.sheet(place.sheetId);
		const blocks = homeSnap ? [...homeSnap.blocks.values()] : [];
		// "Write spec" on a spec block: its text is the project's spec, and the blocks it is connected to are context.
		const specBlock = body.specBlockId ? blocks.find((b) => b.id === body.specBlockId) : undefined;
		const markdown = specBlock?.type === "spec" ? (homeSnap?.notes.get(specBlock.id) ?? "") : "";
		const spec = body.specBlockId ? (specBlock?.type === "spec" ? { markdown, title: specSummary(markdown).title || specBlock.title, project: specBlock.containerId ?? null } : ("missing" as const)) : null;
		if (spec === "missing") throw new RequestError(404, "spec_block_not_found", "That spec is not on this tab any more.");
		// One project per spec block. A block that still names a project that was deleted is a draft again.
		if (spec?.project && (await this.byId(spec.project))) throw new RequestError(409, "spec_has_project", "This spec already has a project. Open it from the spec block.");
		const about = specBlock?.type === "spec" ? specLinks(homeSnap!.specLinkRows, specBlock.id) : [];
		// The doc it was started from is one of the workspace's, in a document the creator may open.
		if (body.docId) {
			const home = await docHome(db, rooms, runnerId, ws.id, body.docId);
			if (!home || !(await sheetPlace(db, creator.id, ws.id, home.sheetId))) throw new RequestError(404, "doc_not_found", "That doc is not in this workspace.");
		}
		// A spec block is never linked as context.
		const given = givenOfSheet(blocks, place.sheetId, [...picked.own, ...about], { everything: false }).filter((g) => g.ref.id !== body.specBlockId);
		const lookup = await host.lookup();
		for (const ref of entitiesOfBody({ others: picked.others, contextDocs: asked.contextDocs,monitorIds: asked.monitorIds, context: asked.context, contextPaths: body.contextPaths }, { lookup })) given.push({ ref });
		const resolved = await projectContextOf(await resolveContext(given, host), host, { leaveOut: new Set(body.specBlockId ? [body.specBlockId] : []) });
		const linkable = resolved.linked;
		const named: NameInput["context"] = resolved.named;
		const briefs = resolved.briefs;
		const prototypeTitle = resolved.prototypeTitle;
		const pickedElsewhere = resolved.plan.blocks.filter((g) => g.sheet !== place.sheetId).reduce((n, g) => n + g.ids.length, 0) + resolved.plan.files.length;
		const repoIds = new Set(resolved.repos.flatMap((slug) => mounted.find((m) => m.repo.slug === slug)?.repo.id ?? []));
		// Named by the context but not chosen: a worktree, like the dialog's default. One still cloning is cloned by
		// `provision`'s sync before the project is set up; one whose clone failed is left out.
		for (const repoId of repoIds) {
			if (chosen.some((r) => r.row.id === repoId)) continue;
			const found = mounted.find((m) => m.repo.id === repoId);
			if (!found || found.status === "error") continue;
			chosen.push({ repoId, mode: found.readOnly ? "readonly" : "worktree", row: found.repo, from: found.branch ?? found.repo.defaultBranch });
		}
		// Direct mode: a writable checkout that starts from the workspace branch is the repository's own checkout instead of a
		// worktree. One on a pull request, an existing branch or another base still gets a worktree: the clone stays on the
		// workspace branch. One project holds a clone at a time; a second is refused with the holder's name.
		if (checkoutMode === "direct") {
			for (const r of chosen) {
				if (r.mode !== "worktree" || r.pull || r.branch || r.from !== (mounted.find((m) => m.repo.id === r.row.id)?.branch ?? r.row.defaultBranch)) continue;
				const holder = await this.directHolder(ws.id, r.row.id);
				if (holder) throw new RequestError(409, "repo_held_direct", `${r.row.slug} is checked out directly by “${holder.title}”. Use a worktree for this project, or wait.`);
				r.mode = "direct";
			}
		}

		// What a person wrote, then what each linked prototype still asks for (its folder is copied into the project by the runner).
		const instructions = [body.instructions?.trim() ?? "", ...briefs].filter(Boolean).join("\n\n").slice(0, 20_000);
		// With no text the agent works from the context alone, so there has to be some.
		if (start && !instructions.trim() && linkable.length === 0 && pickedElsewhere === 0 && chosen.length === 0 && !spec?.markdown.trim()) throw new RequestError(400, "nothing_to_work_from", "Write what the project is for, or link at least one block or repository.");
		// With nothing written, a project made from a prototype is called what the prototype is.
		const title = body.title ?? (spec?.title.slice(0, 80) || titleFromInstructions(body.instructions?.trim() || prototypeTitle || instructions));
		// A sub-project: its parent is checked against this workspace before anything is made.
		const parentId = body.parentId ? (await checkParent(db, ws.id, body.parentId)).id : null;
		// Runs on: another machine the workspace added becomes the project's remote computer. Without a pick, the run
		// rules (`lib/runs-on.ts`: the project's `[runs] default`, else the org's) choose; the home machine is no remote.
		let runsOn = body.runnerId ?? null;
		if (!runsOn) {
			const decision = decideRunsOn(await runsOnFor(this.deps, ws.id));
			if (decision.kind !== "none") runsOn = decision.machineId;
		}
		const remoteRunnerId = runsOn && runsOn !== ws.runnerId ? runsOn : null;
		if (remoteRunnerId && !(await db.select({ id: workspaceRunner.runnerId }).from(workspaceRunner).where(and(eq(workspaceRunner.workspaceId, ws.id), eq(workspaceRunner.runnerId, remoteRunnerId), isNull(workspaceRunner.containerId))))[0])
			throw new RequestError(400, "invalid_body", "No such machine in this workspace.");
		const slug = await this.freeSlug(ws.id, title);
		const [row] = await db
			.insert(container)
			.values({ workspaceId: ws.id, slug, title, instructions, parentId, flow: body.flow, checkoutMode, provider: body.provider ?? null, model: body.model ?? null, effort: body.effort ?? null, createdBy: creator.id, unstarted: !start, sourceSheetId: place.sheetId, sourceDocId: body.docId ?? null, linkedItems: (body.linkedItems ?? []).filter((item, at, all) => all.findIndex((other) => other.kind === item.kind && other.id === item.id) === at), specBlockId: spec ? body.specBlockId! : null, remoteRunnerId })
			.returning();
		// Each repository's new branch: `<slug>`, else `<slug>-2`, … when another project has used that one there.
		const newBranches = new Map<string, string>();
		for (const r of chosen) if ((r.mode === "worktree" || (r.mode === "direct" && directBranch === "new")) && !r.pull && !r.branch) newBranches.set(r.row.id, await this.freeBranch(r.row.id, slug, row!.id));
		if (chosen.length) {
			await db.insert(containerRepo).values(
				chosen.map((r) => ({
					containerId: row!.id,
					repoId: r.row.id,
					mode: r.mode,
					...(r.mode === "direct" ? { directBranch } : {}),
					// A pull request's own branch, or an existing one asked for, so pushing updates it; else the project's `<slug>`
					// (renamed once it has an AI name). The runner checks an existing branch out tracking `origin`, with its commits.
					// Direct mode works on the workspace branch itself, or on `ctr/<slug>` made in the same checkout.
					branch: r.mode === "worktree" || (r.mode === "direct" && directBranch === "new") ? (r.pull?.branch ?? r.branch ?? newBranches.get(r.row.id) ?? containerBranch(slug)) : r.from,
					base: `origin/${r.from}`,
					...(r.pull ? { prNumber: r.pull.number, prUrl: r.pull.url, prState: "open" as const } : {}),
				})),
			);
		}
		// The clones it checks out directly are its own from now on. Another project that took one since the check above wins.
		for (const r of chosen.filter((c) => c.mode === "direct")) {
			if (await this.claimDirect(ws.id, r.row.id, row!.id)) continue;
			const holder = await this.directHolder(ws.id, r.row.id);
			await this.releaseDirect(row!.id);
			await db.delete(container).where(eq(container.id, row!.id));
			throw new RequestError(409, "repo_held_direct", `${r.row.slug} is checked out directly by “${holder?.title ?? "another project"}”. Use a worktree for this project, or wait.`);
		}
		if (opts.itemId) await adoptContainer(db, opts.itemId, row!.id);
		await chats.ensure(ws.id, row!.id, creator.id);
		await this.followItem(row!.id);
		// Started from a doc: the project links to it (`started_from`), with the passage it was started from.
		if (body.docId) {
			const key = `project:${row!.id}`;
			await syncLinks(db, { workspaceId: ws.id, originKey: `${key}#started_from`, fromKey: key, targets: [{ key: `doc:${body.docId}`, relation: "started_from", quote: body.fromQuote?.trim() || null }], userId: creator.id });
		} else if (body.from) {
			const key = `project:${row!.id}`;
			await syncLinks(db, { workspaceId: ws.id, originKey: `${key}#started_from`, fromKey: key, targets: [{ key: `${body.from.kind}:${body.from.id}`, relation: "started_from" }], userId: creator.id });
		}

		const saved = await this.set(row!.id, { links: linkable, context: resolved.plan.manifest });
		// From now on the block mirrors the project: its spec and its status are the project's.
		if (spec) await rooms.edit(place.docId, runnerId, (doc) => void updateBlock(doc, body.specBlockId!, { containerId: saved.id, slug: saved.slug } as Parameters<typeof updateBlock>[2])).catch((err) => console.error(JSON.stringify({ tag: "spec_block_mark_failed", containerId: saved.id, error: String(err) })));
		// The chat card it was proposed on says so. A source that is not a spec action of this workspace changes nothing.
		if (body.fromChat) await chats.specCreated(ws.id, body.fromChat, row!.id).catch((err) => console.error(JSON.stringify({ tag: "spec_created_mark_failed", error: String(err) })));
		// Messages sent while it is set up wait for its worktrees: the first turn always has them.
		chats.holdForSetup(saved.id);
		void this.provision(saved, ws, creator, { plan: resolved.plan, attachments: body.attachments, choice: body, sheet: place.sheetId, start, spec: spec?.markdown ?? (opts.instructionsAsSpec ? instructions : undefined), naming: { context: named, keepTitle: !!body.title || !!spec?.title }, fromBox: opts.fromBox });
		return saved;
	}

	/**
	 * The open pull request a project is to work on, checked: from this repository (a fork's branch is not in
	 * `origin`), and its branch not checked out anywhere else in the workspace, since git checks a branch out in one
	 * place only. The refusal names the project that has it.
	 */
	private async pullToWorkOn(ws: WorkspaceRow, actor: UserRef, r: typeof repo.$inferSelect, workspaceBranch: string, number: number, mode: "worktree" | "readonly", fromBox = false): Promise<Awaited<ReturnType<typeof getPull>>> {
		const { env, repos } = this.deps;
		if (mode !== "worktree") throw new RequestError(400, "pr_needs_worktree", "A project works on a pull request in a worktree, not a read-only checkout.");
		const token = fromBox ? await repos.boxReadToken(ws.orgId, r.fullName) : await repos.readToken(ws.orgId, actor.id, r.fullName);
		if (!token) throw new RequestError(412, "github_not_connected", `Yard cannot read ${r.fullName} on GitHub for you. Connect GitHub under Account first.`);
		const pull = await getPull(env, token, r.fullName, number);
		if (pull.state !== "open") throw new RequestError(409, "pr_not_open", `${r.fullName}#${number} is ${pull.state}. Only an open pull request can start a project.`);
		if (pull.fork) throw new RequestError(409, "pr_from_fork", `${r.fullName}#${number} comes from a fork: its branch is not in this repository, so a project cannot push to it.`);
		if (pull.branch === workspaceBranch) throw new RequestError(409, "branch_checked_out", `${pull.branch} is the branch the workspace reads ${r.fullName} at. Switch the repository block to another branch first.`);
		const other = await this.branchHolder(ws.id, r.id, pull.branch);
		if (other) throw new RequestError(409, "branch_in_use", `“${other.title}” already works on ${pull.branch} (${r.fullName}#${number}). A branch can be checked out in one project only: open that project, or close it first.`);
		return pull;
	}

	/**
	 * The open project that has `branch` of a repository checked out as a worktree, other than `except`. A closed
	 * project is not one: closing removes its worktrees, so its branch is free for another project (reopening it
	 * checks again).
	 */
	protected async branchHolder(workspaceId: string, repoId: string, branch: string, except?: string): Promise<{ title: string } | undefined> {
		const [other] = await this.deps.db
			.select({ title: container.title })
			.from(containerRepo)
			.innerJoin(container, eq(container.id, containerRepo.containerId))
			.where(
				and(
					eq(containerRepo.repoId, repoId),
					eq(containerRepo.branch, branch),
					eq(containerRepo.mode, "worktree"),
					eq(container.workspaceId, workspaceId),
					isNull(container.deletedAt),
					isNull(container.closedAt),
					except ? ne(container.id, except) : undefined,
				),
			);
		return other;
	}

	/**
	 * An existing branch a project is to work on, checked as a pull request's is: a worktree, not the branch the
	 * workspace reads the repository at, not checked out by another project, and on `origin` now (asked of the runner,
	 * which fetches first).
	 */
	private async branchToWorkOn(ws: WorkspaceRow, actor: UserRef, r: typeof repo.$inferSelect, workspaceBranch: string, branch: string, mode: "worktree" | "readonly", fromBox = false): Promise<string> {
		if (mode !== "worktree") throw new RequestError(400, "branch_needs_worktree", "A project works on an existing branch in a worktree, not a read-only checkout.");
		if (branch === workspaceBranch) throw new RequestError(409, "branch_checked_out", `${branch} is the branch the workspace reads ${r.fullName} at. Start a new branch from it instead, or switch the repository block to another branch first.`);
		const other = await this.branchHolder(ws.id, r.id, branch);
		if (other) throw new RequestError(409, "branch_in_use", `“${other.title}” already works on ${branch} of ${r.fullName}. A branch can be checked out in one project only: open that project, or close it first.`);
		if (!(await this.onOrigin(ws, actor, r, branch, fromBox))) throw new RequestError(404, "branch_not_found", `${r.fullName} has no branch called ${branch} on GitHub.`);
		return branch;
	}

	/**
	 * A branch a read-only checkout reads instead of the workspace's: on `origin` now. Nothing is checked out on it, so
	 * the workspace's own branch, or one another project works on, is as good as any.
	 */
	private async readOnlyBranch(ws: WorkspaceRow, actor: UserRef, r: typeof repo.$inferSelect, workspaceBranch: string, branch: string, fromBox = false): Promise<string> {
		if (branch === workspaceBranch) return branch;
		if (!(await this.onOrigin(ws, actor, r, branch, fromBox))) throw new RequestError(404, "branch_not_found", `${r.fullName} has no branch called ${branch} on GitHub.`);
		return branch;
	}

	/** Whether `branch` is on the repository's `origin` now (asked of the runner, which fetches first). */
	private async onOrigin(ws: WorkspaceRow, actor: UserRef, r: typeof repo.$inferSelect, branch: string, fromBox = false): Promise<boolean> {
		const { links, repos } = this.deps;
		// Asked from a box: the installation's token only. The fetch goes to the stored URL, never to `origin`.
		const token = fromBox ? await repos.boxReadToken(ws.orgId, r.fullName) : await repos.readToken(ws.orgId, actor.id, r.fullName);
		const runnerId = this.runnerOf(ws);
		if (!links.isOnline(runnerId)) throw new RequestError(409, "runner_offline", "The workspace's computer is offline, so the branch cannot be checked. Try again once it is back.");
		const found = await links.call(runnerId, "repo.branches", { workspaceId: ws.id, slug: r.slug, auth: token ? { token, url: r.cloneUrl } : undefined }, { timeoutMs: 6 * 60_000 });
		return found.branches.includes(branch);
	}

	/**
	 * A branch a project's new branch starts from instead of the workspace's: on `origin` now (asked of the runner, which
	 * fetches first). The workspace's own branch needs no check.
	 */
	private async baseToStartFrom(ws: WorkspaceRow, actor: UserRef, r: typeof repo.$inferSelect, workspaceBranch: string, base: string, fromBox = false): Promise<string> {
		if (base === workspaceBranch) return base;
		if (!(await this.onOrigin(ws, actor, r, base, fromBox))) throw new RequestError(404, "branch_not_found", `No branch ${base} on ${r.fullName} to start from.`);
		return base;
	}

	/**
	 * A project's new branch in a repository: `<slug>`, else `<slug>-2`, `<slug>-3`, … : the first no other project
	 * (open, closed or deleted) has had there. git checks a branch out in one worktree only, and a used name may still
	 * carry another project's commits on `origin`. A project's slug is unique among projects, not among branches: an
	 * AI-named branch, or one renamed to `-2`, can be another project's slug.
	 */
	private async freeBranch(repoId: string, slug: string, self?: string, alsoTaken: Iterable<string> = []): Promise<string> {
		const rows = await this.deps.db.select({ branch: containerRepo.branch, containerId: containerRepo.containerId }).from(containerRepo).where(eq(containerRepo.repoId, repoId));
		const taken = new Set([...rows.filter((x) => x.containerId !== self).map((x) => x.branch), ...alsoTaken]);
		return uniqueBranch(containerBranch(slug), (b) => taken.has(b)) ?? `${containerBranch(slug)}-${Date.now().toString(36)}`;
	}

	/** Builds the container on the runner, names it, then asks the agent for the spec (unless it is not to start). Runs in the background. */
	private async provision(row: ContainerRow, ws: WorkspaceRow, creator: UserRef, input: { /** Made from an old chat: when, to put back if setting it up fails. */ convertedAt?: Date | null; /** What it is made from (`projectContextOf`): its blocks, files and manifest. */ plan: ProjectPlan; attachments: string[]; choice: AgentChoice; sheet?: string | null; start?: boolean; /** The Markdown `spec.md` starts with (a project made from a spec block). */ spec?: string; naming?: { context: NameInput["context"]; keepTitle: boolean }; fromBox?: boolean }): Promise<void> {
		const { links, repos, chats } = this.deps;
		// What setup is doing, so a failure says where it failed ("Cloning northport/game: …").
		let step = "Setting up";
		const at = (text: string, clone?: string) => {
			step = text;
			return this.setupAt(row, text, clone);
		};
		try {
			const runnerId = this.runnerOf(ws);
			let rows = await this.reposOf(row.id);
			// Branch from what is on GitHub now, not from whenever the clone was last fetched.
			for (const { repo: r } of rows) {
				const [held] = await this.deps.db.select({ status: workspaceRepo.status }).from(workspaceRepo).where(and(eq(workspaceRepo.workspaceId, ws.id), eq(workspaceRepo.repoId, r.id)));
				await at(held?.status === "ready" ? `Fetching the latest ${r.fullName}` : `Cloning ${r.fullName}`, mainWorktreeSlug(r.slug));
				await repos.sync(ws, r, creator.id, { fromBox: input.fromBox });
				// A clone that failed fails setup here, with its own reason, rather than later as a worktree git cannot make.
				const [mount] = await this.deps.db.select({ status: workspaceRepo.status, error: workspaceRepo.error }).from(workspaceRepo).where(and(eq(workspaceRepo.workspaceId, ws.id), eq(workspaceRepo.repoId, r.id)));
				if (mount?.status === "error") throw new Error(mount.error ?? "the clone failed");
			}
			const linked = input.plan.blocks.reduce((n, g) => n + g.ids.length, 0) + input.plan.files.length + input.attachments.length;
			await at(`${rows.length ? `Creating the worktree${rows.length === 1 ? "" : "s"} for ${rows.map(({ repo: r }) => r.fullName).join(", ")}` : "Creating the project's directory"}${linked ? ` and copying in what it links (${linked})` : ""}`);
			// The plan is applied by the runner as it makes the project.
			const own = input.plan.blocks.find((g) => g.sheet === (input.sheet ?? null))?.ids ?? [];
			const createOnRunner = async () => {
				// Each repository's credentials go along for its Git LFS files, downloaded after the checkout (runner 0.55.0+).
				const withAuth = await Promise.all(
					rows.map(async ({ link, repo: r }) => {
						const token = await (input.fromBox ? repos.boxReadToken(ws.orgId, r.fullName) : repos.readToken(ws.orgId, creator.id, r.fullName)).catch(() => null);
						return { slug: r.slug, mode: link.mode, branch: link.branch, base: link.base, ...(token ? { auth: { token } } : {}) };
					}),
				);
				return links.call(
					runnerId,
					"container.create",
					{ workspaceId: ws.id, slug: row.slug, gpu: ws.useGpu, kvm: ws.useKvm, repos: withAuth, blockIds: own, attachments: input.attachments, ...(input.sheet ? { sheet: input.sheet } : {}), ...(input.spec?.trim() ? { spec: input.spec } : {}), plan: input.plan },
					{ timeoutMs: 15 * 60_000 },
				);
			};
			// A branch git has checked out in another worktree (one Yard does not know of, made outside it) cannot be this
			// project's: its own new branch moves on to the next free name and setup goes on, rather than stopping there.
			// Worktrees already made are kept (the runner leaves an existing one as it is).
			const busy = new Set<string>();
			let created: Awaited<ReturnType<typeof createOnRunner>>;
			for (let attempt = 0; ; attempt++) {
				try {
					created = await createOnRunner();
					break;
				} catch (err) {
					const branch = checkedOutBranch(err);
					const link = branch && attempt < 5 ? rows.find(({ link: l }) => l.mode === "worktree" && l.branch === branch && !l.prNumber && isSlugBranch(l.branch, row.slug)) : undefined;
					if (!link) throw err;
					busy.add(branch!);
					const next = await this.freeBranch(link.repo.id, row.slug, row.id, busy);
					await this.deps.db.update(containerRepo).set({ branch: next }).where(and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, link.repo.id), eq(containerRepo.dir, link.link.dir)));
					console.warn(JSON.stringify({ tag: "project_branch_checked_out", containerId: row.id, repo: link.repo.slug, branch, next }));
					rows = await this.reposOf(row.id);
				}
			}

			await this.set(row.id, { error: null });
			await at(input.naming ? "Naming the project" : "Starting the agent");
			// Named before the agent's first turn, so its first commit is on the branch's final name already.
			if (input.naming) await this.autoName(row, ws, creator, { ...input.naming, choice: input.choice });
			if (input.naming) await at("Starting the agent");
			const chatRow = await chats.ensure(ws.id, row.id, creator.id);
			// Set up, but without all Git LFS files of a repository: said in the project's chat, with git's reason.
			for (const warning of created.warnings ?? []) {
				const name = rows.find(({ repo: r }) => r.slug === warning.repo)?.repo.fullName ?? warning.repo;
				await chats.post(chatRow, { role: "system", text: `${name} was set up without all of its Git LFS files; those are pointer files in the worktree. ${warning.text}` }).catch(() => {});
			}
			await trackGiven(this.deps, row, runnerId, creator, input.plan);
			// Started and its worktrees are there: the feedback it was made from is done.
			if (input.start !== false) await markStartedFrom(this.deps, row, creator);
			if (input.start === false) {
				// Set up and left alone: the first chat message or spec edit starts the agent (`begin`). Someone may have
				// written to it while it was set up: then that has started it already.
				const now = await this.byId(row.id);
				if (now?.unstarted && now.status === "creating") await this.set(row.id, { status: "draft", agentState: "idle", error: null });
				else if (now && !now.unstarted) await markStartedFrom(this.deps, row, creator);
				return;
			}
			if (row.flow === "direct") {
				// No spec first: the creator's own chat starts the work right away, as Work would.
				// The instructions are the creator's first message, so the chat shows what was asked for.
				assertTransition(row.status, "ready");
				const next = await this.set(row.id, { status: "ready", agentState: "running", error: null, plan: [], startedBy: creator.id });
				await this.syncBlock(next);
				await chats.send(chatRow, creator, { text: row.instructions, attachments: input.attachments, ...input.choice }, "implement");
			} else {
				// The spec is drafted in the creator's own chat, on their agent account. Set up: from here the row reads "Writing spec".
				await this.setupAt(row, null);
				await chats.send(chatRow, creator, { text: row.instructions, attachments: input.attachments, ...input.choice }, "spec-draft");
			}
		} catch (err) {
			const message = setupErrorText(step, err);
			const detail = storedDetail((err as { detail?: SetupFailureDetail } | null)?.detail);
			await this.set(row.id, { agentState: "error", error: message.slice(0, 600), errorDetail: detail, ...(input.convertedAt ? { status: "draft" as const, unstarted: true, convertedAt: input.convertedAt } : {}) }).catch(() => {});
			console.error(JSON.stringify({ tag: "container_create_failed", containerId: row.id, step, error: err instanceof Error ? err.message : String(err), ...(detail ? { detail } : {}) }));
		} finally {
			await this.setupAt(row, null).catch(() => {});
			// Set up, or failed: what people sent meanwhile runs now (after a failure it fails as any turn would, and says why).
			await chats.releaseSetup(row.id).catch((err) => console.error(JSON.stringify({ tag: "setup_release_failed", containerId: row.id, error: String(err) })));
		}
	}

	/**
	 * After a workspace was restored from the bucket onto another runner: its
	 * clones are fetched again and every container gets its history repo, its
	 * worktrees and its box back. The bucket holds files, not checkouts, so a
	 * worktree comes back from its pushed branch; commits that were only on the
	 * old runner's disk are not there.
	 */
	async rehydrate(ws: WorkspaceRow, actorId: string): Promise<void> {
		const { db, links, repos } = this.deps;
		if (!ws.runnerId || !links.isOnline(ws.runnerId)) return;
		const mounted = await db.select({ repo }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, ws.id));
		for (const { repo: r } of mounted) await repos.sync(ws, r, actorId);
		for (const row of await this.list(ws.id)) {
			if (row.convertedAt) continue;
			try {
				const rows = await this.reposOf(row.id);
				await links.call(
					ws.runnerId,
					"container.create",
					// No blocks to copy in: the container's canvas came back with the restored files.
					{ workspaceId: ws.id, slug: row.slug, gpu: ws.useGpu, kvm: ws.useKvm, repos: rows.filter(({ link }) => !link.stats?.removed).map(({ link, repo: r }) => ({ slug: r.slug, mode: link.mode, branch: link.branch, base: link.base })), blockIds: [], attachments: [] },
					{ timeoutMs: 15 * 60_000 },
				);
				await this.refresh(row).catch(() => {});
			} catch (err) {
				console.error(JSON.stringify({ tag: "container_rehydrate_failed", containerId: row.id, error: String(err instanceof Error ? err.message : err) }));
			}
		}
	}

	/** Tries again after creation failed part-way (the runner went away, a clone was not ready). */
	async retry(row: ContainerRow, actor: UserRef): Promise<ContainerRow> {
		if (row.status !== "creating" || row.agentState !== "error") throw new RequestError(409, "invalid_transition", "This project does not need retrying.");
		const ws = await this.workspaceOf(row);
		this.runnerOf(ws);
		const next = await this.set(row.id, { agentState: "idle", error: null });
		// Its blocks are linked again from the sheet it was made on, and its manifest kept (what was copied already stays).
		const links = (await this.withoutFrame(next)).links;
		void this.provision(next, ws, actor, { plan: { blocks: [{ sheet: next.sourceSheetId, ids: links }], files: [], generated: [], manifest: next.context }, sheet: next.sourceSheetId, attachments: [], choice: {}, start: !next.unstarted });
		return next;
	}

	/**
	 * Gives a new project an AI title and branch, once (`namedAt`), before its agent's first turn. Only the project's
	 * own `<slug>` branches are renamed, and only while not pushed (the runner checks); a pull request's branch
	 * keeps its name. When anything fails the plain name from `slug.ts` stays. The directory slug never changes.
	 */
	private async autoName(row: ContainerRow, ws: WorkspaceRow, creator: UserRef, input: { context: NameInput["context"]; keepTitle: boolean; choice: AgentChoice }): Promise<void> {
		const { db, links, agents, broker } = this.deps;
		try {
			const [claimed] = await db.update(container).set({ namedAt: new Date() }).where(and(eq(container.id, row.id), isNull(container.namedAt))).returning({ id: container.id });
			if (!claimed) return;
			const agent = await agents.resolve(creator.id, input.choice, await agents.defaultsFor(ws, row)).catch(() => null);
			if (!agent || !canName(agent)) return;
			const rows = await this.reposOf(row.id);
			const runnerId = this.runnerOf(ws);
			const name = await suggestName(this.deps, { runnerId, workspaceId: ws.id, container: row.slug, userId: creator.id, agent, prompt: buildNamePrompt({ instructions: row.instructions, context: input.context, repos: rows.map((r) => r.repo.fullName) }) });
			if (!name) return;
			const wanted = namedBranch(name);
			const renamed: string[] = [];
			for (const { link, repo: r } of rows) {
				if (link.mode !== "worktree" || !isSlugBranch(link.branch, row.slug) || link.prNumber) continue;
				// Unique among the branches Yard knows of in this repository, this project's own left out (a name that is
				// already its branch stays as it is, not `-2`); the runner also refuses a name git already has.
				const taken = new Set((await db.select({ branch: containerRepo.branch, containerId: containerRepo.containerId }).from(containerRepo).where(eq(containerRepo.repoId, r.id))).filter((x) => x.containerId !== row.id).map((x) => x.branch));
				for (let attempt = 0; attempt < 5; attempt++) {
					const candidate = uniqueBranch(wanted, (b) => taken.has(b));
					if (!candidate || candidate === link.branch) break;
					const result = await links.call(runnerId, "container.renameBranch", { workspaceId: ws.id, slug: row.slug, repo: r.slug, from: link.branch, to: candidate }, { timeoutMs: 60_000 });
					if (result.renamed) {
						await db.update(containerRepo).set({ branch: candidate }).where(and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, r.id), eq(containerRepo.dir, link.dir)));
						renamed.push(r.slug);
						break;
					}
					if (result.reason !== "exists") break;
					taken.add(candidate);
				}
			}
			const next = !input.keepTitle && name.title && name.title !== row.title ? await this.set(row.id, { title: name.title }) : await this.byId(row.id);
			if (next) {
				await this.syncBlock(next);
				this.announce(next);
			}
			for (const slug of renamed) broker.publish(`ws:${ws.id}`, "git.changed", { workspaceId: ws.id, container: row.slug, repo: slug });
			console.log(JSON.stringify({ tag: "project_named", containerId: row.id, title: name.title, branch: wanted, renamed }));
		} catch (err) {
			// An older runner has no `container.renameBranch`: the plain name stays, as for any other failure.
			console.warn(JSON.stringify({ tag: "project_naming_failed", containerId: row.id, error: String(err instanceof Error ? err.message : err) }));
		}
	}

	/**
	 * The first chat message (or spec edit) in a project that was created without starting: from now on it is a
	 * project like any other. A `direct` one is being worked on from here, as it would have been from creation.
	 */
	async begin(row: ContainerRow, actor: UserRef): Promise<void> {
		const [claimed] = await this.deps.db.update(container).set({ unstarted: false }).where(and(eq(container.id, row.id), eq(container.unstarted, true))).returning();
		if (!claimed) return;
		await this.followItem(claimed.id);
		if (claimed.convertedAt) return this.setUpConverted(claimed, actor);
		// Still being set up: `provision` marks its feedback once the worktrees are there.
		if (claimed.status !== "creating") await markStartedFrom(this.deps, claimed, actor);
		if (claimed.flow === "direct" && claimed.status !== "ready") {
			const next = await this.set(claimed.id, { status: "ready", agentState: "running", error: null, plan: [], startedBy: actor.id });
			await this.syncBlock(next);
		} else this.announce(claimed);
	}

	/**
	 * A project made from an old chat gets its next message: it leaves Earlier, and its directory and box are made now.
	 * What was sent waits for them. When that fails it stays as it was, so the next message tries again.
	 */
	private async setUpConverted(row: ContainerRow, actor: UserRef): Promise<void> {
		const ws = await this.workspaceOf(row);
		this.deps.chats.holdForSetup(row.id);
		const next = await this.set(row.id, { convertedAt: null, status: "ready", agentState: "running", error: null, plan: [], startedBy: actor.id });
		this.announce(next);
		void this.provision(next, ws, actor, { plan: { blocks: [], files: [], generated: [], manifest: [] }, attachments: [], choice: {}, sheet: row.sourceSheetId, start: false, convertedAt: row.convertedAt, ...(row.goalId ? { spec: row.instructions } : {}) });
	}

	/**
	 * Yard edits a project's canvas itself (a note from another project), its spec.md being `spec` then: the edit does not
	 * start a project created without starting; only spec.md written in afterwards does.
	 */
	editedByYard(workspaceId: string, slug: string, spec: string): void {
		this.specAtOwnEdit.set(docIds.container(workspaceId, slug), spec);
	}

	/** spec.md of a project created without starting was written in: the agent starts on it, as the project's creator. */
	protected async startOnSpecEdit(workspaceId: string, slug: string, runnerId: string): Promise<void> {
		const { db, rooms, chats } = this.deps;
		const row = await this.bySlug(workspaceId, slug);
		if (!row?.unstarted || row.status === "creating" || row.closedAt || !row.createdBy) return;

		const spec = await rooms.read(docIds.container(workspaceId, slug), runnerId, (doc) => fragmentToMarkdown(doc.getXmlFragment(SPEC_FRAGMENT)));
		if (!spec.trim()) return;
		// spec.md still as it was seeded from the instructions (`yard project create`): an edit elsewhere on the canvas starts nothing.
		if (sameMarkdown(spec, row.instructions)) return;
		// spec.md unchanged since Yard put a note from another project on its canvas: that note starts nothing either.
		const docId = docIds.container(workspaceId, slug);
		if (this.specAtOwnEdit.get(docId) === spec) return;
		this.specAtOwnEdit.delete(docId);
		const [creator] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, row.createdBy));
		if (!creator) return;
		if (row.flow === "direct") {
			// Work on the spec that was written, as Work would.
			await this.start(row, creator, {});
			return;
		}
		const chatRow = await chats.ensure(workspaceId, row.id, creator.id);
		if (chats.isRunning(chatRow.id) || chats.busy(row.id)) return;
		await this.begin(row, creator);
		await chats.send(chatRow, creator, { text: "" }, "spec-draft");
	}

	// ---- stages ------------------------------------------------------------------------

	/**
	 * Which kind of turn a chat message in this container becomes. `last` is
	 * the kind of the chat's last agent reply (or of the chat it was started
	 * from): an answer to a question asked mid-work continues that work, in
	 * whichever person's chat it is written.
	 */
	modeFor(row: ContainerRow, last: TurnMode | null = null): "chat" | "spec-draft" | "implement" {
		// Created without starting: the first message starts what creating it would have.
		if (row.unstarted) return row.flow === "direct" ? "implement" : "spec-draft";
		// While the project is set up a message continues its first job: the spec, or (direct) the work itself.
		if (row.status === "creating") return row.flow === "direct" ? "implement" : "spec-draft";
		if (row.status === "ready" && row.agentState === "awaiting_input" && last === "implement") return "implement";
		return "chat";
	}

	/**
	 * Work: the agent implements the spec. `open-criteria` ("Continue working" on a done project with criteria still
	 * unticked): the turn is told which criteria are open and to work on those.
	 */
	async start(row: ContainerRow, actor: UserRef, body: AgentChoice & { focus?: "open-criteria"; /** What the turn is told first (a hand-over note, W4). */ text?: string }): Promise<ContainerRow> {
		const { chats, agents } = this.deps;
		const { focus, text, ...choice } = body;
		// Made from an old chat: its directory is made first.
		if (row.convertedAt) {
			await this.begin(row, actor);
			row = (await this.byId(row.id)) ?? row;
		}
		if (row.status === "creating") throw new RequestError(409, "invalid_transition", "The spec is still being written.");
		// Whoever presses Start runs the work in their own chat, on their own agent account.
		const chatRow = await chats.ensure(row.workspaceId, row.id, actor.id);
		if (chats.isRunning(chatRow.id) || chats.busy(row.id, ["implement", "spec-draft"])) throw new RequestError(409, "agent_busy", "The agent is already working. Stop it first.");
		// Resume after the runner went offline mid-turn: the cut-off turn carries on where it left off (once the runner
		// is back, if it is not yet) rather than starting the work again.
		if (row.status === "ready" && row.agentState === "error") {
			for (const own of (await chats.ofContainer(row.id)).filter((c) => c.userId === actor.id && !c.closedAt)) {
				if (!(await chats.interrupted(own))) continue;
				await chats.resumeInterrupted(own);
				return (await this.byId(row.id)) ?? row;
			}
		}
		const ws = await this.workspaceOf(row);
		this.runnerOf(ws);
		await agents.resolve(actor.id, choice, await agents.defaultsFor(ws, row));
		if (row.status !== "ready") assertTransition(row.status, "ready");
		await this.restoreWorktrees(row);
		if (row.status === "done") await this.deps.mergeQueue.drop(row, `Merge queue: ${actor.name} started work on the project again, so it left the queue.`);
		const next = await this.set(row.id, { status: "ready", agentState: "running", error: null, plan: [], startedBy: actor.id, unstarted: false, ...(choice.provider ? { provider: choice.provider, model: choice.model ?? null, effort: choice.effort ?? null } : {}) });
		await this.syncBlock(next);
		const open = focus === "open-criteria" ? (await this.criteriaNow(row)).open : [];
		await chats.send(chatRow, actor, { text: open.length ? openCriteriaMessage(open) : (text ?? ""), ...choice }, "implement");
		return next;
	}

	/** Stops the agent's spec or implementation run, in whoever's chat it is. A container that was being worked on goes back to draft. */
	async stop(row: ContainerRow): Promise<ContainerRow> {
		const { chats } = this.deps;
		// Stopping a queued project's agent takes it out of the merge queue: it is not merged behind anyone's back.
		await this.deps.mergeQueue.drop(row, "Merge queue: the agent was stopped, so the project left the queue.");
		let stopping = false;
		for (const chatRow of await chats.ofContainer(row.id)) {
			// The work it left running in the box goes too: nothing is picked up after a Stop.
			await chats.stopAllBackground(chatRow, "Yard").catch((err) => console.error(JSON.stringify({ tag: "background_stop_failed", containerId: row.id, error: String(err) })));
			const mode = chats.runningMode(chatRow.id);
			// On a done project, or a draft, the turn that runs is a chat turn: Stop means that one.
			if (mode !== "implement" && mode !== "spec-draft" && !(mode === "chat" && (row.status === "done" || row.status === "draft"))) continue;
			await chats.close(chatRow.id);
			stopping = true;
		}
		// A person stopped it: a box the runner paused under load is not started again by itself.
		void this.workspaceOf(row)
			.then((ws) => (ws.runnerId && this.deps.links.isOnline(ws.runnerId) ? this.deps.links.call(ws.runnerId, "box.userStopped", { workspaceId: ws.id, container: row.slug }, { timeoutMs: 15_000 }) : null))
			.catch(() => {});
		if (stopping) return row;
		// Nothing was running (at most work left in the box, now stopped): only the stage needs putting back. Work the
		// progress file says is finished (`state: done`, every step done) is done, not a draft to start again.
		if (row.status === "ready") return this.set(row.id, { status: progressFinished(row.progress) ? "done" : "draft", agentState: "idle" });
		return this.set(row.id, { agentState: "idle" });
	}

	/**
	 * Checks repositories out in a project that exists: a repository it does not have yet (a worktree on
	 * `<slug>` or a read-only checkout), a read-only one made writable, or one removed after its pull request
	 * merged (checked out again on its branch). The rows change only when the runner managed it, so the git surfaces
	 * never list a checkout that is not there. `base`: a new checkout starts from that branch of `origin` (its pull
	 * request going into it) instead of the workspace's; refused for a repository the project already has.
	 */
	async attachRepos(row: ContainerRow, actor: UserRef, wanted: { repoId: string; mode: "worktree" | "readonly"; base?: string }[], opts: { /** `yard worktree add`: the installation's token only (`repos.boxReadToken`). */ fromBox?: boolean } = {}): Promise<ContainerRow> {
		const { db, links, repos, broker } = this.deps;
		if (row.closedAt || row.deletedAt || row.status === "creating") throw new RequestError(409, "invalid_transition", "Repositories can be added once the project is set up and while it is open.");
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		const mounted = await db.select({ repo, status: workspaceRepo.status, branch: workspaceRepo.branch, readOnly: workspaceRepo.readOnly }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, ws.id));
		const existing = await this.reposOf(row.id);
		const inserted: string[] = [];
		const promoted: { repoId: string; branch: string }[] = [];
		const restored: string[] = [];
		const touched: (typeof mounted)[number]["repo"][] = [];
		// Each chosen base is checked before anything changes, so a wrong one leaves the project as it was.
		const bases = new Map<string, string>();
		for (const w of wanted) {
			if (!w.base) continue;
			const found = mounted.find((m) => m.repo.id === w.repoId);
			if (!found) throw new RequestError(404, "repo_not_found", "That repository is not mounted in this workspace.");
			const have = existing.find((e) => e.repo.id === w.repoId);
			if (have) throw new RequestError(409, "base_fixed", `${found.repo.slug} is already checked out on ${have.link.branch}; its base cannot change here.`);
			bases.set(w.repoId, await this.baseToStartFrom(ws, actor, found.repo, found.branch ?? found.repo.defaultBranch, w.base, opts.fromBox));
		}
		for (const w of wanted) {
			const found = mounted.find((m) => m.repo.id === w.repoId);
			if (!found) throw new RequestError(404, "repo_not_found", "That repository is not mounted in this workspace.");
			if (found.status === "error") throw new RequestError(409, "repo_not_ready", `${found.repo.fullName} could not be cloned; fix it in the workspace first.`);
			if (found.readOnly && w.mode === "worktree") throw readOnlyError(found.repo.fullName);
			const have = existing.find((e) => e.repo.id === w.repoId);
			const from = bases.get(w.repoId) ?? found.branch ?? found.repo.defaultBranch;
			if (!have) {
				await db.insert(containerRepo).values({ containerId: row.id, repoId: w.repoId, mode: w.mode, branch: w.mode === "worktree" ? await this.freeBranch(w.repoId, row.slug, row.id) : from, base: `origin/${from}` });
				inserted.push(w.repoId);
			} else if (have.link.mode === "readonly" && w.mode === "worktree") {
				await db.update(containerRepo).set({ mode: "worktree", branch: await this.freeBranch(w.repoId, row.slug, row.id) }).where(and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, w.repoId)));
				promoted.push({ repoId: w.repoId, branch: have.link.branch });
			} else if (have.link.stats?.removed) {
				// Removed when its pull request merged ("Delete worktrees when done"): asking for it again brings it back.
				restored.push(w.repoId);
			} else continue;
			if (!touched.some((t) => t.id === found.repo.id)) touched.push(found.repo);
		}
		if (!touched.length) return row;
		try {
			// Clones one that is still cloning, and branches from what is on GitHub now.
			for (const r of touched) await repos.sync(ws, r, actor.id, { fromBox: opts.fromBox });
			const rows = (await this.reposOf(row.id)).filter(({ repo: r }) => touched.some((t) => t.id === r.id));
			await links.call(runnerId, "container.attachRepos", { workspaceId: ws.id, slug: row.slug, repos: rows.map(({ link, repo: r }) => ({ slug: r.slug, mode: link.mode, branch: link.branch, base: link.base })) }, { timeoutMs: 15 * 60_000 });
		} catch (err) {
			if (inserted.length) await db.delete(containerRepo).where(and(eq(containerRepo.containerId, row.id), inArray(containerRepo.repoId, inserted)));
			for (const p of promoted) await db.update(containerRepo).set({ mode: "readonly", branch: p.branch }).where(and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, p.repoId)));
			if (err instanceof RequestError && err.code === "unknown_method") throw new RequestError(409, "runner_update_required", "This workspace's computer is too old to add repositories to a project; update it and try again.");
			throw err;
		}
		for (const { link, repo: r } of existing.filter(({ repo: r }) => restored.includes(r.id))) {
			const { removed: _gone, ...stats } = link.stats!;
			await db.update(containerRepo).set({ stats }).where(and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, r.id), eq(containerRepo.dir, link.dir)));
		}
		const next = (await this.byId(row.id)) ?? row;
		this.announce(next);
		for (const r of touched) broker.publish(`ws:${ws.id}`, "git.changed", { workspaceId: ws.id, container: row.slug, repo: r.slug });
		return this.refresh(next).catch(() => next);
	}
}
