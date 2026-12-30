import { containerBranch, followUpDir, isGitBranchName, mainWorktreeSlug, RequestError } from "@yard/shared";
import { docIds, SPEC_FRAGMENT } from "@yard/shared/canvas";
import { buildConflictPrompt } from "@yard/shared/chat";
import { type ChatGitEvent, type UnmanagedWorktreeCheck } from "@yard/shared/contract";
import { fragmentToMarkdown, referencesToGithub } from "@yard/shared/doc";
import { and, eq, inArray, isNotNull, desc, ne, sql } from "drizzle-orm";
import { chat, chatMessage, containerRepo, repo, user, workspaceRepo } from "../../db/schema/index.ts";
import { pullHead, pullsRepo, readOnlyError } from "../repos.ts";
import { findPull, mergePull, openPull, pullBody, pullMergeability, setPullBody, withBaseResults, withOpenCriteria, withRelatedPulls, type Mergeable, updatePull } from "../github/pulls.ts";
import { uniqueBranch } from "../naming.ts";
import { containerMergeBlockers, mergeBlockedLine } from "../items/relations.ts";
import { markMergedFrom } from "../feedback-inbox.ts";
import type { WorkspaceRow } from "../workspace-scope.ts";
import { type ContainerRow, type UserRef, partTitle, onWorkspaceBranch, pushRefused, type PrUpdate, conflictNotice } from "./helpers.ts";
import { ContainersSetup } from "./setup.ts";
import { PrRecheck } from "../pr-recheck.ts";

/** Pushing a project's branches, its pull requests and its follow-up worktrees. */
export abstract class ContainersPulls extends ContainersSetup {
	/** Pull requests GitHub has not decided on yet are asked about again; the project is announced once it has. */
	protected readonly prRecheck = new PrRecheck(async (id, actorId) => {
		const row = await this.byId(id);
		if (!row || row.closedAt) return false;
		const { undecided, changed } = await this.syncPrs(row, actorId, { recheck: false });
		if (changed) this.announce((await this.byId(id)) ?? row);
		return undecided;
	});

	// ---- finishing ---------------------------------------------------------------------

