/**
 * What an item's views read, and when (used by `ItemDetailState`). `ItemPageState` reads the item again on every event
 * of its work and hands out new objects each time, so what belongs to the item (its conversation, the agent's chat, the
 * accounts for Start work) follows its ids, which only change with another item, a move or Start work. What does change
 * with the work (Outputs, what blocks the merge) follows each read, and keeps what is on screen meanwhile.
 */
import { untrack } from "svelte";
import type { ItemPageState } from "./item.svelte.ts";

export type FollowedPage = Pick<ItemPageState, "item" | "container" | "deleted" | "tab">;

/** The ids of the item on the page. Derived: reading the same item again leaves them, and what follows them, alone. */
export class ItemIds {
	readonly itemId: string | null;
	readonly projectId: string | null;
	/** Its box as the item names it, known before the box itself is read. */
	readonly containerId: string | null;
	/** The box once read, and the workspace it is in. */
	readonly boxId: string | null;
	readonly workspace: string | null;

	constructor(page: FollowedPage) {
		this.itemId = $derived(page.item?.id ?? null);
		this.projectId = $derived(page.item?.projectId ?? null);
		this.containerId = $derived(page.item?.containerId ?? null);
		this.boxId = $derived(page.container?.id ?? null);
		this.workspace = $derived(page.container?.workspaceId ?? null);
	}
}

export interface ItemTarget {
	itemId: string;
	projectId: string;
	containerId: string | null;
}

export interface ItemFollower {
	/** Once per item: the agent accounts for Start work. */
	accounts(): void;
	/** The item opened, or got its box: its conversation and the agent's chat. Null: no item is on the page. */
	open(target: ItemTarget | null): void;
	/** The Outputs tab shows, and each time the box is read while it does. */
	outputs(): void;
	/** Each time the item is read, the first included. */
	reread(): void;
}

/** Sets the effects up; called while the page is set up, they end with it. */
export function followItem(page: FollowedPage, ids: ItemIds, on: ItemFollower): void {
	$effect(() => {
		if (ids.itemId && !page.deleted) untrack(() => on.accounts());
	});
	$effect(() => {
		const [itemId, projectId, containerId] = [ids.itemId, ids.projectId, ids.containerId];
		untrack(() => on.open(itemId && projectId ? { itemId, projectId, containerId } : null));
	});
	$effect(() => {
		if (page.tab === "outputs" && page.container) untrack(() => on.outputs());
	});
	$effect(() => {
		if (page.item) untrack(() => on.reread());
	});
}
