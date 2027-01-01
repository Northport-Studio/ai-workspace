/**
 * Demo items for the Items stories of /design-system (W6, W8, W9): a project's rows in every status, with fakes
 * for the list, the board and the item page, so the stories run without the API.
 */
import type { Item, ItemDetail, ItemStatus, ItemSummary } from "@yard/shared/contract";
import { BoardState } from "#lib/items/board.svelte.ts";
import { statusAfterMove } from "#lib/items/format.ts";
import { ItemPageState, type ItemContainer } from "#lib/items/item.svelte.ts";
import type { AppsView } from "#lib/apps/apps.svelte.ts";
import type { ProjectPreviews } from "#lib/container/previews.svelte.ts";
import type { TerminalList } from "#lib/terminal/list.svelte.ts";
import { ItemsListState, type ItemsDeps } from "#lib/items/items.svelte.ts";
import { queueOrder, rowWork, type RowWork } from "#lib/items/row-work.ts";
import type { WorkContainer } from "#lib/items/views/projects-table.ts";

/** A fixed clock, so screenshots do not change from run to run. */
export const ITEMS_NOW = Date.UTC(2026, 9, 4, 9, 41, 0);
const ago = (min: number) => new Date(ITEMS_NOW - min * 60_000).toISOString();

const ROWS: [title: string, status: ItemStatus, reason: ItemSummary["statusReason"], agent: ItemSummary["agentState"], priority: ItemSummary["priority"], min: number][] = [
	["Approve the checkout copy", "needs_you", "review", "idle", "high", 4],
	["Agent asks: which currency for refunds?", "needs_you", "awaiting_input", "awaiting_input", "urgent", 12],
	["Bulk select in the users table", "agents_working", "running", "running", "medium", 2],
	["Retry failed webhooks with backoff", "agents_working", "background", "background", "none", 35],
	["Export invoices as CSV", "queued", "queued", "queued", "low", 90],
	["Dark mode for the billing pages", "planned", "not_started", null, "medium", 60 * 26],
	["Rate limit the public API", "planned", "not_started", null, "high", 60 * 50],
	["Remove the old onboarding flow", "planned", "not_started", null, "none", 60 * 24 * 6],
	["Fix login redirect loop on Safari", "done", "merged", null, "high", 60 * 30],
	["Upgrade to Postgres 17", "done", "marked_done", null, "none", 60 * 24 * 9],
];

/** The org's and the project's labels (w18 F2). */
export const DEMO_LABELS = [
	{ id: "lbl_bug", projectId: "p-demo", name: "bug", color: 1 },
	{ id: "lbl_billing", projectId: "p-demo", name: "billing", color: 4 },
	{ id: "lbl_ux", projectId: null, name: "ux", color: 6 },
	{ id: "lbl_perf", projectId: null, name: "perf", color: 8 },
];
const tag = (...ids: string[]) => ids.map((id) => DEMO_LABELS.find((l) => l.id === id)!).map(({ id, name, color }) => ({ id, name, color }));

/** Labels, blockers and the latest run, by row. */
const EXTRAS: Record<number, Pick<ItemSummary, "labels" | "blockedBy" | "run">> = {
	0: { labels: tag("lbl_billing", "lbl_ux") },
	1: { labels: tag("lbl_billing"), run: { id: "run_demo_1", number: 1188, status: "running", machine: "mac-mini" } },
	2: { labels: tag("lbl_ux"), run: { id: "run_demo_2", number: 1192, status: "running", machine: "gpu-box" } },
	3: { labels: tag("lbl_bug"), run: { id: "run_demo_3", number: 1190, status: "running", machine: "gpu-box" } },
	5: { labels: tag("lbl_ux", "lbl_billing"), blockedBy: [{ id: "demo-8", key: "NORTH-127" }] },
	6: { labels: tag("lbl_perf"), blockedBy: [{ id: "demo-5", key: "NORTH-124" }, { id: "demo-8", key: "NORTH-127" }] },
	8: { labels: tag("lbl_bug"), run: { id: "run_demo_4", number: 1171, status: "succeeded", machine: "gpu-box" } },
};

export function demoItems(): ItemSummary[] {
	return ROWS.map(([title, status, statusReason, agentState, priority, min], i) => ({
		labels: [],
		blockedBy: [],
		run: null,
		...EXTRAS[i],
		id: `demo-${i + 1}`,
		key: `NORTH-${120 + i}`,
		projectId: "p-demo",
		orgId: "o-demo",
		number: 120 + i,
		kind: "task",
		title,
		status,
		statusReason,
		statusOverride: status === "done" && statusReason === "marked_done" ? "done" : null,
		agentState,
		priority,
		parentId: null,
		assigneeUserId: null,
		assigneeAgentId: null,
		milestoneId: null,
		dueOn: null,
		deletedAt: null,
		createdAt: ago(min + 600),
		updatedAt: ago(min),
	})) as ItemSummary[];
}

