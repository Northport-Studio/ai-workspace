/**
 * Items across every project (W21): `/[org]/all/items`. The filter token bar (`#m-filter`, `item/query.ts` tokens),
 * grouping (by project by default), sort, display options and the Archived view (`is:deleted`). One system for the
 * Items app's `all` scope; the w7-items page mounts `AllItems.svelte` with it. The API does the filter, the counts per
 * group and the order; this keeps the choices (per org, in local storage) and groups the rows it has.
 */
import { formatFilter, type ParsedFilter, parseFilter } from "@yard/shared/item";
import type { ItemGroup, ItemList, ItemQuery, ItemSummary } from "@yard/shared/contract";

export type AllItemsGroup = NonNullable<ItemQuery["group"]>;
export type AllItemsSort = NonNullable<ItemQuery["sort"]>;
export type AllItemsColumn = "key" | "project" | "status" | "priority" | "assignee" | "due" | "updated";

export interface AllItemsDisplay {
	group: AllItemsGroup;
	sort: AllItemsSort;
	dir: "asc" | "desc";
	/** The row's parts shown beside the title. */
	columns: AllItemsColumn[];
}

export const DEFAULT_DISPLAY: AllItemsDisplay = { group: "project", sort: "updated", dir: "desc", columns: ["key", "status", "priority", "updated"] };
export const ALL_COLUMNS: readonly AllItemsColumn[] = ["key", "project", "status", "priority", "assignee", "due", "updated"];
export const GROUP_WORDS: Record<AllItemsGroup, string> = { project: "Project", status: "Status", priority: "Priority", assignee: "Assignee", kind: "Kind", none: "No grouping" };
export const SORT_WORDS: Record<AllItemsSort, string> = { updated: "Updated", created: "Created", priority: "Priority", number: "Number", due: "Due date", title: "Title" };

/**
 * The rows' grid template from the fields chosen under Display: a field that is off has no column, one that is on
 * keeps its column in every row. The item it is part of and the agent are no Display fields: they always have theirs.
 * Each column is a line by its name, which the row's cells are placed on.
 *
 * A narrow list's rows have two lines: the icons and the title, and the rest under them. The key starts under the
 * icons, so the title's column is what they leave of it, and the last column takes what is over. `phone` has no
 * parent, and the project gives way first. The gap is the row's own (`AllItems.svelte`).
 */