	/** Pushes every worktree branch that has commits, authenticated as each repository's rules say (`Repos.pushAuth`). */
	async push(row: ContainerRow, actor: UserRef): Promise<ContainerRow> {
		const { links, repos } = this.deps;
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		const fresh = await this.refresh(row);
		const locked = await this.readOnlyRepos(ws.id);
		for (const { link, repo: r } of await this.reposOf(row.id)) {
			// A direct checkout on the workspace branch is pushed only by Push to main (`pushDirect`), never with the rest.
			if ((link.mode !== "worktree" && link.mode !== "direct") || onWorkspaceBranch(link) || !link.stats || link.stats.commits === 0 || (link.stats.pushed && link.stats.unpushed === 0)) continue;
			// Read-only in this workspace: its commits stay where they are.
			if (locked.has(r.id)) continue;
			const { token } = await repos.pushAuth(ws, r, actor);
			this.notePush(row.id, r.id, actor.name);
			await links.call(runnerId, "git.push", { root: { workspaceId: ws.id, scope: "worktree", container: row.slug, repo: r.slug }, auth: { token }, url: r.cloneUrl }, { timeoutMs: 10 * 60_000 });
			// GitHub looks at the pull request again after a push: what was known about merging it is not true any more.
			if (link.prState === "open") await this.deps.db.update(containerRepo).set({ prMergeable: "unknown" }).where(and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, r.id), eq(containerRepo.dir, link.dir)));
		}
		await this.syncPrs(fresh, actor.id, { retryMs: 1500 }).catch(() => {});
		return this.refresh(fresh);
	}

	/**
	 * Push to main: a direct checkout's workspace branch, pushed to origin by a person. Yard never pushes it by itself.
	 * With "Merging to main" in the workspace's Ask before it needs `confirm` (409 `ask_before` without); a push the
	 * remote refuses (branch protection, newer commits there) is 409 `push_refused`.
	 */
	async pushDirect(row: ContainerRow, actor: UserRef, repoSlug: string, confirm: boolean): Promise<ContainerRow> {
		const { links, repos } = this.deps;
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		const found = (await this.reposOf(row.id)).find(({ link, repo: r }) => r.slug === repoSlug && link.dir === "");
		if (!found) throw new RequestError(404, "repo_not_found", "This project has no checkout of that repository.");
		const { link, repo: r } = found;
		if (!onWorkspaceBranch(link)) throw new RequestError(409, "not_direct", `${r.slug} is not checked out directly on the workspace branch: push it with the project's other branches.`);
		if ((await this.readOnlyRepos(ws.id)).has(r.id)) throw readOnlyError(r.fullName);
		if (!confirm && ws.askBefore.some((a) => a.kind === "merge")) throw new RequestError(409, "ask_before", `This workspace asks before merging to main. Confirm to push ${link.branch} of ${r.fullName}.`);
		const { token } = await repos.pushAuth(ws, r, actor);
		this.notePush(row.id, r.id, actor.name);
		try {
			await links.call(runnerId, "git.push", { root: { workspaceId: ws.id, scope: "worktree", container: row.slug, repo: r.slug }, auth: { token }, url: r.cloneUrl, branch: link.branch }, { timeoutMs: 10 * 60_000 });
		} catch (err) {
			if (err instanceof RequestError && err.code === "git_failed" && pushRefused(err.message)) throw new RequestError(409, "push_refused", `${r.fullName} refused the push to ${link.branch}. Move these commits to a branch and open a pull request.`, { detail: err.message.slice(0, 500) });
			throw err;
		}
		return this.refresh(row);
	}

	/**
	 * A direct checkout becomes a worktree: the runner moves its commits to the project's own branch
	 * (`containerBranch`, or the branch it was on with `direct_branch = new`) in a new worktree and puts the clone back on the workspace branch; the project then holds the clone no
	 * more. 409 `checkout_dirty` while the clone has uncommitted changes, `not_direct` for a checkout that is not
	 * direct. There is no way back to direct: a worktree's branch stays its own.
	 */
	async switchToWorktree(row: ContainerRow, repoSlug: string): Promise<ContainerRow> {
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		const found = (await this.reposOf(row.id)).find(({ link, repo: r }) => r.slug === repoSlug && link.dir === "");
		if (!found) throw new RequestError(404, "repo_not_found", "This project has no checkout of that repository.");
		const { link, repo: r } = found;
		if (link.mode !== "direct") throw new RequestError(409, "not_direct", `${r.slug} is not the repository's own checkout in this project: a worktree cannot be switched to a direct checkout.`);
		const branch = link.directBranch === "new" ? link.branch : containerBranch(row.slug);
		try {
			await this.deps.links.call(runnerId, "container.switchToWorktree", { workspaceId: ws.id, slug: row.slug, repo: r.slug, branch, base: link.base }, { timeoutMs: 15 * 60_000 });
		} catch (err) {
			if (err instanceof RequestError && (err.code === "checkout_dirty" || err.code === "branch_exists" || err.code === "repo_held")) throw new RequestError(409, err.code, err.message);
			throw err;
		}
		await this.deps.db.update(containerRepo).set({ mode: "worktree", directBranch: null, branch }).where(and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, r.id)));
		await this.deps.db.update(workspaceRepo).set({ directContainerId: null }).where(and(eq(workspaceRepo.workspaceId, ws.id), eq(workspaceRepo.repoId, r.id), eq(workspaceRepo.directContainerId, row.id)));
		return this.refresh(row);
	}

	/**
	 * Removes a checkout the project lists as unmanaged (an agent's own `git worktree add`), its branch kept. With
	 * `dryRun` nothing changes: the answer says what removing it would leave behind, for the person to confirm.
	 * 404 `worktree_not_found` for a path the project does not list, or one git no longer knows.
	 */
	async removeUnmanagedWorktree(row: ContainerRow, path: string, dryRun: true): Promise<UnmanagedWorktreeCheck>;
	async removeUnmanagedWorktree(row: ContainerRow, path: string, dryRun: false): Promise<ContainerRow>;
	async removeUnmanagedWorktree(row: ContainerRow, path: string, dryRun: boolean): Promise<UnmanagedWorktreeCheck | ContainerRow> {
		const tree = (row.unmanagedWorktrees ?? []).find((one) => one.path === path);
		if (!tree) throw new RequestError(404, "worktree_not_found", "This project lists no unmanaged checkout at that path.");
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		const own = (await this.reposOf(row.id)).find(({ link, repo: r }) => r.slug === tree.repo && link.dir === "" && link.mode !== "readonly");
		const base = own?.link.branch ?? null;
		const result = await this.deps.links.call(runnerId, "container.removeWorktree", { workspaceId: ws.id, slug: row.slug, repo: tree.repo, path, base, dryRun }, { timeoutMs: 60_000 }).catch((err) => {
			const code = err instanceof RequestError ? err.code : "";
			if (code === "worktree_not_found") throw new RequestError(404, code, err.message);
			if (code === "invalid_path") throw new RequestError(400, code, err.message);
			if (code === "unknown_method") throw new RequestError(409, "runner_outdated", "Update Yard on this computer to remove checkouts from here.");
			throw err;
		});
		if (dryRun) return { path, repo: tree.repo, branch: result.branch, base, ahead: result.ahead, dirty: result.dirty };
		if (!result.removed) throw new RequestError(409, "worktree_not_removed", "git did not remove the checkout: its folder is still there.");
		console.info(JSON.stringify({ tag: "worktree_unmanaged_removed", containerId: row.id, repo: tree.repo, path, branch: result.branch, ahead: result.ahead, dirty: result.dirty }));
		return this.refresh(row);
	}

	/** The project's own worktree of `repoSlug` (`<slug>/<repo>`), still checked out. */
	private async ownWorktree(row: ContainerRow, repoSlug: string) {
		const found = (await this.reposOf(row.id)).find(({ link, repo: r }) => r.slug === repoSlug && link.dir === "");
		if (!found) throw new RequestError(404, "repo_not_found", "This project has no checkout of that repository.");
		if (found.link.mode !== "worktree") throw new RequestError(409, "not_worktree", `${found.repo.slug} is not a worktree in this project.`);
		if (found.link.stats?.removed) throw new RequestError(409, "worktree_removed", `The worktree of ${found.repo.slug} was removed.`);
		return found;
	}

	/**
	 * Renames the branch of a project's worktree (`git branch -m`). Only before it is pushed: 409 `branch_pushed` once
	 * it has a pull request or an upstream, 409 `branch_exists` when another project or git already has the name.
	 */
	async renameWorktreeBranch(row: ContainerRow, repoSlug: string, to: string): Promise<ContainerRow> {
		const branch = to.trim();
		if (!isGitBranchName(branch)) throw new RequestError(400, "invalid_branch", "That is not a branch name git accepts.");
		const { link, repo: r } = await this.ownWorktree(row, repoSlug);
		if (branch === link.branch) return row;
		if (link.prNumber) throw new RequestError(409, "branch_pushed", "This branch has a pull request: it can no longer be renamed.");
		const taken = await this.deps.db.select({ containerId: containerRepo.containerId }).from(containerRepo).where(and(eq(containerRepo.repoId, r.id), eq(containerRepo.branch, branch)));
		if (taken.some((x) => x.containerId !== row.id)) throw new RequestError(409, "branch_exists", `Another project already uses ${branch}.`);
		const ws = await this.workspaceOf(row);
		const result = await this.deps.links.call(this.runnerOf(ws), "container.renameBranch", { workspaceId: ws.id, slug: row.slug, repo: r.slug, from: link.branch, to: branch }, { timeoutMs: 60_000 });
		if (!result.renamed) {
			if (result.reason === "exists") throw new RequestError(409, "branch_exists", `The repository already has a branch ${branch}.`);
			if (result.reason === "pushed") throw new RequestError(409, "branch_pushed", "This branch was pushed: it can no longer be renamed.");
			throw new RequestError(409, "branch_not_renamed", `git did not rename the branch (${result.reason ?? "unknown"}).`);
		}
		await this.deps.db.update(containerRepo).set({ branch }).where(and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, r.id), eq(containerRepo.dir, link.dir)));
		this.deps.broker.publish(`ws:${ws.id}`, "git.changed", { workspaceId: ws.id, container: row.slug, repo: r.slug });
		console.info(JSON.stringify({ tag: "worktree_branch_renamed", containerId: row.id, repo: r.slug, from: link.branch, to: branch }));
		return this.refresh(row);
	}

	/**
	 * Removes the checkout of a project's worktree, its branch kept (working on the project checks it out again).
	 * 409 `worktree_dirty` while it has uncommitted files, unless `force`.
	 */
	async removeOwnWorktree(row: ContainerRow, repoSlug: string, force: boolean): Promise<ContainerRow> {
		const fresh = await this.refresh(row);
		const { link, repo: r } = await this.ownWorktree(fresh, repoSlug);
		if (!force && (link.stats?.dirty ?? 0) > 0) throw new RequestError(409, "worktree_dirty", `The worktree of ${r.slug} has uncommitted files: removing it loses them.`);
		const ws = await this.workspaceOf(fresh);
		await this.deps.links.call(this.runnerOf(ws), "container.dropWorktrees", { workspaceId: ws.id, slug: fresh.slug, repos: [{ slug: r.slug, branch: link.branch, deleteBranch: false }] }, { timeoutMs: 5 * 60_000 });
		const stats = link.stats ?? { additions: 0, deletions: 0, commits: 0, dirty: 0, pushed: false, unpushed: 0 };
		await this.deps.db.update(containerRepo).set({ stats: { ...stats, removed: true } }).where(and(eq(containerRepo.containerId, fresh.id), eq(containerRepo.repoId, r.id), eq(containerRepo.dir, link.dir)));
		console.info(JSON.stringify({ tag: "worktree_removed", containerId: fresh.id, repo: r.slug, branch: link.branch, dirty: link.stats?.dirty ?? 0 }));
		const next = (await this.byId(fresh.id)) ?? fresh;
		this.announce(next);
		return next;
	}

	/** Opens a pull request, as the caller, for every pushed branch that has none. */
	async openPrs(row: ContainerRow, actor: UserRef, input: { title?: string; body?: string; allowOpenCriteria?: boolean }): Promise<ContainerRow> {
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		const { token } = await this.deps.githubUsers.actor(actor);
		await this.refresh(row);
		// Opening them with criteria open is a choice someone confirms: they open as drafts.
		const open = await this.openNow(row);
		if (open.count > 0 && !input.allowOpenCriteria) throw new RequestError(409, "criteria_open", `${open.sentence}. Pull requests open as drafts until they are ticked or accepted.`);
		const opened = await this.openPulls(row, ws, runnerId, actor, token, input, false);
		if (!opened.length) throw new RequestError(409, "nothing_to_open", "There is no pushed branch without a pull request. Push the changes first.");
		const next = await this.byId(row.id);
		this.announce(next!);
		return next!;
	}

	/**
	 * One pull request per pushed branch that has none, as `actor`. Without a description from the caller, each one
	 * lists its commits; only when the workspace opts in (`prProjectContext`) does it also say where it comes from
	 * (the project in Yard), what the agent said in the chat, and the spec. When the project spans several
	 * repositories, every one of its pull requests lists the others.
	 */
	protected async openPulls(row: ContainerRow, ws: WorkspaceRow, runnerId: string, actor: UserRef, token: string, input: { title?: string; body?: string }, automatic: boolean): Promise<{ fullName: string; number: number; url: string; draft: boolean }[]> {
		const { links, rooms, env } = this.deps;
		const locked = await this.readOnlyRepos(ws.id);
		const all = await this.reposOf(row.id);
		const waiting = all.filter(({ link, repo: r }) => link.mode === "worktree" && link.stats?.pushed && link.prState !== "open" && link.prState !== "merged" && !locked.has(r.id));
		if (!waiting.length) return [];
		// Where it comes from, the chat and the spec are only written when the workspace asks for them.
		const context = ws.prProjectContext;
		const spec = context ? await rooms.read(docIds.container(ws.id, row.slug), runnerId, (doc) => fragmentToMarkdown(doc.getXmlFragment(SPEC_FRAGMENT))) : "";
		const report = input.body === undefined && context ? await this.agentReport(row.id) : "";
		const where = context ? `${env.PUBLIC_WEB_URL.replace(/\/$/, "")}${await this.href(row)}` : "";
		// Criteria still open (and not accepted): the pull requests are drafts, and say which ones first.
		const criteria = await this.openNow(row);
		const draft = criteria.count > 0;
		// A ranked spec lists its open shoulds and nice-to-haves as well, without making the pull request a draft.
		const listed = draft || (criteria.ranked && !criteria.accepted) ? criteria.open : [];
		const opened: { fullName: string; number: number; url: string; draft: boolean }[] = [];
		// References written as `[[code:…]]` mean nothing on GitHub: they become links to the files at the base branch.
		const linked = (await this.reposOf(row.id)).map(({ link, repo: r }) => ({ slug: r.slug, fullName: r.fullName, branch: link.base.replace(/^origin\//, "") || r.defaultBranch }));
		for (const { link, repo: r } of waiting) {
			const base = link.base.replace(/^origin\//, "") || r.defaultBranch;
			let body = input.body;
			if (body === undefined) {
				const log = await links.call(runnerId, "git.log", { root: { workspaceId: ws.id, scope: "worktree", container: row.slug, repo: r.slug }, limit: 50, range: `${link.base}..HEAD` });
				const stats = link.stats!;
				body = [
					context ? `From the project [${row.title}](${where}) in the Yard workspace “${ws.name}”.${automatic ? ` Pushed and opened automatically when the agent finished, as ${actor.name}.` : ""}` : "",
					report ? `## Summary\n\n${report}` : "",
					log.commits.length ? `## Commits\n\n${stats.commits} ${stats.commits === 1 ? "commit" : "commits"} on \`${link.branch}\` against \`${base}\`, +${stats.additions} −${stats.deletions}.\n\n${log.commits.map((c) => `- ${c.message.split("\n")[0]}`).join("\n")}` : "",
					spec.trim()
						? `<details>\n<summary>Spec</summary>\n\n${spec.trim().slice(0, 12_000)}\n\n</details>`
						: context && row.instructions.trim()
							? `<details>\n<summary>Request</summary>\n\n${row.instructions.trim().slice(0, 4_000)}\n\n</details>`
							: "",
				]
					.filter(Boolean)
					.join("\n\n");
			}
			// The agent's failed test runs here, and what they did on the base branch: from Yard, not from what the agent copied.
			const text = withBaseResults(referencesToGithub(body, linked), await this.deps.testRuns.forPull(row.id, r.slug));
			const pr = await openPull(env, token, { fullName: pullsRepo(r), branch: pullHead(r, link.branch), base, title: partTitle(input.title ?? row.title, link, all), body: listed.length || row.criteriaSkipped.length ? withOpenCriteria(text, listed, row.criteriaSkipped, criteria.ranked) : text, draft });
			await this.setPr(row, r, link, pr, { name: actor.name, onGitHub: false });
			opened.push({ fullName: pullsRepo(r), number: pr.number, url: pr.url, draft: pr.draft });
		}
		await this.linkPulls(row, token).catch((err) => console.error(JSON.stringify({ tag: "pr_link_failed", containerId: row.id, error: String(err instanceof Error ? err.message : err) })));
		return opened;
	}

	/** What the agent said when it last finished work in this project: its own summary of the change, for the pull request. */
	private async agentReport(containerId: string): Promise<string> {
		const rows = await this.deps.db
			.select({ text: chatMessage.text, meta: chatMessage.meta })
			.from(chatMessage)
			.innerJoin(chat, eq(chat.id, chatMessage.chatId))
			.where(and(eq(chat.containerId, containerId), eq(chatMessage.role, "agent")))
			.orderBy(desc(chatMessage.createdAt), desc(chatMessage.seq))
			.limit(20);
		const last = rows.find((m) => m.meta.mode === "implement" && !m.meta.error && !m.meta.cancelled && !m.meta.questions?.length && m.text.trim());
		if (!last) return "";
		// The buttons a reply ends with are for the chat, not for a reviewer.
		const text = last.text.replace(/```json chat-(?:questions|actions)[\s\S]*?```/g, "").trim();
		return text.length > 6_000 ? `${text.slice(0, 6_000)}…` : text;
	}

	/**
	 * A project that changes several repositories has one pull request in each: every open one lists the others in
	 * its description, so a reviewer finds the rest of the change. Run again whenever one is opened.
	 */
	private async linkPulls(row: ContainerRow, token: string): Promise<void> {
		const { env } = this.deps;
		const all = (await this.reposOf(row.id)).filter(({ link }) => link.mode === "worktree" && link.prNumber && link.prUrl && link.prState !== "closed");
		if (all.length < 2) return;
		for (const { link, repo: r } of all) {
			if (link.prState !== "open") continue;
			const related = all.filter((o) => o.repo.id !== r.id).map((o) => ({ fullName: pullsRepo(o.repo), number: o.link.prNumber!, url: o.link.prUrl! }));
			const body = await pullBody(env, token, pullsRepo(r), link.prNumber!);
			const next = withRelatedPulls(body, related);
			if (next !== body) await setPullBody(env, token, pullsRepo(r), link.prNumber!, next);
		}
	}

	/**
	 * Merges every open pull request of the project, or none. `known` is whether each can be merged (by repository
	 * id), when the caller has just asked GitHub (the merge queue): those are not asked again.
	 */
	async mergePrs(row: ContainerRow, actor: UserRef, method: "merge" | "squash" | "rebase", known?: Map<string, Mergeable>): Promise<ContainerRow> {
		const { env, githubUsers } = this.deps;
		// An open item that `blocks` this one's merge (`gates_merge`), in this project or another, holds it (W16).
		const blockers = await containerMergeBlockers(this.deps.db, row.id);
		if (blockers.length) throw new RequestError(409, "merge_blocked", mergeBlockedLine(blockers));
		const { token } = await githubUsers.actor(actor);
		// Work the agent left running in the box still changes files, though no turn is live.
		if (this.deps.chats.busy(row.id) || (await this.deps.chats.containerWaitsOn(row.id)).length > 0) throw new RequestError(409, "agent_running", "The agent is still working in this project. Merge when it has finished, or stop it first.");
		// All or nothing: every open pull request is asked first, so a project is never left half merged.
		const open = (await this.reposOf(row.id)).filter(({ link }) => link.prState === "open" && link.prNumber);
		const states: { slug: string; number: number; base: string; mergeable: Mergeable }[] = [];
		for (const { link, repo: r } of open) {
			const asked = known?.has(r.slug) ? { mergeable: known.get(r.slug)!, baseSha: undefined } : await pullMergeability(env, token, pullsRepo(r), link.prNumber!);
			const mergeable = asked.mergeable;
			if (mergeable !== link.prMergeable) await this.setPr(row, r, link, { number: link.prNumber!, url: link.prUrl ?? "", state: "open", mergeable, baseSha: asked.baseSha }, { name: actor.name, onGitHub: false });
			states.push({ slug: r.slug, number: link.prNumber!, base: link.base.replace(/^origin\//, ""), mergeable });
		}
		const conflicting = states.filter((s) => s.mergeable === "conflicting");
		const undecided = states.filter((s) => s.mergeable === "unknown");
		if (conflicting.length || undecided.length) {
			this.announce(row);
			const name = (s: (typeof states)[number]) => `${s.slug} #${s.number}`;
			if (conflicting.length) throw new RequestError(409, "pr_conflicts", `${conflicting.map(name).join(", ")} ${conflicting.length === 1 ? "conflicts" : "conflict"} with ${[...new Set(conflicting.map((s) => s.base))].join(", ")}. Nothing was merged. Resolve the conflicts and push, then merge.`);
			throw new RequestError(409, "pr_checking", `GitHub is still checking whether ${undecided.map(name).join(", ")} can be merged. Nothing was merged; try again in a moment.`);
		}
		let merged = 0;
		for (const { link, repo: r } of open) {
			await mergePull(env, token, pullsRepo(r), link.prNumber!, method);
			await this.setPr(row, r, link, { number: link.prNumber!, url: link.prUrl ?? "", state: "merged" }, { name: actor.name, onGitHub: false });
			merged++;
			// What follows it moves onto its base before it is merged itself.
			await this.syncFollowUps((await this.byId(row.id)) ?? row, actor);
		}
		if (!merged) throw new RequestError(409, "nothing_to_merge", "There is no open pull request to merge.");
		await this.cleanupWorktrees(row, "merged");
		const next = await this.byId(row.id);
		this.announce(next!);
		return next!;
	}

	/** The order a project's worktrees deploy in: `slugs` first first, numbered from 1. Those not named keep theirs, after them. */
	async setRepoOrder(row: ContainerRow, slugs: string[]): Promise<ContainerRow> {
		const rows = await this.reposOf(row.id);
		for (const slug of slugs) if (!rows.some((r) => r.repo.slug === slug)) throw new RequestError(404, "repo_not_found", `This project has no worktree ${slug}.`);
		const order = [...slugs, ...rows.map((r) => r.repo.slug).filter((slug) => !slugs.includes(slug))];
		for (const [i, slug] of order.entries()) await this.deps.db.update(containerRepo).set({ deployOrder: i + 1 }).where(eq(containerRepo.id, rows.find((r) => r.repo.slug === slug)!.link.id));
		this.announce(row);
		return (await this.byId(row.id)) ?? row;
	}

	/**
	 * A follow-up worktree: a new branch on top of a worktree's, checked out beside it, whose pull request goes into that
	 * branch. The branch is pushed first, so the new one has it to start from.
	 */
	async addFollowUp(row: ContainerRow, actor: UserRef, linkId: string): Promise<ContainerRow> {
		const { db, links, githubUsers, env } = this.deps;
		if (row.closedAt || row.deletedAt || row.status === "creating") throw new RequestError(409, "invalid_transition", "A follow-up can be added while the project is open and set up.");
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		let rows = await this.reposOf(row.id);
		const parent = rows.find((r) => r.link.id === linkId);
		if (!parent) throw new RequestError(404, "repo_not_found", "This project has no such worktree.");
		if (parent.link.mode !== "worktree" || parent.link.stats?.removed) throw new RequestError(409, "not_a_worktree", "A follow-up builds on a worktree that is checked out.");
		if (parent.link.prState === "merged") throw new RequestError(409, "already_merged", "That branch is merged: start the next work from its base.");
		if (rows.some((r) => r.link.followsId === linkId)) throw new RequestError(409, "has_follow_up", "This worktree already has a follow-up. Add one to the last of them.");
		const fresh = await this.refresh(row);
		rows = await this.reposOf(row.id);
		const current = rows.find((r) => r.link.id === linkId)!;
		if (!current.link.stats?.commits) throw new RequestError(409, "nothing_to_follow", "This branch has no commits yet, so there is nothing to follow up on.");
		if (current.link.stats.dirty > 0) throw new RequestError(409, "uncommitted_changes", "Commit or discard the changes on this branch first.");
		if (!current.link.stats.pushed || current.link.stats.unpushed > 0) await this.push(fresh, actor);
		const head = (await this.reposOf(row.id)).find((r) => r.link.id === linkId)!.link.stats?.head ?? (await links.call(runnerId, "git.log", { root: { workspaceId: ws.id, scope: "worktree", container: row.slug, repo: current.repo.slug }, limit: 1 })).commits[0]?.sha ?? null;
		const partOfParent = current.link.part ?? 1;
		const part = partOfParent + 1;
		const main = mainWorktreeSlug(current.repo.slug);
		const dir = followUpDir(main, part);
		const branch = uniqueBranch(`${current.link.branch.replace(/-part-\d+$/, "")}-part-${part}`, (b) => rows.some((r) => r.link.branch === b)) ?? `${current.link.branch}-${part}`;
		const other = await this.branchHolder(ws.id, current.link.repoId, branch, row.id);
		if (other) throw new RequestError(409, "branch_in_use", `“${other.title}” already works on ${branch}.`);
		const base = `origin/${current.link.branch}`;
		await db.update(containerRepo).set({ part: partOfParent }).where(eq(containerRepo.id, linkId));
		const [made] = await db.insert(containerRepo).values({ containerId: row.id, repoId: current.link.repoId, mode: "worktree", branch, base, dir, followsId: linkId, followsSha: head, part, deployOrder: current.link.deployOrder }).returning();
		try {
			await this.deps.repos.sync(ws, current.repo, actor.id);
			await links.call(runnerId, "container.attachRepos", { workspaceId: ws.id, slug: row.slug, repos: [{ slug: dir, mode: "worktree", branch, base }] }, { timeoutMs: 15 * 60_000 });
		} catch (err) {
			await db.delete(containerRepo).where(eq(containerRepo.id, made!.id));
			throw err;
		}
		// The chain's titles say how long it is now.
		const token = await githubUsers.token(actor.id).catch(() => null);
		if (token) {
			const chain = await this.reposOf(row.id);
			for (const r of chain) if (r.link.repoId === current.link.repoId && r.link.prState === "open" && r.link.prNumber) await updatePull(env, token, pullsRepo(r.repo), r.link.prNumber, { title: partTitle(row.title, r.link, chain) }).catch((err) => console.warn(JSON.stringify({ tag: "pr_title_failed", error: String(err) })));
		}
		this.deps.broker.publish(`ws:${ws.id}`, "git.changed", { workspaceId: ws.id, container: row.slug, repo: dir });
		return this.refresh((await this.byId(row.id)) ?? row);
	}

	/** Whether a follow-up moves by itself when the branch it follows changes. */
	async setFollowUpRebase(row: ContainerRow, linkId: string, autoRebase: boolean): Promise<ContainerRow> {
		const [done] = await this.deps.db.update(containerRepo).set({ autoRebase }).where(and(eq(containerRepo.id, linkId), eq(containerRepo.containerId, row.id), isNotNull(containerRepo.followsId))).returning({ id: containerRepo.id });
		if (!done) throw new RequestError(404, "repo_not_found", "This project has no such follow-up.");
		this.announce(row);
		return (await this.byId(row.id)) ?? row;
	}

	/**
	 * Keeps follow-up branches on what they follow: when it changes they are rebased and pushed with a lease, and when it
	 * merges they move onto its base, with their pull request. Only follow-up branches are ever rewritten. Never while the
	 * agent works in the project. A conflict goes to the agent, as a merge's does.
	 */
	async syncFollowUps(row: ContainerRow, by?: UserRef): Promise<void> {
		const { db, links, env, githubUsers, chats } = this.deps;
		const rows = await this.reposOf(row.id);
		const followers = rows.filter((r) => r.link.followsId && r.link.autoRebase && r.link.mode === "worktree" && !r.link.stats?.removed);
		if (!followers.length || row.closedAt) return;
		if (chats.busy(row.id)) return;
		const ws = await this.workspaceOf(row);
		if (!ws.runnerId || !links.isOnline(ws.runnerId)) return;
		const actor = by ?? (await this.projectPerson(row));
		if (!actor) return;
		const git = await githubUsers.actor(actor).catch(() => null);
		if (!git) return;
		const author = await githubUsers.author(actor);
		for (const follower of followers) {
			// What it follows: a worktree of this project, or (a sub-project's) one of its parent project's.
			const parent = rows.find((r) => r.link.id === follower.link.followsId) ?? (await this.linkById(follower.link.followsId!));
			if (!parent) continue;
			const merged = parent.link.prState === "merged";
			const parentHead = parent.link.stats?.head ?? null;
			if (!merged && (!parentHead || parentHead === follower.link.followsSha)) continue;
			if (!follower.link.followsSha) continue;
			const root = { workspaceId: ws.id, scope: "worktree" as const, container: row.slug, repo: follower.repo.slug };
			const onto = merged ? parent.link.base : parentHead!;
			const result = await links.call(ws.runnerId, "git.rebaseFollowUp", { root, onto, upstream: follower.link.followsSha, branch: follower.link.branch, author, auth: { token: git.token }, url: follower.repo.cloneUrl }, { timeoutMs: 15 * 60_000 });
			if (result.result === "busy") continue;
			if (result.result === "conflict") {
				// Told once: the agent merges it by hand, and that is what the branch is on from then on.
				await db.update(containerRepo).set({ followsSha: merged ? null : parentHead, ...(merged ? { followsId: parent.link.followsId, base: parent.link.base } : {}) }).where(eq(containerRepo.id, follower.link.id));
				const chatRow = await chats.primary(row.workspaceId, row.id, row.createdBy);
				await chats.send(chatRow, actor, { text: buildConflictPrompt({ dir: follower.repo.slug, branch: follower.link.branch, base: onto === parentHead ? parent.link.branch : parent.link.base, files: result.files, inProgress: false }) }, "implement");
				continue;
			}
			if (merged) {
				await db.update(containerRepo).set({ base: parent.link.base, followsId: parent.link.followsId, followsSha: parent.link.followsSha }).where(eq(containerRepo.id, follower.link.id));
				if (follower.link.prState === "open" && follower.link.prNumber) await updatePull(env, git.token, pullsRepo(follower.repo), follower.link.prNumber, { base: parent.link.base.replace(/^origin\//, "") }).catch((err) => console.warn(JSON.stringify({ tag: "pr_base_failed", error: String(err) })));
			} else await db.update(containerRepo).set({ followsSha: parentHead }).where(eq(containerRepo.id, follower.link.id));
			this.deps.broker.publish(`ws:${ws.id}`, "git.changed", { workspaceId: ws.id, container: row.slug, repo: follower.repo.slug });
		}
	}

	/** A worktree of any project, by its id (`container_repo.id`), as `repoRows` gives it. */
	private async linkById(linkId: string) {
		const [found] = await this.deps.db.select({ link: containerRepo, repo }).from(containerRepo).innerJoin(repo, eq(repo.id, containerRepo.repoId)).where(eq(containerRepo.id, linkId));
		return found ? { link: found.link, repo: found.link.dir ? { ...found.repo, slug: found.link.dir } : found.repo } : undefined;
	}

	/**
	 * The open sub-projects whose worktrees follow one of this project's (`followsId`, set when they were made from its
	 * branch): each is synced as `syncFollowUps` does its own follow-ups, so it is rebased when this branch moves and
	 * moves onto the base when it merges. Each one waits while its own agent works.
	 */
	async syncChildren(row: ContainerRow): Promise<void> {
		const { db } = this.deps;
		const own = (await db.select({ id: containerRepo.id }).from(containerRepo).where(eq(containerRepo.containerId, row.id))).map((r) => r.id);
		if (!own.length) return;
		const following = await db.selectDistinct({ id: containerRepo.containerId }).from(containerRepo).where(and(inArray(containerRepo.followsId, own), ne(containerRepo.containerId, row.id)));
		for (const { id } of following) {
			const child = await this.byId(id);
			if (child && !child.closedAt) await this.syncFollowUps(child).catch((err) => console.warn(JSON.stringify({ tag: "child_sync_failed", containerId: id, error: String(err instanceof Error ? err.message : err) })));
		}
	}

	/** Who Yard acts as when no one pressed anything: who started the work, else who made the project. */
	private async projectPerson(row: ContainerRow): Promise<UserRef | null> {
		const id = row.startedBy ?? row.createdBy;
		if (!id) return null;
		const [person] = await this.deps.db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, id));
		return person ?? null;
	}

	/**
	 * Records a pull request opened or merged outside the Done bar (from a worktree's own Git card, or GitHub's
	 * webhook). `by` is who did it, when that is known.
	 */
	async recordPr(workspaceId: string, slug: string, repoId: string, pr: PrUpdate, by: { name: string | null; onGitHub: boolean } = { name: null, onGitHub: true }, branch?: string): Promise<void> {
		const row = await this.bySlug(workspaceId, slug);
		if (!row) return;
		const ofRepo = (await this.reposOf(row.id)).filter((r) => r.repo.id === repoId);
		// A repository can be here twice, with a follow-up: its pull request or its branch tells which.
		const found = ofRepo.find((r) => r.link.prNumber === pr.number) ?? (branch ? ofRepo.find((r) => r.link.branch === branch) : undefined) ?? ofRepo.find((r) => !r.link.dir);
		if (!found) return;
		await this.setPr(row, found.repo, found.link, pr, by);
		if (pr.state === "merged") {
			await this.syncFollowUps(row).catch((err) => console.warn(JSON.stringify({ tag: "follow_up_sync_failed", containerId: row.id, error: String(err instanceof Error ? err.message : err) })));
			await this.syncChildren(row);
		}
		if (pr.state === "merged") await this.cleanupWorktrees(row, "merged");
		this.announce(row);
	}

	/**
	 * Stores what is known about a branch's pull request, and says in the project's chats what changed: opened,
	 * merged, closed, reopened, or now in conflict. Only a change of the stored row is said, so the same merge noticed
	 * from a button, the webhook and the sweep is one line. A conflict is said once per base commit (`conflictBaseSha`):
	 * a push or a sync that finds it again on the same base says nothing.
	 */
	private async setPr(row: ContainerRow, r: { id: string; slug: string; fullName: string }, link: { branch: string; base: string; dir: string }, pr: PrUpdate, by: { name: string | null; onGitHub: boolean }): Promise<void> {
		const where = and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, r.id), eq(containerRepo.dir, link.dir));
		const found = await this.deps.db.transaction(async (tx) => {
			const [old] = await tx.select({ prNumber: containerRepo.prNumber, prState: containerRepo.prState, prMergeable: containerRepo.prMergeable, conflictBaseSha: containerRepo.conflictBaseSha }).from(containerRepo).where(where).for("update");
			if (!old) return null;
			// A merged pull request stays merged. "Open" for the same one is an answer GitHub gave before the merge, written
			// after it (a read of the project that looked the pull request up while the merge queue was merging it).
			if (old.prState === "merged" && old.prNumber === pr.number && pr.state !== "merged") return null;
			const reported = old.prNumber === pr.number ? old.conflictBaseSha : null;
			const conflict = conflictNotice(reported, pr);
			await tx
				.update(containerRepo)
				.set({ prNumber: pr.number, prUrl: pr.url, prState: pr.state, ...(pr.mergeable !== undefined ? { prMergeable: pr.mergeable } : {}), ...(pr.draft !== undefined ? { prDraft: pr.draft } : {}), conflictBaseSha: conflict.stored })
				.where(where);
			return { old, conflict };
		});
		if (!found) return;
		const before = found.old;
		if (before.prState !== pr.state || before.prNumber !== pr.number) for (const hook of this.prChanged) hook(row);
		const base = link.base.replace(/^origin\//, "");
		const event = (kind: ChatGitEvent["kind"]): ChatGitEvent => ({ kind, repo: r.slug, branch: link.branch, base, number: pr.number, url: pr.url || undefined, by: by.name, onGitHub: by.onGitHub });
		const samePr = before.prNumber === pr.number;
		if (!samePr || !before.prState) {
			if (pr.state === "open") await this.gitEvent(row, event("pr_opened"));
			else if (pr.state === "merged") await this.gitEvent(row, event("pr_merged"));
		} else if (before.prState !== pr.state) {
			const kind = pr.state === "merged" ? "pr_merged" : pr.state === "closed" ? "pr_closed" : "pr_reopened";
			await this.gitEvent(row, event(kind));
		}
		// Conflicts are noticed, not done by anyone.
		if (found.conflict.notice) await this.gitEvent(row, { ...event("pr_conflicting"), by: null, onGitHub: false });
		if (pr.state === "merged" && (!samePr || before.prState !== "merged")) {
			// The base branch moved: the workspace's copy follows now rather than on GitHub's push webhook, which may not
			// be set up, and the workspace's apps restart from it (`Repos.headChanged`). Not awaited: a fetch takes a while.
			void this.deps.repos.syncPushed(r.fullName, base).catch(() => {});
			await this.afterMerge(row, by.name);
		}
	}

	/**
	 * A pull request of the project was merged: once every branch with work on it is merged, the feedback the project
	 * was made from is done and archived.
	 */
	private async afterMerge(row: ContainerRow, byName: string | null): Promise<void> {
		const shipped = (await this.reposOf(row.id)).filter(({ link }) => link.mode === "worktree" && (link.prNumber || (link.stats?.commits ?? 0) > 0));
		if (shipped.length && shipped.every(({ link }) => link.prState === "merged")) await markMergedFrom(this.deps, row, byName ? { id: null, name: byName } : null);
	}

	/**
	 * Whether the project's chats already say that this pull request has conflicts: the latest line about the
	 * repository's branch (a push, or a line about this pull request) is that conflict line. A push in between means it is new.
	 */
	async conflictSaid(row: ContainerRow, repoSlug: string, number: number): Promise<boolean> {
		const lines = await this.deps.db
			.select({ meta: chatMessage.meta })
			.from(chatMessage)
			.innerJoin(chat, eq(chat.id, chatMessage.chatId))
			.where(and(eq(chat.containerId, row.id), eq(chatMessage.role, "system"), sql`${chatMessage.meta}->'git'->>'repo' = ${repoSlug}`))
			.orderBy(desc(chatMessage.createdAt), desc(chatMessage.seq))
			.limit(20);
		const last = lines.map((l) => l.meta.git!).find((g) => g.kind === "pushed" || g.number === number);
		return last?.kind === "pr_conflicting" && last.number === number;
	}

	/** A line in the project's chats. Never fails what it reports on. */
	protected async gitEvent(row: ContainerRow, event: ChatGitEvent): Promise<void> {
		// A push or a pull request opened while criteria are open says which ones.
		if ((event.kind === "pushed" || event.kind === "pr_opened") && !event.openCriteria) {
			const open = await this.openNow(row).catch(() => null);
			if (open?.sentence) event = { ...event, openCriteria: open.sentence };
		}
		await this.deps.chats.postGitEvent(row.workspaceId, row.id, event).catch((err) => console.warn(JSON.stringify({ tag: "git_event_failed", containerId: row.id, kind: event.kind, error: String(err) })));
	}

	/** Someone is pushing this branch from Yard: the push line names them. */
	private notePush(containerId: string, repoId: string, name: string): void {
		this.pushers.set(`${containerId}:${repoId}`, { name, at: Date.now() });
	}

	/** A worktree's own Git card pushed: measured now, so the push is said in the chats with who did it. */
	async afterWorktreePush(workspaceId: string, slug: string, repoId: string, actorName: string): Promise<void> {
		const row = await this.bySlug(workspaceId, slug);
		if (!row) return;
		this.notePush(row.id, repoId, actorName);
		await this.refresh(row).catch(() => {});
	}

	/** Looks pull requests up again on GitHub (someone may have merged or closed one there). */
	async syncPrs(row: ContainerRow, actorId: string, options: { retryMs?: number; recheck?: false } = {}): Promise<{ undecided: boolean; changed: boolean }> {
		const { env, githubUsers } = this.deps;
		const token = await githubUsers.token(actorId).catch(() => null);
		if (!token) return { undecided: false, changed: false };
		let mergedNow = false;
		let undecided = false;
		let changed = false;
		for (const { link, repo: r } of await this.reposOf(row.id)) {
			if (link.mode !== "worktree" || !link.prNumber) continue;
			const pr = await findPull(env, token, pullsRepo(r), pullHead(r, link.branch)).catch(() => null);
			if (!pr) continue;
			// Whether an open one can be merged changes with every push to either branch: asked each time. Reads are not held up
			// by GitHub still computing it (`unknown` is shown as "Checking…" and asked again), a push waits once.
			const asked = pr.state === "open" ? await pullMergeability(env, token, pullsRepo(r), pr.number, options.retryMs ?? 0).catch(() => ({ mergeable: link.prMergeable ?? ("unknown" as const), baseSha: undefined })) : null;
			const mergeable = asked?.mergeable ?? null;
			undecided ||= mergeable === "unknown";
			if (pr.state === link.prState && pr.number === link.prNumber && mergeable === link.prMergeable && pr.draft === link.prDraft) continue;
			await this.setPr(row, r, link, { ...pr, mergeable, baseSha: asked?.baseSha }, { name: null, onGitHub: true });
			changed = true;
			mergedNow ||= pr.state === "merged";
		}
		// Merged on GitHub itself: the same clean-up as merging from here.
		if (mergedNow) await this.cleanupWorktrees(row, "merged");
		if (undecided && options.recheck !== false) this.prRecheck.soon(row.id, actorId);
		return { undecided, changed };
	}
}
