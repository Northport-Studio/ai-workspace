/*
 * What can be done to several selected projects at once, from the selection bar of the sidebar and of the Projects
 * page: queue them for merge, push their branches, open their pull requests, start or stop their agents, close them.
 * Each action takes only the selected projects it applies to (the others are left out and counted); queueing and
 * closing ask first, the rest run at once, one project after the other.
 */
import { doneBar } from "#lib/container/done-bar.ts";
import { statusCriteria, type ContainerDto } from "#lib/state/containers.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import type { ProjectSelection } from "./project-selection.svelte.ts";
import type { SelectionAction } from "./RowSelectionBar.svelte";

export type BulkActionId = "queue" | "push" | "prs" | "start" | "stop" | "close";

/** One button of the selection bar (`RowSelectionBar`). */
export interface BulkAction extends SelectionAction {
	id: BulkActionId;
}

/** Done projects not in the queue yet (a failed one is retried). */
export const queueable = (container: ContainerDto) => container.status === "done" && (!container.mergeQueue || container.mergeQueue.state === "failed");

/** Whether a Done project's own bar offers this step right now (not waiting on something first). */
function offers(container: ContainerDto, id: "push" | "prs"): boolean {
	if (container.status !== "done") return false;
	return doneBar(container, statusCriteria(container)).actions.some((action) => (action.id === id && !action.reason) || !!action.more?.some((option) => option.id === id));
}

const startable = (container: ContainerDto) => (container.status === "draft" || container.status === "ready") && container.agentState !== "running" && container.agentState !== "awaiting_input";
const stoppable = (container: ContainerDto) => container.agentState === "running" || container.agentState === "background";

const APPLIES: Record<BulkActionId, (container: ContainerDto) => boolean> = {
	queue: queueable,
	push: (container) => offers(container, "push"),
	prs: (container) => offers(container, "prs"),
	start: startable,
	stop: stoppable,
	close: () => true,
};

/** The selected projects an action applies to, in the sidebar's order. */
export function bulkTargets(picked: ContainerDto[], id: BulkActionId): ContainerDto[] {
	return picked.filter(APPLIES[id]);
}

/** The bar's buttons for this selection: every action that applies to at least one selected project. */
export function bulkActions(picked: ContainerDto[]): BulkAction[] {
	const n = (id: BulkActionId) => bulkTargets(picked, id).length;
	const all = picked.length;
	const counted = (count: number, text: string) => (count === all ? text : `${text} (${count})`);
	const actions: BulkAction[] = [
		{ id: "queue", label: `Queue ${n("queue")} for merge`, count: n("queue"), wide: true },
		{ id: "push", label: counted(n("push"), "Push"), count: n("push") },
		{ id: "prs", label: counted(n("prs"), "Open PRs"), count: n("prs") },
		{ id: "start", label: counted(n("start"), bulkTargets(picked, "start").some((container) => container.status === "draft") ? "Start" : "Resume"), count: n("start") },
		{ id: "stop", label: counted(n("stop"), "Stop"), count: n("stop") },
		{ id: "close", label: counted(all, "Close"), count: all, danger: true },
	];
	return actions.filter((action) => action.count > 0);
}

/** What the toast says once an action has gone through the projects: how many it did, and the first reason one failed. */
function summary(done: number, failed: { title: string; reason: string }[], verb: string): string {
	const did = done === 1 ? `${verb} 1 project` : `${verb} ${done} projects`;
	if (!failed.length) return did;
	const first = `"${failed[0]!.title}": ${failed[0]!.reason}`;
	return done ? `${did}. ${failed.length} failed, ${first}` : `${failed.length === 1 ? "It" : `${failed.length} projects`} failed, ${first}`;
}

/** The bulk actions of one selection bar: the confirms they wait on, and running them. */
export class ProjectBulk {
	/** The Done projects waiting for the queue's confirm, and how many of the selection were left out. */
	queueing = $state.raw<{ items: ContainerDto[]; skipped: number } | null>(null);
	/** The projects waiting for the close confirm. */
	closing = $state.raw<ContainerDto[] | null>(null);
	/** The action going through the selected projects now. */
	running = $state<BulkActionId | null>(null);