export function rowTemplate(columns: readonly AllItemsColumn[], layout: "line" | "stacked" | "phone" = "line"): string {
	const col = (name: AllItemsColumn | "parent" | "agent", width: string, shown = columns.includes(name as AllItemsColumn)) => (shown ? [`[${name}] ${width}`] : []);
	const priority = col("priority", "14px");
	const status = col("status", "14px");
	const key = col("key", "72px");
	const meta = [...col("parent", "88px", layout !== "phone"), ...col("project", layout === "phone" ? "minmax(0, 64px)" : "64px"), ...col("agent", "20px", true), ...col("assignee", "20px"), ...col("due", "76px"), ...col("updated", "84px")];
	if (layout === "line") return [...priority, ...key, ...status, "[title] minmax(0, 1fr)", ...meta].join(" ");
	const gap = layout === "phone" ? 4 : 8;
	const rest = key.length ? 72 - (priority.length + status.length) * (14 + gap) : 0;
	// Names of one line share a pair of brackets: `[key-end] [parent]` is no valid template.
	return [...priority, ...status, `[title] ${rest}px`, ...meta].join(" ").replace(/(\[title\] \d+px) \[/, "$1 [key-end ").replace(/(\d+px)$/, "minmax($1, 1fr)");
}

export interface AllItemsDeps {
	list(org: string, query: ItemQuery): Promise<ItemList>;
	storage?: Pick<Storage, "getItem" | "setItem"> | null;
	/** Who and what the rows name (round 3, project-switcher): project keys and colours, people, named agents. */
	directory?(org: string): Promise<AllItemsDirectory>;
}

/** What the rows and group heads name, by id. `hue` is Pane's project hue (1–8), null without a colour. */
export interface AllItemsDirectory {
	projects: { id: string; key: string | null; name: string; hue: number | null }[];
	members: { id: string; name: string }[];
	agents: { id: string; name: string; provider: string }[];
}

export const EMPTY_DIRECTORY: AllItemsDirectory = { projects: [], members: [], agents: [] };

export interface AllItemsGroupRows extends ItemGroup {
	items: ItemSummary[];
}

/** The field of an item a grouping reads, as the API's group ids spell it. */
export function groupKeyOf(item: ItemSummary, by: AllItemsGroup): string {
	if (by === "project") return item.projectId;
	if (by === "status") return item.status;
	if (by === "priority") return item.priority;
	if (by === "assignee") return item.assigneeUserId ?? "none";
	if (by === "kind") return item.kind;
	return "all";
}

/** The rows under the API's groups, in its order; rows of a group it did not name (a later page) go last. */
export function groupRows(items: readonly ItemSummary[], groups: readonly ItemGroup[], by: AllItemsGroup): AllItemsGroupRows[] {
	if (by === "none" || !groups.length) return [{ id: "all", label: "All items", count: items.length, items: [...items] }];
	const out = groups.map((group) => ({ ...group, items: [] as ItemSummary[] }));
	const byId = new Map(out.map((group) => [group.id, group]));
	for (const item of items) {
		const key = groupKeyOf(item, by);
		let group = byId.get(key);
		if (!group) {
			group = { id: key, label: key, count: 0, items: [] };
			byId.set(key, group);
			out.push(group);
		}
		group.items.push(item);
	}
	return out.filter((group) => group.items.length || group.count);
}

/** The Archived view is the trash's filter: `is:deleted` added to, or taken from, the typed tokens. */
export function withArchived(q: string, archived: boolean): string {
	const parsed = parseFilter(q);
	const tokens = parsed.tokens
		.map((token) => (token.field === "is" ? { ...token, values: token.values.filter((v) => v !== "deleted") } : token))
		.filter((token) => token.field !== "is" || token.values.length);
	const next: ParsedFilter = { tokens: archived ? [...tokens, { field: "is", values: ["deleted"], negate: false }] : tokens, text: parsed.text };
	return formatFilter(next);
}

export const isArchived = (q: string): boolean => parseFilter(q).tokens.some((token) => token.field === "is" && !token.negate && token.values.includes("deleted"));

const PAGE = 100;

export class AllItemsState {
	q = $state("");
	display = $state.raw<AllItemsDisplay>(DEFAULT_DISPLAY);
	list = $state.raw<ItemList | null>(null);
	loading = $state(false);
	error = $state<string | null>(null);
	collapsed = $state.raw<string[]>([]);
	directory = $state.raw<AllItemsDirectory>(EMPTY_DIRECTORY);
	#directoryOrg: string | null = null;
	#seq = 0;

	constructor(
		private readonly org: () => string | null,
		private readonly deps: AllItemsDeps,
	) {
		const kept = this.#key() ? deps.storage?.getItem(this.#key()!) : null;
		if (kept) {
			try {
				this.display = { ...DEFAULT_DISPLAY, ...(JSON.parse(kept) as Partial<AllItemsDisplay>) };
			} catch {
				// A broken value starts from the defaults.
			}
		}
	}

	#key = () => (this.org() ? `yard:all-items:${this.org()}` : null);

	get archived(): boolean {
		return isArchived(this.q);
	}

	get groups(): AllItemsGroupRows[] {
		const groups = groupRows(this.list?.items ?? [], this.list?.groups ?? [], this.display.group);
		return groups.map((group) => (this.collapsed.includes(group.id) ? { ...group, items: [] } : group));
	}

	get invalid(): string[] {
		return this.list?.invalid ?? [];
	}

	get query(): ItemQuery {
		const { group, sort, dir } = this.display;
		return { ...(this.q.trim() ? { q: this.q.trim() } : {}), group, sort, dir, limit: PAGE };
	}

	async load(): Promise<void> {
		const org = this.org();
		if (!org) return;
		void this.#readDirectory(org);
		const seq = ++this.#seq;
		this.loading = true;
		this.error = null;
		try {
			const list = await this.deps.list(org, this.query);
			if (seq === this.#seq) this.list = list;
		} catch (err) {
			if (seq === this.#seq) this.error = err instanceof Error ? err.message : String(err);
		} finally {
			if (seq === this.#seq) this.loading = false;
		}
	}

	/** The names the rows show, read once per org; unreadable, the rows go without them. */
	async #readDirectory(org: string): Promise<void> {
		if (!this.deps.directory || this.#directoryOrg === org) return;
		this.#directoryOrg = org;
		try {
			const directory = await this.deps.directory(org);
			if (this.#directoryOrg === org) this.directory = directory;
		} catch {
			this.#directoryOrg = null;
		}
	}

	async more(): Promise<void> {
		const org = this.org();
		const cursor = this.list?.nextCursor;
		if (!org || !cursor || this.loading) return;
		const seq = this.#seq;
		const next = await this.deps.list(org, { ...this.query, cursor });
		if (seq === this.#seq && this.list) this.list = { ...next, items: [...this.list.items, ...next.items], groups: this.list.groups };
	}

	setQuery(q: string): Promise<void> {
		this.q = q;
		return this.load();
	}

	setArchived(on: boolean): Promise<void> {
		return this.setQuery(withArchived(this.q, on));
	}

	setDisplay(patch: Partial<AllItemsDisplay>): Promise<void> {
		this.display = { ...this.display, ...patch };
		const key = this.#key();
		if (key) this.deps.storage?.setItem(key, JSON.stringify(this.display));
		return patch.group || patch.sort || patch.dir ? this.load() : Promise.resolve();
	}

	toggleColumn(column: AllItemsColumn): Promise<void> {
		const has = this.display.columns.includes(column);
		return this.setDisplay({ columns: has ? this.display.columns.filter((c) => c !== column) : ALL_COLUMNS.filter((c) => c === column || this.display.columns.includes(c)) });
	}

	toggleGroup(id: string): void {
		this.collapsed = this.collapsed.includes(id) ? this.collapsed.filter((g) => g !== id) : [...this.collapsed, id];
	}
}

/** `#m-filter`'s fields, in the design's order: what "+ Filter" offers. */
export const FILTER_MENU: readonly { field: string; label: string; example: string }[] = [
	{ field: "project", label: "Project", example: "project:" },
	{ field: "status", label: "Status", example: "status:" },
	{ field: "assignee", label: "Assignee", example: "assignee:me" },
	{ field: "agent", label: "Agent", example: "agent:" },
	{ field: "milestone", label: "Cycle", example: "milestone:" },
	{ field: "priority", label: "Priority", example: "priority:" },
	{ field: "label", label: "Label", example: "label:" },
	{ field: "parent", label: "Relation", example: "parent:" },
];

export interface FilterChip {
	/** The token's place in the filter, to take it out. */
	index: number;
	text: string;
	/** The field word the bar shows before the colon, unique in the bar ("status", a second one "status 2"). */
	key: string;
	/** What follows it: "is not done". */
	value: string;
	/** The API did not understand it. */
	broken: boolean;
}

const FIELD_WORDS: Record<string, string> = { milestone: "cycle", parent: "parent", is: "is" };

/** The bar's chips: "status is not done", "priority is high, urgent". */
export function chipsOf(q: string, invalid: readonly string[] = []): FilterChip[] {
	const seen = new Map<string, number>();
	return parseFilter(q).tokens.map((token, index) => {
		const word = FIELD_WORDS[token.field] ?? token.field;
		const value = token.field === "is" ? `${token.negate ? "not " : ""}${token.values.join(", ")}` : `${token.negate ? "is not" : "is"} ${token.values.join(", ").replace(/_/g, " ")}`;
		const n = (seen.get(word) ?? 0) + 1;
		seen.set(word, n);
		return {
			index,
			text: `${word} ${value}`,
			key: n > 1 ? `${word} ${n}` : word,
			value,
			broken: token.values.some((v) => invalid.includes(`${token.field}:${v}`)) || invalid.includes(token.field),
		};
	});
}

/** The filter without its `index`th token: a chip's ×. */
export function withoutToken(q: string, index: number): string {
	const parsed = parseFilter(q);
	return formatFilter({ tokens: parsed.tokens.filter((_, i) => i !== index), text: parsed.text });
}
