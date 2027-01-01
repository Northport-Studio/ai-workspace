import { newId, RequestError } from "@yard/shared";
import { buildConflictPrompt } from "@yard/shared/chat";
import { and, desc, eq } from "drizzle-orm";
import { chatMessage, containerRepo, user, workspace } from "../../db/schema/index.ts";
import type { TurnEnd } from "../chat/engine.ts";
import type { ContainerRow } from "../containers.ts";
import { ensureBranch, type Mergeable, pullChecks, pullState, type PullState, updatePull } from "../github/pulls.ts";
import { budgetOf, GithubRateLimitError } from "../github/rate-limit.ts";
import { GithubError } from "../github/rest.ts";
import { containerMergeBlockers, mergeBlockedLine } from "../items/relations.ts";
import { pullsRepo } from "../repos.ts";
import { MergeQueueBase } from "./base.ts";
import { type ItemRow, MAX_ATTEMPTS, MAX_ERRORS, MAX_LIMIT_WAIT_MS, MAX_SECONDARY_LIMITS, renumberedLine, RESERVE, type Step, type UserRef } from "./helpers.ts";

/** Advancing the merge queue: one step of its front item at a time, conflicts resolved by the project's agent. */
export abstract class MergeQueueSteps extends MergeQueueBase {
	/**
	 * Advances the workspace's queue after `delayMs` (at once by default). A sooner wake replaces a later one, but
	 * none comes before a rate-limit hold ends.
	 */
	kick(workspaceId: string, delayMs = 0): void {
		if (this.stopped) return;
		const hold = this.holds.get(workspaceId) ?? 0;
		if (hold <= Date.now()) this.holds.delete(workspaceId);
		const at = Math.max(Date.now() + delayMs, hold);
		delayMs = at - Date.now();
		const existing = this.timers.get(workspaceId);
		if (existing && existing.at <= at && existing.at >= hold) return;
		if (existing) clearTimeout(existing.timer);
		const timer = setTimeout(() => {
			this.timers.delete(workspaceId);
			void this.advance(workspaceId);
		}, delayMs);
		timer.unref?.();
		this.timers.set(workspaceId, { at, timer });
	}

	/** Works through the front of the workspace's queue until it has to wait. One run per workspace at a time. */
	async advance(workspaceId: string): Promise<void> {
		if (this.stopped) return;
		if (this.running.has(workspaceId)) {
			this.again.add(workspaceId);
			return;
		}
		this.running.add(workspaceId);
		try {
			do {
				this.again.delete(workspaceId);
				await this.deps.cluster.leader(`merge-queue:${workspaceId}`, () => this.run(workspaceId));
			} while (this.again.has(workspaceId) && !this.stopped);
		} catch (err) {
			console.error(JSON.stringify({ tag: "merge_queue_advance_failed", workspaceId, error: String(err) }));
		} finally {
			this.running.delete(workspaceId);
		}
	}

	private async run(workspaceId: string): Promise<void> {
		for (let guard = 0; guard < 100 && !this.stopped; guard++) {
			// Paused: `resume` wakes it.
			if (await this.pausedAt(workspaceId)) return;
			const [item] = await this.active(workspaceId);
			if (!item) return;
			let step: Step;
			this.doing.delete(item.id);
			try {
				step = await this.step(item);
				this.errors.delete(item.id);
				this.secondaryLimits.delete(item.id);
			} catch (err) {
				step = await this.failed(item, err);
			}
			if (step === "wait") return;
		}
	}

