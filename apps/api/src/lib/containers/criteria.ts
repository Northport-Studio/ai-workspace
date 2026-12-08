import { criterionKey, RequestError } from "@yard/shared";
import { docIds, SPEC_FRAGMENT } from "@yard/shared/canvas";
import { type Container, type ContainerStatus, type CriteriaBreakdown, type OpenCriterion } from "@yard/shared/contract";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import { and, eq, inArray, isNull, desc } from "drizzle-orm";
import { containerCheck, containerCriterion, containerRepo, type CommitShas } from "../../db/schema/index.ts";
import { type CriterionLine, criteriaLines, setCriterion, tickByText, ticksToReapply } from "../criteria.ts";
import { pullsRepo } from "../repos.ts";
import { type TurnEnd } from "../chat/engine.ts";
import { containerStatusInfo, criteriaHolding, criteriaRanked, criteriaSentence } from "@yard/shared/ui/app/container-status.ts";
import { markPullReady, pullBody, setPullBody, withBaseResults, withOpenCriteria } from "../github/pulls.ts";
import { BLOCK_FAILURES } from "../test-baselines.ts";
import type { WorkspaceRow } from "../workspace-scope.ts";
import { type ContainerRow, type UserRef, TRANSITIONS, assertTransition, CHECK_TAIL, CHECKS_KEPT, countCriteria, skippedKeysOf } from "./helpers.ts";
import { ContainersBase } from "./base.ts";

/** A project's spec criteria: reading, ticking, skipping them, and the stage changes they decide. */
export abstract class ContainersCriteria extends ContainersBase {
	/**
	 * "Accept as is": a done project whose criteria are not all ticked is let through to push and merge. Nothing is
	 * ticked; the next change to the criteria takes the acceptance back.
	 */
	async acceptCriteria(row: ContainerRow, actorId?: string): Promise<ContainerRow> {
		if (row.status !== "done") throw new RequestError(409, "invalid_transition", "Only a done project's open criteria can be accepted.");
		if (criteriaHolding({ done: row.criteriaDone, total: row.criteriaTotal, skipped: row.criteriaSkipped.length, breakdown: row.criteriaBreakdown }) === 0) return row;
		const next = await this.set(row.id, { criteriaAcceptedAt: new Date() });
		// Its draft pull requests lose their "Open criteria" section and are marked ready for review.
		this.syncCriteriaPullsSoon(next, actorId);
		return next;
	}

	/**
	 * Skips one acceptance criterion (by its text): the agent no longer works on it, it counts as skipped rather than
	 * met, and it no longer holds up pushing or merging. Only an unticked criterion of the spec can be skipped.
	 */
	async skipCriterion(row: ContainerRow, text: string, reason: string | undefined, actor: UserRef): Promise<ContainerRow> {
		const key = criterionKey(text);
		if (row.criteriaSkipped.some((item) => criterionKey(item.text) === key)) return row;
		const now = await this.criteriaNow(row);
		const found = now.openKeys ? now.openKeys.has(key) : row.criteriaOpen.some((item) => criterionKey(item.text) === key);
		if (!found) throw new RequestError(404, "criterion_not_found", "spec.md has no open criterion with that text.");
		const skipped = [...row.criteriaSkipped, { text: text.trim(), reason: reason?.trim() || null, by: { id: actor.id, name: actor.name }, at: new Date().toISOString() }];
		// Counted again with the skip, so a skipped must-have stops holding up the merge at once.
		const after = now.openKeys ? await this.criteriaNow({ ...row, criteriaSkipped: skipped }) : null;
		const next = await this.set(row.id, { criteriaSkipped: skipped, criteriaOpen: row.criteriaOpen.filter((item) => criterionKey(item.text) !== key), ...(after?.breakdown ? { criteriaBreakdown: after.breakdown } : {}) });
		// Its pull requests list it as skipped, and are marked ready for review once nothing is left open.
		this.syncCriteriaPullsSoon(next, actor.id);
		return next;
	}