/** More rows that wait on a person, for the list: every action, the longest title and the emptiest rows. */
const WAITING: [title: string, reason: ItemSummary["statusReason"], agent: ItemSummary["agentState"], priority: ItemSummary["priority"], min: number, labels: string[]][] = [
	["Invoices are sent twice when the payment webhook is retried while the first delivery is still being handled by another worker", "conflict", "idle", "urgent", 18, ["lbl_bug", "lbl_billing", "lbl_perf"]],
	["Search", "plan_approval", "idle", "none", 47, []],
	["Import contacts from a CSV file", "error", "error", "low", 180, ["lbl_ux"]],
];

/** What each working row's box says: its agent, changed lines, and how many of its five steps are done. */
const BOXES: Record<string, [agent: string, additions: number, deletions: number, done?: number, doing?: string]> = {
	"NORTH-120": ["claude", 184, 37],
	"NORTH-121": ["codex", 0, 0],
	"NORTH-122": ["claude", 92, 14, 3, "Running tests"],
	"NORTH-123": ["codex", 0, 0, 1, "Editing files"],
	"NORTH-128": ["claude", 31, 8],
	"NORTH-130": ["codex", 12_480, 8_660],
	"NORTH-131": ["claude", 0, 0],
	"NORTH-132": ["claude", 9, 2],
};

/** The list's rows: the demo items and the ones that wait on a person. */
export function demoWorkItems(): ItemSummary[] {
	const items = demoItems();
	const waiting = WAITING.map(([title, statusReason, agentState, priority, min, labels], i) => ({
		...items[0]!,
		id: `demo-${items.length + i + 1}`,
		key: `NORTH-${120 + items.length + i}`,
		number: 120 + items.length + i,
		title,
		statusReason,
		agentState,
		priority,
		labels: tag(...labels),
		createdAt: ago(min + 600),
		updatedAt: ago(min),
	}));
	return [...items, ...waiting].map((item) => ({ ...item, containerId: BOXES[item.key] ? `c-${item.key}` : null }));
}

/** What a demo row's work says, as the page reads it from the item's box. */
export function demoWork(item: ItemSummary): RowWork {
	const box = BOXES[item.key];
	if (!box) return rowWork(item, null, queueOrder(demoItems()).get(item.key) ?? null);
	const [provider, additions, deletions, done, doing] = box;
	const plan = done == null ? [] : Array.from({ length: 5 }, (_, i) => ({ text: `Step ${i + 1}`, status: i < done ? "completed" : i === done ? "in_progress" : "pending" }));
	return rowWork(item, { agent: { provider }, additions, deletions, plan, progress: null, activity: doing ? { text: doing } : null } as unknown as WorkContainer);
}

function fakeList(rows: ItemSummary[]): ItemsDeps {
	let store = rows.map((r) => ({ ...r }));
	const asItem = (row: ItemSummary) => row as unknown as Item;
	return {
		async list() {
			const groups = (["needs_you", "agents_working", "queued", "planned", "done"] as const).map((id) => ({ id, label: id, count: store.filter((r) => r.status === id).length }));
			return { items: store, groups, total: store.length, nextCursor: null, invalid: [] } as never;
		},
		async create(_project, body) {
			const row = { ...store[0]!, id: `demo-${store.length + 1}`, key: `NORTH-${200 + store.length}`, title: body.title, status: "planned", statusReason: "not_started", agentState: null } as ItemSummary;
			store = [row, ...store];
			return asItem(row);
		},
		async move(id, status) {
			store = store.map((r) => (r.id === id ? { ...r, status: statusAfterMove(status, "planned"), statusOverride: status === "done" || status === "dropped" || status === "planned" ? status : null } : r));
			return asItem(store.find((r) => r.id === id)!);
		},
		async remove(id) {
			const row = store.find((r) => r.id === id)!;
			store = store.filter((r) => r.id !== id);
			return asItem(row);
		},
		async restore(id) {
			return asItem(rows.find((r) => r.id === id)!);
		},
		toast: () => {},
		storage: null,
	};
}

/** The list and the board on demo rows, read once. */
export function demoList(empty = false, rows: ItemSummary[] = demoItems()): { list: ItemsListState; board: BoardState } {
	const list = new ItemsListState(fakeList(empty ? [] : rows), () => ({ org: "o-demo", project: "p-demo" }));
	void list.load();
	return { list, board: new BoardState(list) };
}