	/**
	 * An unexpected error in a step: a refusal (a 4xx of Yard's, or GitHub's 422 "Validation Failed") fails the item at
	 * once, saying which step failed and why; a hiccup (GitHub's 5xx, the network) is tried again a few times. The
	 * runner going away (restarting, updating) is no fault of the item: it waits for the runner, however long.
	 */
	private async failed(item: ItemRow, err: unknown): Promise<Step> {
		const { containers, db, links } = this.deps;
		const row = await containers.byId(item.containerId);
		const message = (err instanceof Error ? err.message : String(err)).slice(0, 400);
		const code = err instanceof RequestError ? err.code : null;
		const [ws] = await db.select({ runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, item.workspaceId));
		if (code === "runner_offline" || code === "runner_elsewhere" || !ws?.runnerId || !links.isOnline(ws.runnerId)) {
			console.warn(JSON.stringify({ tag: "merge_queue_runner_away", itemId: item.id, state: item.state, error: message }));
			// Its return wakes the queue (`install`); the timer is for a runner that came back while this step failed.
			this.kick(item.workspaceId, this.backoff(item));
			return "wait";
		}
		if (err instanceof GithubRateLimitError) return this.rateLimited(item, row, err);
		// GitHub's 422 is a `GithubError` of status 502 for Yard's callers, but asking again gets the same answer.
		const github = err instanceof GithubError ? err : null;
		const refused = (err instanceof RequestError && err.status >= 400 && err.status < 500) || github?.githubStatus === 422;
		const count = (this.errors.get(item.id) ?? 0) + 1;
		this.errors.set(item.id, count);
		const doing = this.doing.get(item.id) ?? null;
		const githubErrors = github && github.body && typeof github.body === "object" ? (github.body as { errors?: unknown }).errors : undefined;
		console.warn(JSON.stringify({ tag: "merge_queue_step_failed", itemId: item.id, state: item.state, doing, error: message, githubStatus: github?.githubStatus, githubErrors, refused, count }));
		if (row && (refused || count >= MAX_ERRORS)) {
			const why = github ? `GitHub said: ${message}` : message;
			await this.finish(item, row, "failed", doing ? `${doing} failed: ${why}` : why);
			return "next";
		}
		this.kick(item.workspaceId, this.backoff(item));
		return "wait";
	}

	/**
	 * GitHub's rate limit for the token of the person who queued it: not the item's fault, so it is not counted as an
	 * error. The queue waits until the reset GitHub gave (and calls nothing meanwhile), saying so once in the chat.
	 * GitHub asks for a cap on retries after secondary limits: after `MAX_SECONDARY_LIMITS` in a row the item fails.
	 */
	private async rateLimited(item: ItemRow, row: ContainerRow | null, err: GithubRateLimitError): Promise<Step> {
		const now = Date.now();
		const secondary = err.kind === "secondary" ? (this.secondaryLimits.get(item.id) ?? 0) + 1 : (this.secondaryLimits.get(item.id) ?? 0);
		this.secondaryLimits.set(item.id, secondary);
		console.warn(JSON.stringify({ tag: "merge_queue_rate_limited", itemId: item.id, state: item.state, kind: err.kind, resetAt: new Date(err.resetAt).toISOString(), secondary }));
		if (row && secondary >= MAX_SECONDARY_LIMITS) {
			await this.finish(item, row, "failed", `GitHub kept refusing with its secondary rate limit (${secondary} times in a row): ${err.message.slice(0, 200)} Retry in a few minutes.`);
			return "next";
		}
		const waitMs = Math.min(Math.max(err.resetAt - now, 0) + Math.round(Math.random() * this.limitJitterMs), MAX_LIMIT_WAIT_MS);
		this.holds.set(item.workspaceId, now + waitMs);
		if (row && (this.limitSaid.get(item.id) ?? 0) <= now) {
			this.limitSaid.set(item.id, err.resetAt);
			const at = new Date(now + waitMs).toISOString().slice(11, 16);
			await this.say(row, `Merge queue: GitHub's API limit is reached; it carries on at ${at} UTC.`);
		}
		this.kick(item.workspaceId, waitMs);
		return "wait";
	}

	/** Few of the hour's GitHub requests left for the token: the queue waits for the reset, as for the limit itself. */
	private spare(token: string): void {
		const budget = budgetOf(token);
		if (budget && budget.remaining < RESERVE) throw new GithubRateLimitError(budget.resetAt, "primary", `Only ${budget.remaining} GitHub API requests are left until the limit resets.`);
	}

