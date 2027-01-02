import { progressFinished } from "@yard/shared";
import { docIds, SPEC_FRAGMENT } from "@yard/shared/canvas";
import { type ContainerStatus, waitsOn } from "@yard/shared/contract";
import { fragmentToMarkdown } from "@yard/shared/doc";
import { eq } from "drizzle-orm";
import { item, user } from "../../db/schema/index.ts";
import { type TurnEnd } from "../chat/engine.ts";
import { criteriaHolding, criteriaRanked, criteriaSentence } from "@yard/shared/ui/app/container-status.ts";
import { notify, subjects } from "../notify.ts";
import { type ContainerRow, openCriteriaText, finishedTitle, MAX_CARRY_ONS, carryOnMessage, plainSummary } from "./helpers.ts";
import { ContainersMeasure } from "./measure.ts";

/** What a project does when its agent's turn ends: the stage it moves to, carrying on, opening pull requests. */
export abstract class ContainersTurns extends ContainersMeasure {
	protected async onTurnEnd(end: TurnEnd): Promise<void> {
		if (!end.chat.containerId) return;
		const row = await this.byId(end.chat.containerId);
		if (!row) return;
		// Out of AI usage: the work waits for the account and carries on by itself, in the same stage.
		if (end.held) {
			const kept = (await this.requestedStage(row, end, false)).change;
			if (Object.keys(kept).length) await this.set(row.id, kept);
			if (!this.deps.chats.busy(row.id)) await this.set(row.id, { agentState: "idle", error: null });
			return;
		}
		const who = end.mode === "implement" ? (row.startedBy ?? end.userId) : end.userId;
		const href = await this.href(row);
		const subject = { needs_input: subjects.containerInput, done: subjects.containerDone, error: subjects.containerError };
		// The item's whole title: the container's is cut for its folder and branch.
		const [about] = await this.deps.db.select({ id: item.id, title: item.title }).from(item).where(eq(item.containerId, row.id));
		const name = about?.title || row.title;
		const tell = async (kind: "needs_input" | "done" | "error", title: string, body: string, said?: string) => {
			await notify(this.deps, { userId: who, workspaceId: row.workspaceId, kind, title, body, href, email: kind === "needs_input" ? "agent_input" : "agent_result", subject: subject[kind](row.id), about: { itemId: about?.id ?? null, agent: end.provider ?? null, said } });
		};

		// A turn that was cut off and carries on by itself is not an error of the project's.
		// Nor is the workspace's reviewer failing on its diff: that shows on the review, never as the project's error.
		const failed = end.continues || (!!row.review?.chatId && row.review.chatId === end.chat.id) ? null : end.error;
		// Work the agent left running in the box (this turn's, or another chat's of the project): not done yet. The turn
		// that picks up its result, once it ends, decides that. A server it left (a dev server) is not waited for.
		const inBackground = !failed && !end.cancelled && !end.questions.length && (end.background.some(waitsOn) || (await this.deps.chats.containerWaitsOn(row.id)).length > 0);
		const stopped = await this.stoppedEarly(row, end, inBackground);
		let next: Partial<ContainerRow> = { agentState: failed ? "error" : end.questions.length ? "awaiting_input" : inBackground ? "background" : "idle", error: failed?.message ?? null, errorAuth: !!failed?.auth };
		// Someone's side conversation ended while the agent is still at work in another chat: the project is still busy.
		if (end.mode === "chat" && this.deps.chats.busy(row.id)) next = {};
		else this.clearActivity(row.id);
		if (end.questions.length) await tell("needs_input", `“${name}” needs your input`, end.questions.map((q) => q.question).join("\n"));
		else if (failed && end.mode !== "chat") await tell("error", `“${name}” stopped with an error`, failed.message);

		if (end.mode === "spec-draft" && row.status === "creating" && !end.questions.length) {
			// Even after an error the container opens as a draft: the spec can be written by hand or the agent asked again.
			next = { ...next, status: "draft" };
		} else if (end.mode === "implement" && row.status === "ready") {
			if (end.cancelled) next = { ...next, status: "draft", agentState: "idle" };
			else if (stopped?.carriesOn) await this.deps.chats.post(end.chat, { role: "system", text: `The agent ended its turn with ${stopped.sentence}. Yard asked it to carry on (${stopped.attempt} of ${MAX_CARRY_ONS}).` }).catch(() => {});
			else if (stopped && !(end.todos.length && end.todos.every((t) => t.status === "completed"))) {
				// No finished to-do list and no finished progress file: nothing says the agent finished, so the project reads as stopped.
				await tell("error", `“${name}” stopped early`, `The agent stopped with ${stopped.sentence}. Continue working, or look at what it left.`);
				await this.deps.chats.post(end.chat, { role: "system", text: `The agent stopped early with ${stopped.sentence}, after being asked to carry on ${MAX_CARRY_ONS} times without ticking a criterion. Continue working, or look at what it left.` }).catch(() => {});
			} else if (end.ok && !end.questions.length && !inBackground && (end.todos.every((t) => t.status === "completed") || progressFinished(row.progress))) {
				// Done is decided by the to-do list, or by the progress file the team sees (`state: done`, every step done): a
				// to-do left open from an earlier part of the turn does not leave finished work "stopped". Criteria still
				// unticked change what is said, not the stage.
				next = { ...next, status: "done" };
				const criteria = await this.criteriaNow(row);
				const open = criteriaHolding(criteria);
				if (open > 0) {
					await tell("done", finishedTitle(name, criteria), openCriteriaText(criteriaRanked(criteria) ? criteria.open.filter((item) => (item.priority ?? "must") === "must") : criteria.open, open));
					// Said in the chat too, whether or not anything is pushed: the project is not finished as the spec asks.
					if (!row.criteriaAcceptedAt) await this.deps.chats.post(end.chat, { role: "system", text: `The agent finished with ${criteriaSentence(criteria, criteria.open)}. Continue working, or accept as is.` }).catch(() => {});
				} else await tell("done", finishedTitle(name, criteria), end.answer ? plainSummary(end.answer) : "The agent finished. Look at what it made.", end.answer);
			}
		}
		// `yard spec status done` from this turn: settled before the automations, so a push sees the new stage. The agent
		// finishing is not a person's Done: no worktree is cleaned up.
		const requested = await this.requestedStage(row, end, inBackground);
		next = { ...next, ...requested.change };
		if (requested.say) await this.deps.chats.post(end.chat, { role: "system", text: requested.say }).catch(() => {});
		// Nothing to change (a side chat ended while another is at work): the automations still run.
		const updated = Object.keys(next).length ? await this.set(row.id, next) : row;
		await this.syncBlock(updated);
		const fresh = await this.refresh(updated).catch(() => updated);
		// Not while its background work runs (the turn that picks it up pushes) or when it stopped early: a half-done tree stays where it is.
		const hold = inBackground ? { why: "the agent's background work is still running; the turn that picks up its result pushes when it ends." } : stopped?.carriesOn ? { why: null } : stopped ? { why: `the agent stopped early with ${stopped.sentence}. Continue working, or push from the Git panel.` } : null;
		await this.automate(fresh, end, row.status, hold).catch((err) => console.error(JSON.stringify({ tag: "container_automation_failed", containerId: row.id, error: String(err instanceof Error ? err.message : err) })));
	}

