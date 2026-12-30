/**
 * The merge queues of the scope's projects (W45 `/runs/merge-queue`, and the queue under Items › Ready to ship, W22):
 * per project its items in order (position, method, who queued it, state), the failed ones and those just finished,
 * with Retry, Remove, Pause and Resume, and dragging a waiting item to another place (`POST …/merge-queue/order`).
 * A move shows at once and is put back if the API refuses it. The API calls are `merge-queue-api.ts`.
 */
import type { MergeQueue, MergeQueueItem } from "@yard/shared/contract";
import { errorText } from "#lib/format/nav.ts";

export interface QueueProject {
	id: string;
	key: string;
	name: string;
}

export interface MergeQueueApi {
	load(project: string): Promise<MergeQueue>;
	order(project: string, containerIds: string[]): Promise<MergeQueue>;
	retry(project: string, containerId: string): Promise<MergeQueue>;
	remove(project: string, containerId: string): Promise<void>;
	pause(project: string): Promise<MergeQueue>;
	resume(project: string): Promise<MergeQueue>;
	/** Calls `onchange` when a project of the queue changes (its row is announced); returns the unsubscribe. */
	follow(project: string, onchange: () => void): () => void;
	toast?: (text: string, tone?: "default" | "error") => void;
}

/** The items still waiting (state `queued`): the ones a drag can move. */
export const waiting = (queue: MergeQueue | undefined): MergeQueueItem[] => (queue?.items ?? []).filter((i) => i.state === "queued");
/** In the queue now: waiting or being worked on, in order. */
export const inQueue = (queue: MergeQueue | undefined): MergeQueueItem[] => (queue?.items ?? []).filter((i) => i.position !== null);
/** Failed, then finished (merged or removed) a short while ago. */
export const outOfQueue = (queue: MergeQueue | undefined): MergeQueueItem[] => (queue?.items ?? []).filter((i) => i.position === null);

const STATE_WORD: Record<MergeQueueItem["state"], string> = {
	queued: "Waiting",
	preparing: "Preparing",
	resolving: "Resolving conflicts",
	waiting: "Waiting for GitHub",
	checks: "Checks running",
	merging: "Merging",
	merged: "Merged",
	failed: "Failed",
	removed: "Removed",
};
export const stateWord = (state: MergeQueueItem["state"]): string => STATE_WORD[state] ?? state;

/** The queue with `ids` (waiting items) in that order, those being worked on first as they are. */
export function reordered(queue: MergeQueue, ids: readonly string[]): MergeQueue {
	const moving = waiting(queue);
	const byId = new Map(moving.map((i) => [i.containerId, i]));
	const placed = [...ids.map((id) => byId.get(id)).filter((i): i is MergeQueueItem => !!i), ...moving.filter((i) => !ids.includes(i.containerId))];
	const working = inQueue(queue).filter((i) => i.state !== "queued");
	let n = 0;
	const items = [...working, ...placed].map((i) => ({ ...i, position: ++n }));
	return { ...queue, items: [...items, ...outOfQueue(queue)] };
}

export class MergeQueues {
	queues = $state.raw<Record<string, MergeQueue>>({});
	loading = $state(false);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** The project id an action waits on, with the item's container id (`<project>:<container>`). */
	busy = $state<string | null>(null);
	#seq = 0;

	constructor(
		private readonly api: MergeQueueApi,
		private readonly scope: () => { projects: QueueProject[] },
	) {}

	get projects(): QueueProject[] {
		return this.scope().projects;
	}

	/** Every project's items in one list, for the scope's count. */
	get total(): number {
		return Object.values(this.queues).reduce((n, q) => n + inQueue(q).length, 0);
	}

	async load(): Promise<void> {
		const projects = this.projects;
		const seq = ++this.#seq;
		this.loading = true;
		try {
			const read = await Promise.all(projects.map(async (p) => [p.id, await this.api.load(p.id)] as const));
			if (seq !== this.#seq) return;
			this.queues = Object.fromEntries(read);
			this.error = null;
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) {
				this.loading = false;
				this.loaded = true;
			}
		}
	}

	/** Reads one project's queue again. */
	async refresh(project: string): Promise<void> {
		try {
			const queue = await this.api.load(project);
			this.queues = { ...this.queues, [project]: queue };
		} catch {
			// The next change tries again; what is shown stays.
		}
	}

	follow(): () => void {
		const timers = new Map<string, ReturnType<typeof setTimeout>>();
		const offs = this.projects.map((p) =>
			this.api.follow(p.id, () => {
				clearTimeout(timers.get(p.id));
				timers.set(p.id, setTimeout(() => void this.refresh(p.id), 400));
			}),
		);
		return () => {
			for (const off of offs) off();
			for (const t of timers.values()) clearTimeout(t);
		};
	}

	/** Drag and drop: `containerId` goes before `before` (the end when null) among the project's waiting items. */
	async move(project: string, containerId: string, before: string | null): Promise<void> {
		const queue = this.queues[project];
		if (!queue) return;
		const order = waiting(queue).map((i) => i.containerId);
		if (!order.includes(containerId) || containerId === before) return;
		const rest = order.filter((id) => id !== containerId);
		const at = before === null ? rest.length : rest.indexOf(before);
		if (at < 0) return;
		const next = [...rest.slice(0, at), containerId, ...rest.slice(at)];
		if (next.every((id, n) => id === order[n])) return;
		await this.reorder(project, next);
	}

	/** Moves a waiting item one place up or down (the keyboard's way to reorder). */
	async step(project: string, containerId: string, by: -1 | 1): Promise<void> {
		const order = waiting(this.queues[project]).map((i) => i.containerId);
		const at = order.indexOf(containerId);
		const to = at + by;
		if (at < 0 || to < 0 || to >= order.length) return;
		const next = [...order];
		[next[at], next[to]] = [next[to]!, next[at]!];
		await this.reorder(project, next);
	}

	async reorder(project: string, ids: string[]): Promise<void> {
		const before = this.queues[project];
		if (!before) return;
		this.queues = { ...this.queues, [project]: reordered(before, ids) };
		try {
			const queue = await this.api.order(project, ids);
			this.queues = { ...this.queues, [project]: queue };
		} catch (err) {
			this.queues = { ...this.queues, [project]: before };
			this.api.toast?.(errorText(err), "error");
		}
	}

	async retry(project: string, containerId: string): Promise<void> {
		await this.#act(project, containerId, async () => {
			this.queues = { ...this.queues, [project]: await this.api.retry(project, containerId) };
			this.api.toast?.("Back in the merge queue, at the end");
		});
	}

	async remove(project: string, containerId: string): Promise<void> {
		await this.#act(project, containerId, async () => {
			await this.api.remove(project, containerId);
			await this.refresh(project);
			this.api.toast?.("Taken out of the merge queue");
		});
	}

	async pause(project: string): Promise<void> {
		await this.#act(project, "", async () => {
			this.queues = { ...this.queues, [project]: await this.api.pause(project) };
		});
	}

	async resume(project: string): Promise<void> {
		await this.#act(project, "", async () => {
			this.queues = { ...this.queues, [project]: await this.api.resume(project) };
		});
	}

	async #act(project: string, containerId: string, run: () => Promise<void>): Promise<void> {
		if (this.busy) return;
		this.busy = `${project}:${containerId}`;
		try {
			await run();
		} catch (err) {
			this.api.toast?.(errorText(err), "error");
		} finally {
			this.busy = null;
		}
	}
}