	private backoff(item: ItemRow): number {
		const n = this.waits.get(item.id) ?? 0;
		this.waits.set(item.id, n + 1);
		return this.backoffMs[Math.min(n, this.backoffMs.length - 1)]!;
	}

	/**
	 * GitHub said something about the front item's pull request: the queue looks again soon. A wake already coming
	 * sooner is kept, so a burst of events is one step; a longer backoff is cut short at most once a minute.
	 */
	protected nudge(workspaceId: string): void {
		const now = Date.now();
		const existing = this.timers.get(workspaceId);
		if (existing && existing.at <= now + this.webhookDelayMs) return;
		if (existing) {
			if (now - (this.shortened.get(workspaceId) ?? 0) < 60_000) return;
			this.shortened.set(workspaceId, now);
		}
		this.kick(workspaceId, this.webhookDelayMs);
	}

	/** Waits a little longer each time, then looks again. */
	private wait(item: ItemRow): Step {
		this.kick(item.workspaceId, this.backoff(item));
		return "wait";
	}

	/** One step of the item at the front of the queue. */
	private async step(item: ItemRow): Promise<Step> {
		const { db, containers, chats, links, githubUsers, env } = this.deps;
		const row = await containers.byId(item.containerId);
		if (!row) {
			await this.update(item, { state: "removed", error: "The project was deleted.", finishedAt: new Date() });
			return "next";
		}
		if (row.closedAt) {
			await this.finish(item, row, "removed", "Merge queue: the project was closed, so it left the queue.");
			return "next";
		}
		if (row.status !== "done") {
			await this.finish(item, row, "removed", "Merge queue: the project is no longer done, so it left the queue.");
			return "next";
		}
		// Blocking items (W16): an open item that `blocks` this one's merge, in any project, holds it in the queue
		// (nothing is pushed or merged meanwhile) until it is done; a merge by hand answers `merge_blocked`.
		const blockers = await containerMergeBlockers(db, row.id);
		if (blockers.length) {
			item = await this.move(item, row, "waiting", `Merge queue: ${mergeBlockedLine(blockers)}`);
			this.doing.set(item.id, `Waiting for ${blockers.map((b) => b.key).join(", ")}`);
			return this.wait(item);
		}
		const [ws] = await db.select().from(workspace).where(eq(workspace.id, row.workspaceId));
		// The runner comes back by itself, and its return wakes the queue.
		if (!ws || ws.status !== "ready" || !ws.runnerId || !links.isOnline(ws.runnerId)) return "wait";
		const [actor] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, item.queuedBy));
		if (!actor) {
			await this.finish(item, row, "failed", "The person who queued it is no longer here. Queue it again.");
			return "next";
		}

		if (item.state === "resolving") return this.whileResolving(item, row, this.ended.get(item.id) ?? null);
		// An agent at work in the project (someone's chat, or Work): its turn ending wakes the queue.
		if (chats.busy(row.id)) return "wait";

		// 1. Refresh: every open pull request is read from GitHub once, and that answer serves the whole step. Merged by
		// hand (here or on GitHub) means there is nothing left to do.
		const { token, author } = await githubUsers.actor(actor);
		this.spare(token);
		this.doing.set(item.id, "Reading the pull request");
		const locked = await containers.readOnlyRepos(ws.id);
		const pulls = new Map<string, PullState>();
		const read = async (r: { id: string; fullName: string; parent: string | null; pullsToParent: boolean }, number: number) => {
			const pr = await pullState(env, token, pullsRepo(r), number);
			pulls.set(`${r.id}:${number}`, pr);
			const heads = this.heads.get(item.id) ?? new Set();
			heads.add(pr.headSha);
			this.heads.set(item.id, heads);
			return pr;
		};
		for (const { link, repo: r } of await containers.reposOf(row.id)) {
			if (link.mode !== "worktree" || locked.has(r.id) || link.prState !== "open" || !link.prNumber) continue;
			const pr = await read(r, link.prNumber);
			if (pr.state !== link.prState || pr.number !== link.prNumber || pr.mergeable !== (link.prMergeable ?? null))
				await containers.recordPr(row.workspaceId, row.slug, r.id, { number: pr.number, url: pr.url, state: pr.state, mergeable: pr.mergeable, baseSha: pr.baseSha }, { name: null, onGitHub: true });
		}
		await containers.refresh(row).catch(() => row);
		const trees = async () => (await containers.reposOf(row.id)).filter(({ link, repo: r }) => link.mode === "worktree" && !locked.has(r.id) && ((link.stats?.commits ?? 0) > 0 || (link.stats?.dirty ?? 0) > 0 || !!link.prNumber));
		let repos = await trees();
		const unpushed = (l: (typeof repos)[number]["link"]) => !!l.stats && !l.stats.removed && l.stats.commits > 0 && !(l.stats.pushed && l.stats.unpushed === 0);
		const needsWork = (l: (typeof repos)[number]["link"]) => l.prState !== "merged" && (unpushed(l) || l.prState !== "open");
		if (repos.some((r) => r.link.prState === "merged") && !repos.some((r) => r.link.prState === "open") && !repos.some((r) => needsWork(r.link) && r.link.stats?.commits)) {
			return this.merged(item, row, "Merged by hand; the merge queue moves on.");
		}

		// 2. Prepare: everything pushed, every branch with a pull request. A merge left half done (the runner or Yard
		// restarted under it) is finished by the agent, not thrown away.
		const half = repos.find((r) => r.link.stats?.operation === "merge" && !r.link.stats.removed);
		if (half) return this.resolve(item, row, actor, { slug: half.repo.slug, branch: half.link.branch, base: half.link.base, files: half.link.stats!.conflicted ?? [] }, true);
		const dirty = repos.filter((r) => (r.link.stats?.dirty ?? 0) > 0 && !r.link.stats?.removed);
		if (dirty.length) {
			await this.finish(item, row, "failed", `${dirty.map((r) => r.repo.slug).join(", ")} ${dirty.length === 1 ? "has" : "have"} uncommitted changes. Commit or discard them, then Retry.`);
			return "next";
		}
		// Branches pushed in this step: GitHub works out again whether they merge, so what was read before is stale.
		const pushed = new Set<string>();
		if (repos.some((r) => unpushed(r.link)) || repos.some((r) => r.link.stats?.pushed && !r.link.prState)) {
			item = await this.move(item, row, "preparing");
			for (const r of repos) if (unpushed(r.link)) pushed.add(r.link.id);
			this.doing.set(item.id, "Pushing the branch");
			if (pushed.size) await containers.push(row, actor);
			repos = await trees();
			this.doing.set(item.id, "Opening the pull request");
			if (repos.some((r) => r.link.stats?.pushed && r.link.prState !== "open" && r.link.prState !== "merged")) await containers.openPrs(row, actor, {});
			repos = await trees();
		}
		const open = repos.filter((r) => r.link.prState === "open" && r.link.prNumber);
		if (!open.length) {
			if (repos.some((r) => r.link.prState === "merged")) return this.merged(item, row, "Merged by hand; the merge queue moves on.");
			await this.finish(item, row, "failed", "There is no open pull request to merge.");
			return "next";
		}

		// 2b. Target: queued to merge into another branch (a staging branch) than its base. The branch is made from the
		// base on GitHub when it is missing, and each pull request is retargeted to it; from then on it is the worktree's
		// base too, so conflicts are merged in from it. GitHub works out again whether they merge.
		if (item.into) {
			const into = item.into;
			const moving = open.filter((r) => r.link.base.replace(/^origin\//, "") !== into);
			if (moving.length) {
				item = await this.move(item, row, "preparing");
				const made: string[] = [];
				for (const r of moving) {
					const fullName = pullsRepo(r.repo);
					const from = r.link.base.replace(/^origin\//, "") || r.repo.defaultBranch;
					try {
						this.doing.set(item.id, `Making ${into} from ${from} on ${fullName}`);
						if (await ensureBranch(env, token, fullName, into, from)) made.push(`${into} was made from ${from} on ${fullName}`);
						this.doing.set(item.id, `Retargeting the pull request to ${into}`);
						await updatePull(env, token, fullName, r.link.prNumber!, { base: into });
					} catch (err) {
						// GitHub refused to move this pull request (a 422 "Validation failed", say): asking again
						// gives the same answer, so the item fails now, saying why and what to do, and the
						// pull request stays on its own base.
						if (!(err instanceof GithubError) || (err.githubStatus !== 422 && err.githubStatus !== 404)) throw err;
						const already = /no (new )?commits between/i.test(err.message);
						const what = `GitHub would not move ${r.repo.slug}'s pull request #${r.link.prNumber} from ${from} onto ${into}: ${err.message.slice(0, 300).replace(/[.\s]+$/, "")}.`;
						const next = already
							? ` Its changes are already on ${into}, so there is nothing to merge into it: remove this project from the queue, or merge it into ${from} on its own.`
							: ` It stays on ${from}. Retry, or remove this project from the queue and merge it into ${from} on its own.`;
						await this.finish(item, row, "failed", what + next);
						return "next";
					}
					await db.update(containerRepo).set({ base: `origin/${into}` }).where(eq(containerRepo.id, r.link.id));
				}
				const slugs = moving.map((r) => r.repo.slug).join(", ");
				await this.say(row, `Merge queue: ${slugs} ${moving.length === 1 ? "now merges" : "now merge"} into ${into} instead of ${moving[0]!.link.base.replace(/^origin\//, "")}${made.length ? ` (${made.join("; ")})` : ""}.`);
				this.deps.broker.publish(`ws:${ws.id}`, "git.changed", { workspaceId: ws.id, container: row.slug, repo: moving[0]!.repo.slug });
				await this.move(item, row, "waiting");
				return this.wait(item);
			}
		}

		// 3. Check: can GitHub merge every one of them? A pull request opened just now is read here, for the first time.
		const states: ((typeof open)[number] & { mergeable: Mergeable })[] = [];
		this.doing.set(item.id, "Reading the pull request");
		for (const r of open) {
			const known = pulls.get(`${r.repo.id}:${r.link.prNumber}`);
			const pr = known && known.number === r.link.prNumber ? known : await read(r.repo, r.link.prNumber!);
			states.push({ ...r, mergeable: pushed.has(r.link.id) && known ? "unknown" : (pr.mergeable ?? "unknown") });
		}
		const conflicting = states.filter((s) => s.mergeable === "conflicting");

		// 4. Conflicts: the base is merged in on the runner; what git cannot merge goes to the agent.
		if (conflicting.length) {
			// The chat already says "PR #N … has conflicts" for each of them: the queue does not say it a second time.
			let said = true;
			for (const s of conflicting) said &&= await containers.conflictSaid(row, s.repo.slug, s.link.prNumber!);
			const line = said ? undefined : `Merge queue: ${conflicting.map((s) => s.repo.slug).join(", ")} ${conflicting.length === 1 ? "conflicts" : "conflict"} with the base. Merging the base in.`;
			item = await this.move(item, row, "preparing", line);
			if (conflicting.some((s) => s.link.stats?.removed)) await containers.restoreWorktrees(row);
			const stuck: { slug: string; branch: string; base: string; files: string[] }[] = [];
			let merged = false;
			this.doing.set(item.id, "Merging the base in");
			for (const s of conflicting) {
				const root = { workspaceId: ws.id, scope: "worktree" as const, container: row.slug, repo: s.repo.slug };
				const result = await links.call(ws.runnerId, "git.updateFromBase", { root, base: s.link.base, author, auth: { token, url: s.repo.cloneUrl } }, { timeoutMs: 15 * 60_000 });
				if (result.result === "conflict") stuck.push({ slug: s.repo.slug, branch: s.link.branch, base: s.link.base, files: result.files });
				else merged ||= result.result === "merged";
				if (result.renumbered?.length) await this.say(row, `Merge queue: ${renumberedLine(s.repo.slug, result.renumbered)}`);
			}
			this.doing.set(item.id, "Pushing the branch");
			if (merged) await containers.push(await containers.refresh(row).catch(() => row), actor);
			if (!stuck.length) {
				// Pushed: GitHub works out again whether it merges.
				await this.move(item, row, "waiting");
				return this.wait(item);
			}
			return this.resolve(item, row, actor, stuck[0]!, false);
		}
		if (states.some((s) => s.mergeable === "unknown")) {
			item = await this.move(item, row, "waiting");
			return this.wait(item);
		}

		// 4b. CI checks, when the workspace waits for them.
		if (ws.mergeQueueWaitForChecks) {
			if (item.state !== "checks") item = await this.update(item, { checksSince: new Date() });
			item = await this.move(item, row, "checks", item.state === "checks" ? undefined : "Merge queue: waiting for CI checks.");
			const failing: string[] = [];
			let pending = false;
			this.doing.set(item.id, "Reading CI checks");
			for (const s of open) {
				const checks = await pullChecks(env, token, pullsRepo(s.repo), pulls.get(`${s.repo.id}:${s.link.prNumber}`)!.headSha);
				if (checks.state === "failed") failing.push(`${s.repo.slug}: ${checks.failing.join(", ")}`);
				pending ||= checks.state === "pending";
			}
			if (failing.length) {
				await this.finish(item, row, "failed", `CI failed in ${failing.join("; ")}.`);
				return "next";
			}
			if (pending) {
				if (Date.now() - (item.checksSince ?? new Date()).getTime() > this.checksTimeoutMs) {
					await this.finish(item, row, "failed", `CI checks did not finish in ${Math.round(this.checksTimeoutMs / 60_000)} minutes.`);
					return "next";
				}
				return this.wait(item);
			}
		}

		// 5. Merge.
		item = await this.move(item, row, "merging");
		this.doing.set(item.id, "Merging");
		try {
			await containers.mergePrs(row, actor, item.method, new Map(states.map((s) => [s.repo.slug, s.mergeable])));
		} catch (err) {
			const code = err instanceof RequestError ? err.code : null;
			// The base moved between asking and merging (someone merged by hand): looked at again.
			if (code === "pr_conflicts" || code === "pr_checking" || code === "pr_not_mergeable") {
				const refusals = (this.refusals.get(item.id) ?? 0) + 1;
				if (code === "pr_not_mergeable" && refusals >= MAX_ERRORS) {
					await this.finish(item, row, "failed", `GitHub refused to merge: ${(err as Error).message.slice(0, 300)}`);
					return "next";
				}
				this.refusals.set(item.id, refusals);
				await this.move(item, row, "waiting");
				this.kick(item.workspaceId, this.backoff(item));
				return "wait";
			}
			throw err;
		}
		return this.merged(item, row, "Merged by the merge queue.");
	}

	/** The project's pull requests are merged: the item is done, and the project closed when that was asked. */
	private async merged(item: ItemRow, row: ContainerRow, line: string): Promise<Step> {
		await this.finish(item, row, "merged", line);
		if (item.closeAfter) {
			const fresh = (await this.deps.containers.byId(row.id)) ?? row;
			await this.deps.containers.close(fresh, { force: false }).catch(async (err) => {
				await this.say(fresh, `Merge queue: the project could not be closed: ${(err instanceof Error ? err.message : String(err)).slice(0, 300)}`);
			});
		}
		return "next";
	}

	/** Gives the agent a turn to resolve the conflicts of one worktree, in the project's first chat, as the person who queued it. */
	private async resolve(item: ItemRow, row: ContainerRow, actor: UserRef, stuck: { slug: string; branch: string; base: string; files: string[] }, inProgress: boolean): Promise<Step> {
		const { chats } = this.deps;
		if (item.attempts >= MAX_ATTEMPTS) {
			const why = this.why.get(item.id);
			const files = stuck.files.length ? ` (${stuck.files.slice(0, 5).join(", ")}${stuck.files.length > 5 ? ", …" : ""})` : "";
			await this.finish(item, row, "failed", `Conflicts in ${stuck.slug}${files} could not be resolved after ${MAX_ATTEMPTS} attempts${why ? `: ${why.replace(/[.\s]+$/, "")}` : ""}. Resolve them in the project, then Retry.`);
			return "next";
		}
		let chatRow = await chats.primary(row.workspaceId, row.id, row.createdBy);
		if (chatRow.closedAt) chatRow = await chats.ensure(row.workspaceId, row.id, actor.id);
		// What conflicts is read again as the request is written: the list the step saw may be from before a push or a fetch.
		this.doing.set(item.id, "Asking the agent to resolve the conflicts");
		const files = await this.conflictsNow(row, stuck, inProgress).catch(() => stuck.files);
		const text = `${buildConflictPrompt({ dir: stuck.slug, branch: stuck.branch, base: stuck.base, files, inProgress })}\n\nThis turn was started by Yard's merge queue, for ${actor.name}. Commit the merge when it is resolved: Yard pushes it and merges the pull request.`;
		// Recorded before the message is sent: a turn that starts and ends before `send` returns is still the queue's.
		const turnId = newId("que");
		this.ended.delete(item.id);
		this.turns.delete(item.id);
		const before = item;
		item = await this.update(item, { state: "resolving", attempts: item.attempts + 1, chatId: chatRow.id, turnId });
		try {
			await chats.send(chatRow, actor, { text, id: turnId }, "chat");
		} catch (err) {
			await this.update(item, { state: before.state, attempts: before.attempts, chatId: before.chatId, turnId: before.turnId });
			throw err;
		}
		await this.say(row, `Merge queue: resolving conflicts in ${stuck.slug} (attempt ${item.attempts} of ${MAX_ATTEMPTS}).`);
		await this.announceAll(row.workspaceId);
		return "wait";
	}

	/** The files of a worktree that conflict now: those of the merge half done in it, or what merging its base would conflict on. */
	private async conflictsNow(row: ContainerRow, stuck: { slug: string; base: string }, inProgress: boolean): Promise<string[]> {
		const { db, links } = this.deps;
		const [ws] = await db.select({ runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, row.workspaceId));
		if (!ws?.runnerId) throw new RequestError(409, "runner_offline", "The computer for this workspace is offline.");
		const root = { workspaceId: row.workspaceId, scope: "worktree" as const, container: row.slug, repo: stuck.slug };
		if (inProgress) return (await links.call(ws.runnerId, "git.status", { root }, { timeoutMs: 60_000 })).conflicted;
		return (await links.call(ws.runnerId, "git.conflictPreview", { root, base: stuck.base }, { timeoutMs: 60_000 })).files;
	}

	/**
	 * The item's agent was resolving conflicts. Once its chat has nothing running or waiting, the worktrees are
	 * looked at: no merge left half done and nothing uncommitted means it worked, and the item goes on (its fix is
	 * pushed at the next step). `end` is the turn that just ended, when it is the queue's own.
	 */
	private async whileResolving(item: ItemRow, row: ContainerRow, end: TurnEnd | null): Promise<Step> {
		const { chats, containers, db } = this.deps;
		if (item.chatId) {
			if (chats.isRunning(item.chatId) || (await chats.queue(item.chatId)).length) return "wait";
			// The agent's background work still runs: its result comes back as a turn of its own.
			if ((await chats.byId(item.chatId))?.status === "background") return "wait";
		}
		this.ended.delete(item.id);
		const fresh = await containers.refresh(row).catch(() => row);
		const trees = (await containers.reposOf(fresh.id)).filter(({ link }) => link.mode === "worktree" && link.stats && !link.stats.removed);
		const half = trees.find(({ link }) => link.stats!.operation);
		const dirty = trees.find(({ link }) => link.stats!.dirty > 0);
		const question = end ? (end.questions[0]?.question ?? null) : await this.askedSince(item);
		if (question) {
			await this.finish(item, row, "failed", `The agent asked a question while resolving conflicts: ${question.slice(0, 200)} Answer it in the chat, then Retry.`);
			return "next";
		}
		if (!half && !dirty && (!end || end.ok)) {
			await this.update(item, { state: "preparing", chatId: null, turnId: null });
			await this.say(row, "Merge queue: the conflicts are resolved. Pushing and merging.");
			await this.announceAll(row.workspaceId);
			return "again";
		}
		const why = end?.error?.message ?? (half ? `the agent stopped without resolving the conflicts: a ${half.link.stats!.operation} is still half done in ${half.repo.slug}` : dirty ? `the agent stopped without resolving the conflicts: ${dirty.repo.slug} has uncommitted changes` : "the agent stopped without resolving the conflicts");
		this.why.set(item.id, why);
		if (half || dirty) {
			const where = (half ?? dirty)!;
			// Once more, while attempts are left: a merge the agent left half done is finished, not started again.
			if (item.attempts < MAX_ATTEMPTS && half?.link.stats!.operation === "merge") {
				const [actor] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, item.queuedBy));
				if (actor) return this.resolve(item, row, actor, { slug: half.repo.slug, branch: half.link.branch, base: half.link.base, files: half.link.stats!.conflicted ?? [] }, true);
			}
			await this.finish(item, row, "failed", `Conflicts in ${where.repo.slug} could not be resolved: ${why.replace(/[.\s]+$/, "")}. Resolve them in the project, then Retry.`);
			return "next";
		}
		// The tree is clean: whether the conflict is gone is for GitHub to say. Still conflicting, the next step tries
		// again (or, with no attempts left, fails naming the repository and this reason).
		await this.update(item, { state: "preparing", chatId: null, turnId: null });
		return "again";
	}

	/**
	 * The question the agent asked in the item's chat since the queue's resolve message was sent, when its latest
	 * reply asks one. The chat's status is not trusted for this: an earlier turn's unanswered question leaves it at
	 * `awaiting_input`. The item's row was last written when that message was sent.
	 */
	private async askedSince(item: ItemRow): Promise<string | null> {
		if (!item.chatId) return null;
		const [last] = await this.deps.db
			.select({ meta: chatMessage.meta, createdAt: chatMessage.createdAt })
			.from(chatMessage)
			.where(and(eq(chatMessage.chatId, item.chatId), eq(chatMessage.role, "agent")))
			.orderBy(desc(chatMessage.seq))
			.limit(1);
		if (!last || last.createdAt < item.updatedAt) return null;
		return last.meta.questions?.[0]?.question ?? null;
	}

	/** Whether a turn that ended is the item's resolving turn: its message, steered into another turn, or carried on. */
	private isOurs(item: ItemRow, end: TurnEnd): boolean {
		if (item.chatId !== end.chat.id || !item.turnId) return false;
		if (end.itemId === item.turnId || end.steered.includes(item.turnId)) return true;
		return !!end.resumesTurnId && !!this.turns.get(item.id)?.has(end.resumesTurnId);
	}

	/**
	 * A turn ended in a project. The end of the queue's own resolving turn is kept for the item's next step (which
	 * runs in `advance`, never beside it); any turn ending may free the front item, so the queue looks again.
	 */
	protected async onTurnEnd(end: TurnEnd): Promise<void> {
		if (!end.chat.containerId) return;
		if (!end.held) {
			const item = await this.item(end.chat.workspaceId, end.chat.containerId, ["resolving"]);
			if (item && this.isOurs(item, end)) {
				const turns = this.turns.get(item.id) ?? new Set();
				turns.add(end.turnId);
				this.turns.set(item.id, turns);
				// Cut off by the runner going away: the engine carries the turn on, and its continuation is the one to wait for.
				if (!end.continues) this.ended.set(item.id, end);
			}
		}
		this.kick(end.chat.workspaceId);
	}
}