const CONTAINER = {
	id: "c-demo",
	slug: "bulk-select",
	title: "Bulk select in the users table",
	workspaceId: "w-demo",
	status: "running",
	agent: { provider: "claude", model: null, effort: null },
	closedAt: null,
	mergeQueue: null,
	readyToMergeAt: null,
	repos: [],
	additions: 184,
	deletions: 37,
	error: null,
	errorAuth: null,
	errorDetail: null,
	plan: [
		{ text: "Read the users table and its row component", status: "completed" },
		{ text: "Add a checkbox column and the Selection state", status: "completed" },
		{ text: "Shift-click ranges and ⌘A", status: "in_progress" },
		{ text: "Bulk actions bar: Assign, Archive, Delete", status: "pending" },
		{ text: "Tests for the selection and the bar", status: "pending" },
	],
	criteria: {
		done: 2,
		total: 5,
		open: [
			{ text: "Shift-click selects a range of rows", reason: null, blocked: null, priority: "must", area: null, tags: [] },
			{ text: "The bulk bar shows Assign, Archive and Delete", reason: null, blocked: null, priority: "must", area: null, tags: [] },
			{ text: "⌘A selects every row on the page", reason: "Waiting on the keyboard map", blocked: null, priority: "should", area: null, tags: [] },
		],
		skipped: [],
		breakdown: { marked: true, priorities: { must: { done: 2, total: 4, skipped: 0 }, should: { done: 0, total: 1, skipped: 0 }, nice: { done: 0, total: 0, skipped: 0 } } },
		acceptedAt: null,
		ticks: [
			{ text: "Every row has a checkbox", tickedAt: ago(40), commits: {} },
			{ text: "The header checkbox selects the page", tickedAt: ago(20), commits: {} },
		],
		lastCheck: null,
	},
	progress: {
		state: "in_progress",
		currentPhase: 2,
		updated: ago(3),
		lastAction: "Wiring shift-click",
		nextStep: null,
		phases: [
			{ title: "Selection", steps: [
				{ n: 1, text: "Add a checkbox column", status: "done", note: null, commit: null },
				{ n: 2, text: "Selection state", status: "done", note: null, commit: null },
			] },
			{ title: "Bulk actions", steps: [
				{ n: 3, text: "Shift-click ranges and ⌘A", status: "in_progress", note: null, commit: null },
				{ n: 4, text: "Bulk actions bar", status: "pending", note: null, commit: null },
				{ n: 5, text: "Tests for the selection and the bar", status: "pending", note: null, commit: null },
			] },
		],
	},
	linkedItems: [
		{ kind: "doc", id: "doc_users01", label: "Users table spec" },
		{ kind: "prototype", id: "bulk-bar", label: "Bulk bar prototype" },
	],
	context: [{ key: "doc:spec", kind: "doc", title: "Users table spec", files: 1 }],
	attachments: [],
} as unknown as ItemContainer;

/** An item's page on a demo item: `state` picks loading, ready, deleted or not found. */
export function demoItemPage(state: "ready" | "loading" | "deleted" | "not-found" | "failure", tab: string | null): ItemPageState<AppsView, ProjectPreviews, TerminalList> {
	const row = demoItems()[2]!;
	const item = { ...row, slug: "bulk-select", bundlePath: ".yard/items/NORTH-122", accountId: null, remoteMachineId: null, containerId: "c-demo", taskId: null, lifecycle: null, plan: null, progress: null, report: null, links: [], needs: [], review: null, deletedAt: state === "deleted" ? ago(5) : null } as unknown as Item;
	const detail: ItemDetail = { item, children: demoItems().slice(5, 7), outputs: { branches: [{ repo: "northport/web", branch: "yard/bulk-select", prUrl: "https://example.invalid/pr/482" }], files: [], reportAt: null }, aliases: [] } as unknown as ItemDetail;
	const page = new ItemPageState<AppsView, ProjectPreviews, TerminalList>({
		lookup: async () => (state === "not-found" ? { item: null, redirect: null } : { item: detail, redirect: null }) as never,
		container: async () => (state === "failure" ? ({ ...CONTAINER, error: "The box could not clone northport/web", errorDetail: { output: "fatal: could not read Username for 'https://github.com'" } } as unknown as ItemContainer) : CONTAINER),
		patch: async (_id, body) => ({ ...item, ...(body as object) }) as Item,
		renameContainer: async () => {},
		move: async (_id, status) => ({ ...item, status: statusAfterMove(status, "agents_working") }) as Item,
		remove: async () => ({ ...item, deletedAt: ago(0) }) as Item,
		restore: async () => ({ ...item, deletedAt: null }) as Item,
	});
	page.setTab(tab);
	if (state !== "loading") void page.load("o-demo", item.key, "p-demo");
	return page;
}