	/**
	 * An implement turn that ended well, asked nothing and left nothing running, with must-haves open and no reason
	 * given for them, while the progress file says neither blocked nor done: the agent stopped early. It is asked to
	 * carry on, until it has been asked `MAX_CARRY_ONS` times in a row without ticking a criterion. A criterion left open
	 * with a reason (`yard criteria open`), and one blocked by the base branch, are the agent's answer, not a stop.
	 */
	private async stoppedEarly(row: ContainerRow, end: TurnEnd, inBackground: boolean): Promise<{ sentence: string; carriesOn: boolean; attempt: number } | null> {
		// A turn someone asked for starts the count again.
		if (!end.resumesTurnId) this.carryOns.delete(row.id);
		if (end.mode !== "implement" || row.status !== "ready" || !end.ok || end.questions.length || inBackground || row.criteriaAcceptedAt) return null;
		// What the agent wrote last, should the event for it still be on its way.
		const { progress } = await this.refresh(row).catch(() => row);
		if (progress?.state === "done" || progress?.state === "blocked" || progress?.phases.some((phase) => phase.steps.some((step) => step.status === "blocked"))) return null;
		const criteria = await this.criteriaNow(row);
		const holding = criteriaHolding(criteria);
		const musts = criteriaRanked(criteria) ? criteria.open.filter((item) => (item.priority ?? "must") === "must") : criteria.open;
		const unanswered = musts.filter((item) => !item.reason && !item.blocked);
		// `open` is cut short: past its end nothing is known of a reason.
		if (!holding || (!unanswered.length && holding <= musts.length)) {
			this.carryOns.delete(row.id);
			return null;
		}
		const sentence = criteriaSentence(criteria, criteria.open);
		const last = this.carryOns.get(row.id);
		const attempt = last && criteria.done <= last.done ? last.count + 1 : 1;
		if (attempt > MAX_CARRY_ONS) return { sentence, carriesOn: false, attempt: MAX_CARRY_ONS };
		const queued = await this.deps.chats.queueCarryOn(end.chat, { userId: end.userId, mode: end.mode, turnId: end.turnId, text: carryOnMessage(unanswered.length ? unanswered : musts) }).catch(() => false);
		if (!queued) return { sentence, carriesOn: false, attempt };
		this.carryOns.set(row.id, { count: attempt, done: criteria.done });
		return { sentence, carriesOn: true, attempt };
	}

