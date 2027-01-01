/**
 * The item's next step bar and pull request flow (step W16): what the work's box needs next (commit, push, open the
 * pull requests, merge, the merge queue, accept open criteria, close), from `doneBar` of `lib/container`, with the
 * items that block the merge (`item_relation.gates_merge`) said above it. A merge by hand while one is open answers
 * 409 `merge_blocked`; the queue waits. The actions go to the injected deps; the page makes them on the API.
 */
import type { components } from "@yard/shared/client";
import type { Item, ItemRelationList } from "@yard/shared/contract";
import type { NextStepAction, QueueMergeOptions } from "@yard/shared/ui";
import { doneBar, type DoneAction, type DoneBar } from "#lib/container/done-bar.ts";
import { statusCriteria } from "#lib/container/progress.ts";
import type { ItemContainer } from "./item.svelte.ts";

type Method = components["schemas"]["MergeMethod"];

/** An item that blocks the merge and is not done yet. */
export interface MergeBlocker {
	key: string;
	title: string;
	href?: string;
}

export interface ItemPrDeps {
	push(containerId: string): Promise<unknown>;
	openPrs(containerId: string, body: { allowOpenCriteria?: boolean }): Promise<unknown>;
	merge(containerId: string, method: Method): Promise<unknown>;
	queue(workspaceId: string, containerId: string, options: QueueMergeOptions): Promise<unknown>;
	dequeue(workspaceId: string, containerId: string): Promise<unknown>;
	retry(workspaceId: string, containerId: string): Promise<unknown>;
	accept(containerId: string): Promise<unknown>;
	close(containerId: string): Promise<unknown>;
	/** The item's relations, and a look at another item (its status and title) by key. */
	relations(itemId: string): Promise<ItemRelationList>;
	lookup(key: string): Promise<{ title: string; status: Item["status"] } | null>;
}

/** Where the bar's other buttons go: the Changes tab, the criteria, the Files take-out, the pull requests. */
export interface ItemPrNav {
	ongit?: (repo?: string) => void;
	oncriteria?: () => void;
	ontakefiles?: () => void;
	onprs?: (urls: string[]) => void;
	onclosed?: () => void;
}

/** The incoming `blocks` relations that gate the merge (the other item blocks this one). */
export function gatingKeys(list: ItemRelationList | null): string[] {
	return (list?.incoming ?? []).filter((r) => r.kind === "blocks" && r.gatesMerge).map((r) => r.fromKey);
}

/** The line above the bar while blockers are open; the same words as the API's 409. */
export function blockedLine(blockers: Pick<MergeBlocker, "key">[]): string | null {
	if (!blockers.length) return null;
	return `The merge waits for ${blockers.map((b) => b.key).join(", ")} to be done: ${blockers.length === 1 ? "it blocks" : "they block"} this merge.`;
}

const MERGES = new Set<DoneAction["id"]>(["merge", "merge-close"]);

/** The bar's actions for `NextStepBar`: a merge is held (with the reason) while blockers are open. */
export function barActions(bar: DoneBar, blockers: MergeBlocker[], busy: string | null): NextStepAction[] {
	const held = blockedLine(blockers);
	return bar.actions.map((a) => ({
		id: a.id,
		label: a.label,
		primary: a.primary,
		danger: a.id === "close" ? false : undefined,
		pending: a.pending,
		more: a.more,
		loading: busy === a.id,
		reason: held && MERGES.has(a.id) ? held : a.reason,
	}));
}

/** What `ItemNextStep` draws and calls: an `ItemPr`, or a story's fixture. */
export interface NextStepView {
	bar: Pick<DoneBar, "kind" | "head" | "text"> | null;
	actions: NextStepAction[];
	blocked: string | null;
	blockers: MergeBlocker[];
	busy: string | null;
	error: string | null;
	dialog: "queue" | "close" | null;
	closed: boolean;
	act(id: string): unknown;
	queue(options: QueueMergeOptions): unknown;
	confirmClose(): unknown;
	cancel(): void;
}

const errorOf = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong.");

export class ItemPr implements NextStepView {
	busy = $state<string | null>(null);
	error = $state<string | null>(null);
	blockers = $state<MergeBlocker[]>([]);
	/** The dialog open: the merge queue's options, the close confirm. */
	dialog = $state<"queue" | "close" | null>(null);