	#session: WorkspaceSession;
	#selection: ProjectSelection;

	constructor(session: WorkspaceSession, selection: ProjectSelection) {
		this.#session = session;
		this.#selection = selection;
	}

	/** A press on the bar: the confirm for queueing and closing, the action itself for the rest. */
	ask(action: string, picked: ContainerDto[]): void {
		const id = action as BulkActionId;
		const targets = bulkTargets(picked, id);
		if (targets.length === 0) return;
		// The queue merges in the order the projects were picked, so picking says which goes first.
		if (id === "queue") this.queueing = { items: this.#selection.inPickOrder(targets), skipped: picked.length - targets.length };
		else if (id === "close") this.closing = targets;
		else void this.#run(id, targets);
	}

	async queue(options: { method: "merge" | "squash" | "rebase"; closeAfter: boolean }): Promise<void> {
		const store = this.#session.containerState;
		if (!store || !this.queueing) return;
		const list = this.queueing.items;
		const skipped = await store.enqueueMerge(
			list.map((container) => container.id),
			options,
		);
		this.queueing = null;
		if (!skipped) return this.#session.toast(store.error ?? "The projects could not be queued.", "error");
		this.#selection.clear();
		const queued = list.length - skipped.length;
		const left = skipped.length ? `. ${skipped.length} not queued: ${skipped[0]!.reason}` : "";
		this.#session.toast(queued === 1 ? `Queued "${list.find((item) => !skipped.some((s) => s.containerId === item.id))?.title}" for merge${left}` : `Queued ${queued} projects for merge${left}`, queued ? undefined : "error");
	}

	/** Closes the confirmed projects; one with work not on GitHub is not forced, it is named as failed. */
	async close(): Promise<void> {
		const session = this.#session;
		const targets = this.closing;
		if (!targets) return;
		// The project open in this tab may be among them: the next one to open is read while every project is still listed.
		const open = targets.find((container) => container.slug === session.view);
		const next = open ? session.nextAfterClose(open.id) : null;
		const result = await this.#each("close", targets);
		this.closing = null;
		if (!result) return;
		// Whoever had one of them open is done with it: on to the next project, or back to the board.
		if (open && result.done.includes(open.id) && !result.error) session.containerClosed(open.slug, `${result.text}. Closed projects are under Done on the Projects page, to read or reopen.`, next);
		else session.toast(result.text, result.error ? "error" : undefined);
	}

	/** Runs an action that needs no confirm, and says how it went. */
	async #run(id: Exclude<BulkActionId, "queue" | "close">, targets: ContainerDto[]): Promise<void> {
		const result = await this.#each(id, targets);
		if (result) this.#session.toast(result.text, result.error ? "error" : undefined);
	}

	/** Runs the action on each project in turn: the ids it went through for, and the sentence that says so. */
	async #each(id: Exclude<BulkActionId, "queue">, targets: ContainerDto[]): Promise<{ done: string[]; text: string; error: boolean } | null> {
		const store = this.#session.containerState;
		if (!store || this.running) return null;
		this.running = id;
		const done: string[] = [];
		const failed: { title: string; reason: string }[] = [];
		try {
			for (const container of targets) {
				const ok = await (id === "push" ? store.push(container.id) : id === "prs" ? store.openPrs(container.id) : id === "start" ? store.start(container.id) : id === "stop" ? store.stop(container.id) : store.close(container.id));
				if (ok) done.push(container.id);
				// Asked what happens to its unmerged monitors, the person chose neither: that project stays, and that is no failure.
				else if (store.errorCode !== "outputs_cancelled") failed.push({ title: container.title, reason: store.error ?? "it did not go through" });
			}
		} finally {
			this.running = null;
		}
		if (done.length) this.#selection.clear();
		if (!done.length && !failed.length) return null;
		const verb = { push: "Pushed", prs: "Opened pull requests for", start: "Started", stop: "Stopped", close: "Closed" }[id];
		return { done, text: summary(done.length, failed, verb), error: failed.length > 0 };
	}
}