	/**
	 * The workspace's automations, after a turn that ended well and asked nothing. They act as the person whose
	 * turn it was, with that person's GitHub connection, and say in their chat what they did or why they did not.
	 *
	 * - Auto-approve: the first spec is worked on at once, as if its author had pressed Work.
	 * - Auto-push: what the agent left uncommitted is committed, then every worktree branch is pushed.
	 * - Auto-open pull requests: the pushed branches that have none get one.
	 */
	private async automate(row: ContainerRow, end: TurnEnd, before: ContainerStatus, hold: { why: string | null } | null): Promise<void> {
		const { db, chats, links, githubUsers } = this.deps;
		if (!end.ok || end.questions.length || row.closedAt || row.deletedAt) return;
		const ws = await this.workspaceOf(row);
		if (!ws.autoApproveSpec && !ws.autoPush) return;
		const say = (text: string) => chats.post(end.chat, { role: "system", text }).then(
			() => {},
			() => {},
		);
		const locked = await this.readOnlyRepos(ws.id);
		const trees = () => this.reposOf(row.id).then((rows) => rows.filter(({ link, repo: r }) => (link.mode === "worktree" || (link.mode === "direct" && link.directBranch === "new")) && link.stats && !link.stats.removed && !locked.has(r.id)));
		const unpushed = async () => (await trees()).some(({ link }) => link.stats!.dirty > 0 || (link.stats!.commits > 0 && !(link.stats!.pushed && link.stats!.unpushed === 0)));
		// Auto-push is on and there is work to push, but it cannot happen now: said in the chat, never skipped silently.
		const notPushed = async (why: string) => {
			if (ws.autoPush && end.mode !== "spec-draft" && (await unpushed())) await say(`Nothing was pushed automatically: ${why}`);
		};
		if (ws.status !== "ready" || !ws.runnerId || !links.isOnline(ws.runnerId)) {
			await notPushed("the workspace's computer is offline. Push from the Git panel once it is back.");
			return;
		}
		const runnerId = ws.runnerId;
		const [actor] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, end.userId));
		if (!actor) return;
		const reason = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 300);

		if (end.mode === "spec-draft") {
			if (!ws.autoApproveSpec || before !== "creating" || row.status !== "draft") return;
			const spec = await this.deps.rooms.read(docIds.container(ws.id, row.slug), runnerId, (doc) => fragmentToMarkdown(doc.getXmlFragment(SPEC_FRAGMENT)));
			// An agent that wrote nothing has nothing to approve.
			if (!spec.trim()) return;
			try {
				await say("The spec is approved automatically (a setting of this workspace): work starts now.");
				await this.start(row, actor, {});
			} catch (err) {
				await say(`The spec could not be started automatically: ${reason(err)} Press Work to start it.`);
			}
			return;
		}

		// Pushed in every stage (a project worked on only through chat stays a draft), but not while it is set up.
		if (!ws.autoPush) return;
		if (row.status === "creating") return notPushed("the project is still being set up.");
		if (hold) return hold.why ? notPushed(hold.why) : undefined;
		// Another chat's agent is still changing the worktrees: its own turn end pushes.
		if (chats.busy(row.id)) return notPushed("another chat of this project is still working; its turn will push when it ends.");
		if (!(await trees()).some(({ link }) => link.stats!.dirty > 0 || (link.stats!.commits > 0 && !(link.stats!.pushed && link.stats!.unpushed === 0)) || (ws.autoOpenPr && link.stats!.pushed && !link.prState))) return;

		let git: Awaited<ReturnType<typeof githubUsers.actor>>;
		try {
			git = await githubUsers.actor(actor);
		} catch (err) {
			await say(`Nothing was pushed automatically: ${reason(err)}`);
			return;
		}
		const done: string[] = [];
		const failed: string[] = [];

		// Code changes are always committed: what the agent left behind is committed as it is, in the person's name.
		for (const { link, repo: r } of await trees()) {
			if (link.stats!.dirty === 0) continue;
			try {
				const { sha } = await links.call(runnerId, "git.commit", { root: { workspaceId: ws.id, scope: "worktree", container: row.slug, repo: r.slug }, message: `Uncommitted changes of “${row.title}”`, author: git.author }, { timeoutMs: 5 * 60_000 });
				if (sha) done.push(`Committed what was left uncommitted in ${r.fullName}.`);
			} catch (err) {
				failed.push(`${r.fullName} has uncommitted changes that could not be committed: ${reason(err)}`);
			}
		}
		await this.refresh(row).catch(() => {});

		const pushed: string[] = [];
		for (const { link, repo: r } of await trees()) {
			if (link.stats!.commits === 0 || (link.stats!.pushed && link.stats!.unpushed === 0)) continue;
			try {
				const { token } = await this.deps.repos.pushAuth(ws, r, actor);
				await links.call(runnerId, "git.push", { root: { workspaceId: ws.id, scope: "worktree", container: row.slug, repo: r.slug }, auth: { token }, url: r.cloneUrl }, { timeoutMs: 10 * 60_000 });
				pushed.push(r.fullName);
			} catch (err) {
				failed.push(`${r.fullName} could not be pushed: ${reason(err)}`);
			}
		}
		if (pushed.length) done.push(`Pushed ${pushed.join(", ")}.`);
		const current = await this.refresh(row).catch(() => row);

		if (ws.autoOpenPr) {
			try {
				const opened = await this.openPulls(current, ws, runnerId, actor, git.token, {}, true);
				const drafts = opened.some((p) => p.draft) ? "draft " : "";
				if (opened.length) done.push(`Opened ${opened.length === 1 ? `a ${drafts}pull request` : `${drafts}pull requests`}: ${opened.map((p) => p.url).join(" , ")}`);
			} catch (err) {
				failed.push(`A pull request could not be opened: ${reason(err)}`);
			}
		}
		if (done.length || failed.length) {
			// What was pushed or opened is not finished as the spec asks while criteria are open: the message ends saying so.
			const open = done.length ? (await this.openNow(row)).sentence : "";
			await say([...done, ...failed, ...(open ? [`${open}.`] : [])].join("\n"));
		}
		const last = await this.byId(row.id);
		if (last) this.announce(last);
	}
}
