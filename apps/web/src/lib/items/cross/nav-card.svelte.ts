/**
 * The Items rail entry's hover card (W24, `nav.hover`; it replaces the tickets mod's `views/hover.json`): Needs you,
 * In progress and Backlog, each with its count and its latest items. One list call grouped by status gives all three.
 */
import type { ItemList, ItemQuery, ItemStatus, ItemSummary } from "@yard/shared/contract";

export type NavCardSection = "needs_you" | "in_progress" | "backlog";

export interface NavCardRow {
	id: NavCardSection;
	label: string;
	count: number;
	items: ItemSummary[];
	/** The Items list filtered to it. */
	q: string;
}

const SECTIONS: readonly { id: NavCardSection; label: string; statuses: ItemStatus[] }[] = [
	{ id: "needs_you", label: "Needs you", statuses: ["needs_you"] },
	{ id: "in_progress", label: "In progress", statuses: ["agents_working", "queued"] },
	{ id: "backlog", label: "Backlog", statuses: ["planned"] },
];

export const NAV_CARD_QUERY: ItemQuery = { q: "is:open", group: "status", sort: "updated", dir: "desc", limit: 60 };

/** The card's three sections from one list grouped by status: counts from its groups, the `per` latest rows of each. */
export function navCardRows(list: Pick<ItemList, "items" | "groups">, per = 3): NavCardRow[] {
	const count = new Map(list.groups.map((group) => [group.id, group.count]));
	return SECTIONS.map((section) => ({
		id: section.id,
		label: section.label,
		count: section.statuses.reduce((sum, status) => sum + (count.get(status) ?? 0), 0),
		items: list.items.filter((item) => section.statuses.includes(item.status)).slice(0, per),
		q: `status:${section.statuses.join(",")}`,
	}));
}

export interface NavCardDeps {
	/** The project's list, or the org's for the `all` scope. */
	list(query: ItemQuery): Promise<ItemList>;
}

export class ItemsNavCardState {
	rows = $state.raw<NavCardRow[]>([]);
	loading = $state(false);
	#at = 0;

	constructor(private readonly deps: NavCardDeps) {}

	/** Read on hover; a second hover within 30 seconds keeps what was read. */
	async load(now = Date.now()): Promise<void> {
		if (this.loading || (this.rows.length && now - this.#at < 30_000)) return;
		this.loading = true;
		try {
			this.rows = navCardRows(await this.deps.list(NAV_CARD_QUERY));
			this.#at = now;
		} catch {
			// The card is a glance: without it the rail entry still opens Items.
		} finally {
			this.loading = false;
		}
	}
}