	/** Takes a skip back: the criterion is open again. */
	async restoreCriterion(row: ContainerRow, text: string, actorId?: string): Promise<ContainerRow> {
		const key = criterionKey(text);
		const skip = row.criteriaSkipped.find((item) => criterionKey(item.text) === key);
		if (!skip) return row;
		const rest = row.criteriaSkipped.filter((item) => item !== skip);
		const now = await this.criteriaNow({ ...row, criteriaSkipped: rest });
		const open = now.openKeys ? now.open : [...row.criteriaOpen, { text: skip.text, reason: null, blocked: null }];
		const next = await this.set(row.id, { criteriaSkipped: rest, criteriaOpen: open, ...(now.openKeys && now.breakdown ? { criteriaBreakdown: now.breakdown } : {}) });
		this.syncCriteriaPullsSoon(next, actorId);
		return next;
	}

	/**
	 * The criteria still open that nobody accepted, as they are now: what push and pull request messages name, and
	 * whether pull requests open as drafts. `sentence` is empty when none are open.
	 */
	protected async openNow(row: ContainerRow): Promise<{ done: number; total: number; skipped: number; open: OpenCriterion[]; count: number; sentence: string; accepted: boolean; ranked: boolean }> {
		const fresh = (await this.byId(row.id)) ?? row;
		const now = await this.criteriaNow(fresh);
		const accepted = !!fresh.criteriaAcceptedAt;
		const count = accepted ? 0 : criteriaHolding(now);
		return { ...now, count, accepted, ranked: criteriaRanked(now), sentence: count ? criteriaSentence(now, now.open) : "" };
	}

	/** A system line in each of the project's open chats that has messages; in its first chat when none has. */
	private async sayInChats(row: ContainerRow, text: string): Promise<void> {
		const { chats } = this.deps;
		const open = (await chats.ofContainer(row.id)).filter((c) => c.kind === "main" && !c.closedAt && c.nextSeq > 1);
		const targets = open.length ? open : [await chats.primary(row.workspaceId, row.id, row.createdBy)];
		for (const target of targets) if (!target.closedAt) await chats.post(target, { role: "system", text }).catch(() => {});
	}

	/** `syncCriteriaPulls`, after any run still going for the project; never fails what called it. */
	protected syncCriteriaPullsSoon(row: ContainerRow, actorId?: string): void {
		this.pullsSoon(row.id, "criteria_pulls_failed", () => this.syncCriteriaPulls(row, actorId));
	}

	/** `sync`, after any other rewrite of the project's pull request descriptions still going: they read and write the same text. */
	protected pullsSoon(containerId: string, tag: string, sync: () => Promise<void>): void {
		const before = this.criteriaPulls.get(containerId) ?? Promise.resolve();
		const run = before
			.then(sync)
			.catch((err) => console.error(JSON.stringify({ tag, containerId, error: String(err instanceof Error ? err.message : err) })))
			.finally(() => {
				if (this.criteriaPulls.get(containerId) === run) this.criteriaPulls.delete(containerId);
			});
		this.criteriaPulls.set(containerId, run);
	}