	constructor(
		private readonly deps: ItemPrDeps,
		private readonly item: () => Pick<Item, "id"> | null,
		private readonly container: () => ItemContainer | null,
		private readonly changed: () => void = () => {},
		private readonly nav: ItemPrNav = {},
		private readonly href: (key: string) => string | undefined = () => undefined,
	) {}

	/** The bar, or null when the item has no box or the box is closed (the page shows the closed view). */
	get bar(): DoneBar | null {
		const c = this.container();
		if (!c || c.closedAt) return null;
		return doneBar(c, statusCriteria(c));
	}

	get closed(): boolean {
		return !!this.container()?.closedAt;
	}

	get blocked(): string | null {
		return blockedLine(this.blockers);
	}

	get actions(): NextStepAction[] {
		const bar = this.bar;
		return bar ? barActions(bar, this.blockers, this.busy) : [];
	}

	#blockersOf: string | null = null;

	/** Reads which open items block the merge. Reading the same item again keeps the ones shown until the answer is in. */
	async loadBlockers(): Promise<void> {
		const it = this.item();
		if (!it) return;
		if (it.id !== this.#blockersOf) {
			this.#blockersOf = it.id;
			this.blockers = [];
		}
		try {
			const keys = gatingKeys(await this.deps.relations(it.id));
			const found = await Promise.all(keys.map(async (key) => ({ key, row: await this.deps.lookup(key).catch(() => null) })));
			if (it.id === this.#blockersOf) this.blockers = found.filter((f) => f.row && f.row.status !== "done").map((f) => ({ key: f.key, title: f.row!.title, href: this.href(f.key) }));
		} catch {
			// The ones shown stay; the API checks them again when the merge is asked for.
		}
	}

	async #run(id: string, act: () => Promise<unknown>, after?: () => void): Promise<boolean> {
		if (this.busy) return false;
		this.busy = id;
		this.error = null;
		try {
			await act();
			after?.();
			this.changed();
			return true;
		} catch (err) {
			this.error = errorOf(err);
			return false;
		} finally {
			this.busy = null;
		}
	}

	/** A button of the bar. */
	act(id: string): Promise<boolean> | void {
		const c = this.container();
		if (!c) return;
		const ws = c.workspaceId;
		switch (id) {
			case "push":
				return this.#run(id, () => this.deps.push(c.id));
			case "prs":
				return this.#run(id, () => this.deps.openPrs(c.id, {}));
			case "merge":
				return this.#run(id, () => this.deps.merge(c.id, "squash"));
			case "merge-close":
				return this.#run(id, async () => {
					await this.deps.merge(c.id, "squash");
					await this.deps.close(c.id);
				}, () => this.nav.onclosed?.());
			case "queue":
				this.dialog = "queue";
				return;
			case "dequeue":
				return this.#run(id, () => this.deps.dequeue(ws, c.id));
			case "queue-retry":
				return this.#run(id, () => this.deps.retry(ws, c.id));
			case "accept":
				return this.#run(id, () => this.deps.accept(c.id));
			case "close":
				this.dialog = "close";
				return;
			case "criteria":
				return this.nav.oncriteria?.();
			case "take-files":
				return this.nav.ontakefiles?.();
			case "view-prs":
				return this.nav.onprs?.(c.repos.flatMap((r) => (r.pr ? [r.pr.url] : [])));
			default:
				if (id.startsWith("compare:")) return this.nav.onprs?.([id.slice("compare:".length)]);
				return this.nav.ongit?.();
		}
	}

	queue(options: QueueMergeOptions): Promise<boolean> {
		const c = this.container();
		if (!c) return Promise.resolve(false);
		return this.#run("queue", () => this.deps.queue(c.workspaceId, c.id, options), () => (this.dialog = null));
	}

	confirmClose(): Promise<boolean> {
		const c = this.container();
		if (!c) return Promise.resolve(false);
		return this.#run("close", () => this.deps.close(c.id), () => {
			this.dialog = null;
			this.nav.onclosed?.();
		});
	}

	cancel(): void {
		this.dialog = null;
	}
}