	/**
	 * Keeps the project's open pull requests in step with its criteria: their "Open criteria" section lists the ones
	 * still open (or goes), and once none are (all ticked, or accepted as is) its drafts are marked ready for review.
	 * Acts as whoever started the work, else `actorId`, with their GitHub token. What fails is logged and said in the
	 * chat; nothing waits for it.
	 */
	async syncCriteriaPulls(row: ContainerRow, actorId?: string): Promise<void> {
		const { env } = this.deps;
		const pulls = (await this.reposOf(row.id)).filter(({ link }) => link.mode === "worktree" && link.prState === "open" && link.prNumber);
		if (!pulls.length) return;
		const fresh = (await this.byId(row.id)) ?? row;
		const accepted = !!fresh.criteriaAcceptedAt;
		const open = accepted ? [] : fresh.criteriaOpen;
		const ranked = criteriaRanked({ done: fresh.criteriaDone, total: fresh.criteriaTotal, breakdown: fresh.criteriaBreakdown });
		const count = accepted ? 0 : criteriaHolding({ done: fresh.criteriaDone, total: fresh.criteriaTotal, skipped: fresh.criteriaSkipped.length, breakdown: fresh.criteriaBreakdown });
		const token = await this.pullToken(fresh, actorId);
		if (!token) {
			if (count === 0 && pulls.some(({ link }) => link.prDraft)) await this.sayInChats(fresh, "The draft pull requests could not be marked ready for review: nobody who worked on this project has GitHub connected. Mark them ready on GitHub.");
			return;
		}
		const readied: string[] = [];
		const failed: string[] = [];
		for (const { link, repo: r } of pulls) {
			try {
				const body = await pullBody(env, token, pullsRepo(r), link.prNumber!);
				// A ranked spec lists its open shoulds and nice-to-haves too; they never make it a draft.
				const next = withOpenCriteria(body, count || ranked ? open : [], fresh.criteriaSkipped, ranked);
				if (next !== body) await setPullBody(env, token, pullsRepo(r), link.prNumber!, next);
				if (count === 0 && link.prDraft) {
					await markPullReady(env, token, pullsRepo(r), link.prNumber!);
					await this.deps.db.update(containerRepo).set({ prDraft: false }).where(and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, r.id), eq(containerRepo.dir, link.dir)));
					readied.push(`${pullsRepo(r)}#${link.prNumber}`);
				}
			} catch (err) {
				console.error(JSON.stringify({ tag: "criteria_pull_sync_failed", containerId: row.id, repo: r.fullName, number: link.prNumber, error: String(err instanceof Error ? err.message : err) }));
				failed.push(`${pullsRepo(r)}#${link.prNumber}: ${(err instanceof Error ? err.message : String(err)).slice(0, 200)}`);
			}
		}
		if (readied.length) await this.sayInChats(fresh, `Pull requests marked ready for review: ${accepted ? "the open criteria were accepted as is" : ranked && open.length ? "every must-have is met" : fresh.criteriaSkipped.length ? "every criterion is ticked or skipped" : "all criteria ticked"} (${readied.join(", ")}).`);
		if (failed.length) await this.sayInChats(fresh, `The pull requests could not be brought in step with the criteria: ${failed.join("; ")}`);
		if (readied.length) this.announce(fresh);
	}

	/** The GitHub token Yard edits a project's pull requests with: that of whoever started the work, else `actorId`'s. */
	private async pullToken(row: ContainerRow, actorId?: string): Promise<string | null> {
		for (const id of [row.startedBy, actorId]) {
			const token = id ? await this.deps.githubUsers.token(id).catch(() => null) : null;
			if (token) return token;
		}
		return null;
	}

	/**
	 * Keeps the "Failing test runs" section of the project's open pull request in `repo` in step with its test runs
	 * there (`TestRuns.forPull`): a run that failed, its check on the base branch, a later run that passed. Only
	 * logged when it fails: the chat already shows the runs.
	 */
	async syncTestPulls(row: ContainerRow, repo: string): Promise<void> {
		const { env } = this.deps;
		const pulls = (await this.reposOf(row.id)).filter(({ link, repo: r }) => r.slug === repo && link.mode === "worktree" && link.prState === "open" && link.prNumber);
		if (!pulls.length) return;
		const token = await this.pullToken(row);
		if (!token) return;
		const runs = await this.deps.testRuns.forPull(row.id, repo);
		for (const { link, repo: r } of pulls) {
			const body = await pullBody(env, token, pullsRepo(r), link.prNumber!);
			const next = withBaseResults(body, runs);
			if (next !== body) await setPullBody(env, token, pullsRepo(r), link.prNumber!, next);
		}
	}

	/** The spec's criteria as they are now, read from the live document; the stored counts when it cannot be read. */
	protected async criteriaNow(row: ContainerRow): Promise<{ done: number; total: number; skipped: number; open: OpenCriterion[]; openKeys?: Set<string>; breakdown: CriteriaBreakdown | null }> {
		const stored = { done: row.criteriaDone, total: row.criteriaTotal, skipped: row.criteriaSkipped.length, open: row.criteriaOpen, breakdown: row.criteriaBreakdown ?? null };
		try {
			const ws = await this.workspaceOf(row);
			if (!ws.runnerId || !this.deps.links.isOnline(ws.runnerId)) return stored;
			const criteria = countCriteria(await this.deps.rooms.read(docIds.container(ws.id, row.slug), ws.runnerId, (doc) => fragmentToMarkdown(doc.getXmlFragment(SPEC_FRAGMENT))), skippedKeysOf(row));
			await this.attachBlocks(row.id, criteria);
			return criteria;
		} catch {
			return stored;
		}
	}

	// ---- criteria ticks and checks ------------------------------------------------------

	/** The ticks stored on the API that still hold, and the last check: what the DTO shows beside the counts. */
	private async storedCriteria(containerId: string): Promise<Pick<Container["criteria"], "ticks" | "lastCheck">> {
		return (await this.storedCriteriaOf([containerId])).get(containerId) ?? { ticks: [], lastCheck: null };
	}

	/** The spec's text, read from the live document. */
	private async specOf(row: ContainerRow, ws: WorkspaceRow, runnerId: string): Promise<string> {
		return this.deps.rooms.read(docIds.container(ws.id, row.slug), runnerId, (doc) => fragmentToMarkdown(doc.getXmlFragment(SPEC_FRAGMENT)));
	}

	/** `yard criteria`: the spec's criteria, numbered, each with its stored tick (and commits) when it has one. */
	async criteriaList(row: ContainerRow): Promise<{ done: number; total: number; marked: boolean; items: { index: number; text: string; ticked: boolean; reason: string | null; priority: CriterionLine["priority"]; area: string | null; tags: string[]; commits: CommitShas | null; note: string | null }[]; lastCheck: Container["criteria"]["lastCheck"] }> {
		const ws = await this.workspaceOf(row);
		const items = criteriaLines(await this.specOf(row, ws, this.runnerOf(ws)));
		const stored = await this.deps.db.select().from(containerCriterion).where(and(eq(containerCriterion.containerId, row.id), isNull(containerCriterion.revokedAt)));
		const { lastCheck } = await this.storedCriteria(row.id);
		return {
			done: items.filter((item) => item.checked).length,
			total: items.length,
			marked: items.some((item) => item.priority !== "must"),
			items: items.map((item) => {
				const tick = item.checked ? stored.find((t) => t.text === item.text) : undefined;
				return { index: item.index, text: item.text, ticked: item.checked, reason: item.reason, priority: item.priority, area: item.area, tags: item.tags, commits: tick?.commits ?? null, note: tick?.note ?? null };
			}),
			lastCheck,
		};
	}

	/**
	 * `yard criteria tick <n>`: ticks criterion `index` in the spec (dropping its `Open:` reason) and stores the tick
	 * with the commits it was verified on, so it outlives the runner's copy of spec.md. The counts on the row are
	 * brought up to date at once, not after the usual pause, so a turn that ends right after sees them.
	 */
	async tickCriterion(row: ContainerRow, index: number, input: { note?: string; commits: CommitShas; by: string }): Promise<{ index: number; text: string; done: number; total: number }> {
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		const item = await this.deps.rooms.edit(docIds.container(ws.id, row.slug), runnerId, (doc) => {
			const fragment = doc.getXmlFragment(SPEC_FRAGMENT);
			const spec = fragmentToMarkdown(fragment);
			const next = setCriterion(spec, index, { checked: true });
			if (next && next.markdown !== spec) applyMarkdownToFragment(fragment, next.markdown, "api");
			return next?.item ?? null;
		});
		if (!item) throw new RequestError(404, "criterion_not_found", `spec.md has no criterion ${index} (yard criteria lists them).`);
		const values = { tickedAt: new Date(), tickedBy: input.by, note: input.note?.trim() || null, commits: input.commits, revokedAt: null };
		await this.deps.db
			.insert(containerCriterion)
			.values({ containerId: row.id, text: item.text, ...values })
			.onConflictDoUpdate({ target: [containerCriterion.containerId, containerCriterion.text], set: values });
		const next = await this.refresh(row);
		this.announce(next);
		return { index: item.index, text: item.text, done: next.criteriaDone, total: next.criteriaTotal };
	}

	/** `yard criteria open <n> "<reason>"`: unticks criterion `index` with its `Open:` reason. A stored tick of it is revoked. */
	async untickCriterion(row: ContainerRow, index: number, reason: string): Promise<{ index: number; text: string; done: number; total: number }> {
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		const docId = docIds.container(ws.id, row.slug);
		const found = criteriaLines(await this.specOf(row, ws, runnerId)).find((c) => c.index === index);
		if (!found) throw new RequestError(404, "criterion_not_found", `spec.md has no criterion ${index} (yard criteria lists them).`);
		await this.deps.db
			.update(containerCriterion)
			.set({ revokedAt: new Date() })
			.where(and(eq(containerCriterion.containerId, row.id), eq(containerCriterion.text, found.text), isNull(containerCriterion.revokedAt)));
		const item = await this.deps.rooms.edit(docId, runnerId, (doc) => {
			const fragment = doc.getXmlFragment(SPEC_FRAGMENT);
			const spec = fragmentToMarkdown(fragment);
			const next = setCriterion(spec, index, { checked: false, reason });
			if (next && next.markdown !== spec) applyMarkdownToFragment(fragment, next.markdown, "api");
			return next?.item ?? null;
		});
		if (!item) throw new RequestError(404, "criterion_not_found", `spec.md has no criterion ${index} (yard criteria lists them).`);
		const next = await this.refresh(row);
		this.announce(next);
		return { index: item.index, text: item.text, done: next.criteriaDone, total: next.criteriaTotal };
	}

	/** `yard check -- <command>`: keeps what a check returned, with its commits. The latest 20 per project are kept. */
	async recordCheck(row: ContainerRow, input: { command: string; exitCode: number; durationMs: number; outputTail: string; commits: CommitShas }): Promise<{ ok: boolean }> {
		const { db } = this.deps;
		const ok = input.exitCode === 0;
		await db.insert(containerCheck).values({ containerId: row.id, command: input.command, exitCode: input.exitCode, ok, durationMs: input.durationMs, outputTail: input.outputTail.slice(-CHECK_TAIL), commits: input.commits });
		const old = await db.select({ id: containerCheck.id }).from(containerCheck).where(eq(containerCheck.containerId, row.id)).orderBy(desc(containerCheck.createdAt)).offset(CHECKS_KEPT);
		if (old.length) await db.delete(containerCheck).where(inArray(containerCheck.id, old.map((c) => c.id)));
		this.announce(row);
		return { ok };
	}

	/**
	 * Ticks again, in the spec, every stored tick nobody revoked whose criterion is there unticked: what a runner that
	 * rebuilt spec.md from an older state lost. Returns the criteria it ticked.
	 */
	async reapplyTicks(row: ContainerRow): Promise<string[]> {
		const ws = await this.workspaceOf(row);
		if (!ws.runnerId || !this.deps.links.isOnline(ws.runnerId) || row.status === "creating") return [];
		const stored = await this.deps.db.select({ text: containerCriterion.text, revokedAt: containerCriterion.revokedAt }).from(containerCriterion).where(eq(containerCriterion.containerId, row.id));
		if (!stored.some((t) => !t.revokedAt)) return [];
		const ticked = await this.deps.rooms.edit(docIds.container(ws.id, row.slug), ws.runnerId, (doc) => {
			const fragment = doc.getXmlFragment(SPEC_FRAGMENT);
			const spec = fragmentToMarkdown(fragment);
			const wanted = ticksToReapply(stored, spec);
			if (!wanted.length) return [];
			const next = tickByText(spec, wanted);
			if (next.ticked.length) applyMarkdownToFragment(fragment, next.markdown, "api");
			return next.ticked;
		});
		if (ticked.length) console.log(JSON.stringify({ tag: "criteria_ticks_reapplied", containerId: row.id, count: ticked.length }));
		return ticked;
	}

	/**
	 * The spec's criteria for `refresh`, one refresh of a project at a time: a runner that rebuilt spec.md from its
	 * files (maybe from before the last ticks) gets the stored ticks back; otherwise a stored tick whose criterion is
	 * unticked was unticked by someone, and is revoked. Taking turns keeps a second refresh from revoking what the
	 * first is putting back.
	 */
	protected async readCriteria(row: ContainerRow, workspaceId: string, runnerId: string): Promise<ReturnType<typeof countCriteria>> {
		const { rooms } = this.deps;
		const docId = docIds.container(workspaceId, row.slug);
		const read = () => rooms.read(docId, runnerId, (doc) => fragmentToMarkdown(doc.getXmlFragment(SPEC_FRAGMENT)));
		const before = this.criteriaReads.get(row.id) ?? Promise.resolve();
		const run = before.catch(() => {}).then(async () => {
			const spec = await read();
			const skips = skippedKeysOf((await this.byId(row.id)) ?? row);
			const criteria = countCriteria(spec, skips);
			if (!rooms.takeRebuilt(docId)) {
				await this.revokeUnticked(row, spec);
				return criteria;
			}
			const stored = (await this.byId(row.id)) ?? row;
			if (criteria.done < stored.criteriaDone && (await this.reapplyTicks(stored)).length) return countCriteria(await read(), skips);
			return criteria;
		});
		// What waits its turn is only the order: a read that failed is the caller's to handle, not an unhandled rejection here.
		const kept = run.catch(() => {}).finally(() => {
			if (this.criteriaReads.get(row.id) === kept) this.criteriaReads.delete(row.id);
		});
		this.criteriaReads.set(row.id, kept);
		return run;
	}

	/**
	 * A criterion with a stored tick that is unticked in the spec while it was not rebuilt: someone unticked it. Its
	 * tick is revoked, so `reapplyTicks` never overrides a person.
	 */
	private async revokeUnticked(row: ContainerRow, spec: string): Promise<void> {
		const unticked = criteriaLines(spec).filter((item) => !item.checked).map((item) => item.text);
		if (!unticked.length) return;
		await this.deps.db
			.update(containerCriterion)
			.set({ revokedAt: new Date() })
			.where(and(eq(containerCriterion.containerId, row.id), inArray(containerCriterion.text, unticked), isNull(containerCriterion.revokedAt)));
	}

	/** `yard spec status`: the stage, its label, the criteria, and a stage an agent asked for that waits for its turn to end. */
	async specStatus(row: ContainerRow): Promise<{ status: ContainerStatus; label: string; criteria: { done: number; total: number; open: number; accepted: boolean }; pending: "done" | "draft" | null }> {
		const criteria = await this.criteriaNow(row);
		const accepted = !!row.criteriaAcceptedAt;
		const info = containerStatusInfo(row.status, { direct: row.flow === "direct", agentState: row.agentState, criteria: { done: criteria.done, total: criteria.total, skipped: criteria.skipped, accepted, priorities: criteria.breakdown?.priorities ?? null } });
		return { status: row.status, label: info.label, criteria: { done: criteria.done, total: criteria.total, open: criteriaHolding(criteria), accepted }, pending: row.statusRequest ?? null };
	}

	/**
	 * `yard spec status done`. From an agent's turn it is only recorded: the turn is still running, so it is applied
	 * when that turn ends well (`onTurnEnd`), without the clean-up a person's Done does. From a person's terminal it is
	 * **Mark done**, at once. Refused while criteria are open that nobody accepted: that stays a person's call.
	 */
	async requestDone(row: ContainerRow, by: { turnId: string } | null): Promise<{ status: ContainerStatus; pending: "done" | null; already: boolean }> {
		if (row.closedAt || row.deletedAt) throw new RequestError(409, "invalid_transition", "The project is closed.");
		if (row.status === "creating") throw new RequestError(409, "spec_not_ready", "The project is still being set up; it can be marked done once its spec is written and worked on.");
		const criteria = await this.criteriaNow(row);
		if (criteriaHolding(criteria) > 0 && !row.criteriaAcceptedAt) {
			throw new RequestError(409, "criteria_open", `${criteriaSentence(criteria, criteria.open)}. Tick them with \`yard criteria tick\`, or leave them open with a reason (\`yard criteria open\`) and let a person accept as is.`);
		}
		if (row.status === "done") return { status: "done", pending: null, already: true };
		if (!by) return { status: (await this.markDone(row)).status, pending: null, already: false };
		await this.set(row.id, { statusRequest: "done", statusRequestTurnId: by.turnId });
		return { status: row.status, pending: "done", already: false };
	}

	/**
	 * `yard spec status draft`, from an agent's turn that wrote a plan for work not done yet: a project worked on without
	 * a spec (prototypes, explorations) reads as done once its progress file is, and the plan written after it would have
	 * no **Start work**. Applied when the turn ends well. Refused while the project is set up or a pull request is open.
	 */
	async requestDraft(row: ContainerRow, by: { turnId: string }): Promise<{ status: ContainerStatus; pending: "draft" | null; already: boolean }> {
		if (row.closedAt || row.deletedAt) throw new RequestError(409, "invalid_transition", "The project is closed.");
		if (row.status === "creating") throw new RequestError(409, "spec_not_ready", "The project is still being set up; it opens as a draft once its spec is written.");
		if (row.status === "draft") return { status: "draft", pending: null, already: true };
		if ((await this.reposOf(row.id)).some(({ link }) => link.prState === "open")) {
			throw new RequestError(409, "pr_open", "A pull request of this project is open: the work is under review, so the project stays where it is. Propose a follow-up project for the new plan instead.");
		}
		await this.set(row.id, { statusRequest: "draft", statusRequestTurnId: by.turnId });
		return { status: row.status, pending: "draft", already: false };
	}

	/**
	 * A `done` the agent asked for in the turn that just ended: applied when the turn ended well, asked nothing and left
	 * nothing running, and the criteria are still all ticked (or accepted). Cleared either way, except for a turn that
	 * carries on: its continuation inherits it. Returns the change to make, with what the chat should say.
	 */
	protected async requestedStage(row: ContainerRow, end: TurnEnd, inBackground: boolean): Promise<{ change: Partial<ContainerRow>; say: string | null }> {
		const asked = row.statusRequest && row.statusRequestTurnId && (row.statusRequestTurnId === end.turnId || row.statusRequestTurnId === end.resumesTurnId);
		if (!asked) return { change: {}, say: null };
		if (end.continues || end.held) return { change: { statusRequestTurnId: end.turnId }, say: null };
		const cleared = { statusRequest: null, statusRequestTurnId: null };
		if (row.statusRequest === "draft") {
			// The plan is the spec to work on now: back to draft, where Start work is the step. Not a project being implemented right now.
			if (!end.ok || end.cancelled || !TRANSITIONS[row.status].includes("draft") || this.deps.chats.busy(row.id, ["implement", "spec-draft"])) return { change: cleared, say: null };
			if (row.status === "done") await this.deps.mergeQueue.drop(row, "Merge queue: the agent wrote a new plan, so the project is a draft again and left the queue.");
			return { change: { ...cleared, status: "draft" }, say: "The agent wrote a plan: the project is a draft again. Review spec.md and press Start work." };
		}
		if (!end.ok || end.cancelled || end.questions.length || inBackground || !TRANSITIONS[row.status].includes("done")) return { change: cleared, say: null };
		if (this.deps.chats.busy(row.id)) return { change: cleared, say: "The project was not marked done: another chat of the project is still working." };
		const criteria = await this.criteriaNow(row);
		if (criteriaHolding(criteria) > 0 && !row.criteriaAcceptedAt) return { change: cleared, say: `The project was not marked done: ${criteriaSentence(criteria, criteria.open)}.` };
		return { change: { ...cleared, status: "done" }, say: "The agent marked the project done." };
	}

	async markDone(row: ContainerRow): Promise<ContainerRow> {
		assertTransition(row.status, "done");
		if (this.deps.chats.busy(row.id, ["implement", "spec-draft"])) throw new RequestError(409, "agent_busy", "The agent is still working.");
		const next = await this.set(row.id, { status: "done", agentState: "idle" });
		// Someone said it is finished: that, and a merged pull request, are the two moments checkouts are cleaned up.
		await this.cleanupWorktrees(next, "clean");
		return next;
	}

	/**
	 * "Delete container worktrees when done". Runs when a person marks the
	 * container done (`clean`: every checkout) and when a pull request is
	 * merged (`merged`: that repository's checkout). The agent finishing on
	 * its own does not count: its work still has to be reviewed and pushed.
	 * A checkout with uncommitted or unpushed work is never removed.
	 */
	protected async cleanupWorktrees(row: ContainerRow, which: "clean" | "merged"): Promise<void> {
		const { db, links, chats } = this.deps;
		try {
			const ws = await this.workspaceOf(row);
			if (!ws.deleteWorktreesWhenDone || !ws.runnerId || !links.isOnline(ws.runnerId)) return;
			if (chats.busy(row.id)) return;
			await this.refresh(row);
			const gone = (await this.reposOf(row.id)).filter(
				({ link }) => link.mode === "worktree" && link.stats && !link.stats.removed && link.stats.dirty === 0 && link.stats.unpushed === 0 && (which === "clean" || link.prState === "merged"),
			);
			if (!gone.length) return;
			await links.call(ws.runnerId, "container.dropWorktrees", { workspaceId: ws.id, slug: row.slug, repos: gone.map(({ link, repo: r }) => ({ slug: r.slug, branch: link.branch, deleteBranch: true })) }, { timeoutMs: 5 * 60_000 });
			for (const { link, repo: r } of gone) await db.update(containerRepo).set({ stats: { ...link.stats!, removed: true } }).where(and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, r.id), eq(containerRepo.dir, link.dir)));
			this.announce(row);
		} catch (err) {
			console.error(JSON.stringify({ tag: "worktree_cleanup_failed", containerId: row.id, error: String(err instanceof Error ? err.message : err) }));
		}
	}

	/** Checks removed worktrees out again before the container is worked on. */
	async restoreWorktrees(row: ContainerRow): Promise<void> {
		const { db, links } = this.deps;
		const removed = (await this.reposOf(row.id)).filter(({ link }) => link.stats?.removed);
		if (!removed.length) return;
		const ws = await this.workspaceOf(row);
		const runnerId = this.runnerOf(ws);
		await links.call(runnerId, "container.restoreWorktrees", { workspaceId: ws.id, slug: row.slug, repos: removed.map(({ link, repo: r }) => ({ slug: r.slug, mode: link.mode, branch: link.branch, base: link.base })) }, { timeoutMs: 5 * 60_000 });
		for (const { link, repo: r } of removed) {
			const { removed: _gone, ...stats } = link.stats!;
			await db.update(containerRepo).set({ stats }).where(and(eq(containerRepo.containerId, row.id), eq(containerRepo.repoId, r.id), eq(containerRepo.dir, link.dir)));
		}
	}

	/**
	 * Criteria blocked by the base branch (`yard tests compare --for`) onto the open ones, matched by `criterionKey`.
	 * A block whose criterion was ticked or edited away goes.
	 */
	protected async attachBlocks(containerId: string, criteria: { open: OpenCriterion[]; openKeys: Set<string> }): Promise<void> {
		const baselines = this.deps.testBaselines;
		await baselines.prune(containerId, criteria.openKeys);
		const blocks = await baselines.blocks(containerId);
		if (!blocks.length) return;
		for (const item of criteria.open) {
			const b = blocks.find((x) => x.criterion === criterionKey(item.text));
			if (b) item.blocked = { repo: b.repo, branch: b.branch, baseSha: b.baseSha, failures: b.failures.slice(0, BLOCK_FAILURES), count: b.failures.length, conflict: b.conflict, checkedAt: b.checkedAt.toISOString() };
		}
	}
}
