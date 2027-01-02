/**
 * The item page (sub-plan W 2.3, step W9): `/{org}/{scope}/items/{KEY-n}`, and the same item in the list's split
 * detail (`?item=KEY-n`). Reads the item by key (an old key answers with where it is now: the route replaces the
 * address), its container while it is dual-written (repos, box, context, attachments), and keeps the head's actions:
 * rename in place (F2), status by hand, close and reopen, delete with Undo and restore from the trash. The tabs' own
 * systems (Changes, Preview, Terminals, the box) are made here once per container, when their tab first shows.
 * Items still backed by a container take their title through it (`PATCH /containers/{id}`) and are not put in the
 * trash here (the API's 409 `legacy_item`): they close instead.
 */
import { untrack } from "svelte";
import type { CrewOverview, ItemDetail, ItemLookup, ItemPatch, ItemStoredStatus, Item, WorkspaceUsage } from "@yard/shared/contract";
import type { components } from "@yard/shared/openapi";
import type { KeyValueRow } from "@yard/shared/ui";
import { recall, remember } from "#lib/state/recall.ts";
import type { UndoEntry } from "#lib/undo/undo.svelte.ts";
import { ItemChanges, type ChangesRepo } from "./changes.svelte.ts";
import { PRIORITY_MARKS, reasonLabel, shortAgo, STATUS_MARKS } from "./format.ts";
import { tabOf, tabValue, type ItemTab, type MoreTab, type TabChoice } from "./tabs.ts";

export type ItemContainer = components["schemas"]["Container"];
export type BoxUsage = WorkspaceUsage["boxes"][number];

/** What the page reads and calls: the API in the app (`items-api.ts`), fakes in tests. */
export interface ItemPageDeps {
	lookup(org: string, ref: string, project: string | null): Promise<ItemLookup>;
	container(id: string): Promise<ItemContainer>;
	patch(id: string, body: ItemPatch): Promise<Item>;
	renameContainer(id: string, title: string): Promise<unknown>;
	/** Reopens the item's closed box (its worktrees come back). */
	reopenContainer?(id: string): Promise<unknown>;
	move(id: string, status: ItemStoredStatus | null): Promise<Item>;
	remove(id: string): Promise<Item>;
	restore(id: string): Promise<Item>;
	usage?(workspace: string): Promise<WorkspaceUsage>;
	crew?(container: string): Promise<CrewOverview>;
	/** Follows the item's project; `onchange` when this item changed. Returns what stops it. */
	follow?(project: string, itemId: string, onchange: () => void): () => void;
	undo?: { push(entry: UndoEntry, opts?: { toast?: boolean }): void };
	toast?: (text: string, tone?: "default" | "error") => void;
}

/** The tabs' systems, made by the app (`items-api.ts`); absent ones leave their tab empty. */
export interface ItemTools<G = unknown, A = unknown, P = unknown, T = unknown> {
	changes?: (container: ItemContainer) => ItemChanges;
	apps?: (container: ItemContainer) => A;
	previews?: (container: ItemContainer) => P;
	terminals?: (container: ItemContainer) => T;
	/** Unused by the page: lets a tool share its git. */
	git?: (container: ItemContainer, repo: ChangesRepo) => G;
}

export type ItemPageStatus = "loading" | "ready" | "not-found" | "error";

const message = (err: unknown) => (err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err));
const codeOf = (err: unknown) => (err as { code?: string; status?: number } | null)?.code ?? null;
const statusOf = (err: unknown) => (err as { status?: number } | null)?.status ?? null;

export class ItemPageState<A = unknown, P = unknown, T = unknown> {
	detail = $state.raw<ItemDetail | null>(null);
	container = $state.raw<ItemContainer | null>(null);
	status = $state<ItemPageStatus>("loading");
	error = $state<string | null>(null);
	choice = $state.raw<TabChoice>(tabOf(null));
	busy = $state<"rename" | "move" | "delete" | "restore" | null>(null);
	/** The delete dialog is open. */
	confirming = $state(false);
	box = $state.raw<BoxUsage | null>(null);
	boxLoaded = $state(false);
	crew = $state.raw<CrewOverview | null>(null);
	/** The setup failure's output is shown in full. */
	failureOpen = $state(false);

	#ref: { org: string; key: string; project: string | null } | null = null;
	#request = 0;
	#changes: { id: string; state: ItemChanges } | null = null;
	#apps: { id: string; state: A } | null = null;
	#previews: { id: string; state: P } | null = null;
	#terminals: { id: string; state: T } | null = null;

	constructor(
		readonly deps: ItemPageDeps,
		readonly tools: ItemTools<unknown, A, P, T> = {},
		/** An old key was asked for: the address is replaced with the item's key now. */
		readonly onredirect: (key: string) => void = () => {},
	) {}

	readonly item = $derived(this.detail?.item ?? null);
	readonly key = $derived(this.item?.key ?? this.#ref?.key ?? "");
	readonly legacy = $derived(!!(this.item?.containerId || this.item?.taskId));
	readonly deleted = $derived(!!this.item?.deletedAt);
	readonly closed = $derived(this.item?.status === "done");
	/** The item's own title: its container keeps only the first 80 characters of it. */
	readonly title = $derived(this.item?.title ?? this.container?.title ?? "");
	readonly tab = $derived<ItemTab>(this.choice.tab);
	readonly more = $derived<MoreTab | null>(this.choice.more);
	readonly tabParam = $derived(tabValue(this.choice));
	/** The setup failure the box stopped on, when there is one. */
	readonly failure = $derived(this.container?.error ? { message: this.container.error, detail: this.container.errorDetail ?? null, auth: this.container.errorAuth } : null);
	readonly repos = $derived<ChangesRepo[]>(
		(this.container?.repos ?? []).map((repo) => ({ linkId: repo.linkId, slug: repo.slug, mode: repo.mode, worktreeRemoved: repo.worktreeRemoved, checkedOut: repo.checkedOut, additions: repo.additions, deletions: repo.deletions, dirty: repo.dirty, commits: repo.commits })),
	);
	readonly diffStat = $derived(this.container ? { add: this.container.additions, del: this.container.deletions } : null);

	/** The Inspector's rows (the right panel). */
	readonly props = $derived.by((): KeyValueRow[] => {
		const item = this.item;
		if (!item) return [];
		const rows: KeyValueRow[] = [
			{ key: "Key", value: item.key, mono: true },
			{ key: "Status", value: `${STATUS_MARKS[item.status].label} · ${reasonLabel(item.statusReason)}` },
			{ key: "Priority", value: PRIORITY_MARKS[item.priority].label },
			{ key: "Kind", value: item.kind },
		];
		if (item.agentState) rows.push({ key: "Agent", value: item.agentState.replace(/_/g, " ") });
		if (this.container?.agent.provider) rows.push({ key: "Model", value: [this.container.agent.provider, this.container.agent.model].filter(Boolean).join(" · ") });
		if (item.dueOn) rows.push({ key: "Due", value: item.dueOn });
		rows.push({ key: "Updated", value: shortAgo(item.updatedAt) });
		if (this.detail?.aliases.length) rows.push({ key: "Also", value: this.detail.aliases.join(", "), mono: true });
		return rows;
	});

	// ── Reading ─────────────────────────────────────────────────────────────

	async load(org: string, key: string, project: string | null): Promise<void> {
		const same = this.#ref?.key === key && this.#ref.org === org && this.#ref.project === project;
		this.#ref = { org, key, project };
		const request = ++this.#request;
		const known = `item:${org}:${project ?? ""}:${key}`;
		if (!same) {
			// An item seen before shows as it was, and is read again behind it.
			const last = recall<{ detail: ItemDetail; container: ItemContainer | null }>(known);
			this.status = last ? "ready" : "loading";
			this.detail = last?.detail ?? null;
			this.container = last?.container ?? null;
			this.box = null;
			this.boxLoaded = false;
			this.crew = null;
		}
		try {
			const found = await this.deps.lookup(org, key, project);
			if (request !== this.#request) return;
			if (found.redirect) {
				this.onredirect(found.redirect.key);
				return;
			}
			if (!found.item) {
				this.status = "not-found";
				return;
			}
			this.detail = found.item;
			this.status = "ready";
			this.error = null;
			const containerId = found.item.item.containerId;
			if (containerId) await this.#loadContainer(containerId, request);
			else this.container = null;
			if (request === this.#request) remember(known, { detail: found.item, container: this.container });
		} catch (err) {
			if (request !== this.#request) return;
			if (statusOf(err) === 404 || codeOf(err) === "item_not_found") this.status = "not-found";
			else if (!this.detail) {
				this.status = "error";
				this.error = message(err);
			}
		}
	}

	async #loadContainer(id: string, request = this.#request): Promise<void> {
		try {
			const container = await this.deps.container(id);
			if (request === this.#request) this.container = container;
		} catch {
			// The page works without it: the tabs that need the box say it is not there.
		}
	}

	/** Reads it again (a realtime event, after an action). */
	async refresh(): Promise<void> {
		const ref = this.#ref;
		if (ref) await this.load(ref.org, ref.key, ref.project);
	}

	follow(): () => void {
		const item = this.item;
		if (!item || !this.deps.follow) return () => {};
		let timer: ReturnType<typeof setTimeout> | null = null;
		const off = this.deps.follow(item.projectId, item.id, () => {
			if (timer) clearTimeout(timer);
			timer = setTimeout(() => void this.refresh(), 250);
		});
		return () => {
			if (timer) clearTimeout(timer);
			off();
		};
	}

	setTab(value: string | null): void {
		this.choice = tabOf(value);
	}

	// ── The head's actions ──────────────────────────────────────────────────

	/** Takes an item saved elsewhere on the page (its repositories). */
	take(item: Item): void {
		this.#put(item);
	}

	#put(item: Item): void {
		if (this.detail) this.detail = { ...this.detail, item: { ...this.detail.item, ...item } };
	}

	/** Renames in place; a rejection reopens the edit with its message. */
	async rename(title: string): Promise<void> {
		const item = this.item;
		const text = title.trim();
		if (!item || !text || text === this.title) return;
		const before = this.title;
		this.busy = "rename";
		try {
			await this.#rename(item, text);
			this.deps.undo?.push({ label: `Renamed ${item.key}`, undo: () => this.#rename(item, before), redo: () => this.#rename(item, text) });
		} catch (err) {
			throw new Error(message(err));
		} finally {
			this.busy = null;
		}
	}

	async #rename(item: Item, title: string): Promise<void> {
		if (item.containerId) {
			await this.deps.renameContainer(item.containerId, title);
			if (this.container) this.container = { ...this.container, title };
			this.#put({ ...item, title });
		} else this.#put(await this.deps.patch(item.id, { title }));
	}

	/** Status by hand (null: derived again). Never starts an agent. */
	async move(status: ItemStoredStatus | null): Promise<boolean> {
		const item = this.item;
		if (!item || this.busy) return false;
		const before = item.statusOverride as ItemStoredStatus | null;
		this.busy = "move";
		try {
			this.#put(await this.deps.move(item.id, status));
			const to = this.item!.status;
			this.deps.undo?.push(
				{
					label: `Moved ${item.key} to ${STATUS_MARKS[to].label} · by hand, no agent starts`,
					undo: async () => this.#put(await this.deps.move(item.id, before)),
					redo: async () => this.#put(await this.deps.move(item.id, status)),
				},
				{ toast: true },
			);
			return true;
		} catch (err) {
			this.deps.toast?.(`Could not move ${item.key}: ${message(err)}`, "error");
			return false;
		} finally {
			this.busy = null;
		}
	}

	close = () => this.move("done");
	reopen = () => this.move(null);

	/** Reopens the closed box (the next step's closed view), then reads the item again. */
	async reopenBox(): Promise<boolean> {
		const container = this.container;
		if (!container || !this.deps.reopenContainer || this.busy) return false;
		this.busy = "move";
		try {
			await this.deps.reopenContainer(container.id);
			await this.refresh();
			return true;
		} catch (err) {
			this.deps.toast?.(`Could not reopen the work: ${message(err)}`, "error");
			return false;
		} finally {
			this.busy = null;
		}
	}

	askDelete(): void {
		if (this.legacy) {
			this.deps.toast?.("This item still follows its container: close it instead.", "error");
			return;
		}
		this.confirming = true;
	}

	cancelDelete(): void {
		this.confirming = false;
	}

	/** Puts it in the trash (the page shows it deleted, with Restore); Undo takes it out. */
	async remove(): Promise<boolean> {
		const item = this.item;
		if (!item || this.busy) return false;
		this.busy = "delete";
		try {
			this.#put(await this.deps.remove(item.id));
			this.confirming = false;
			this.deps.undo?.push({ label: `Deleted ${item.key}`, undo: () => this.restore() }, { toast: true });
			return true;
		} catch (err) {
			this.deps.toast?.(codeOf(err) === "legacy_item" ? "This item still follows its container: close it instead." : `Could not delete ${item.key}: ${message(err)}`, "error");
			this.confirming = false;
			return false;
		} finally {
			this.busy = null;
		}
	}

	async restore(): Promise<boolean> {
		const item = this.item;
		if (!item) return false;
		this.busy = "restore";
		try {
			this.#put(await this.deps.restore(item.id));
			return true;
		} catch (err) {
			this.deps.toast?.(`Could not restore ${item.key}: ${message(err)}`, "error");
			return false;
		} finally {
			this.busy = null;
		}
	}

	// ── The tabs' systems ──────────────────────────────────────────────────

	/** Made once per container, the first time it is asked for (inside a component's render, so untracked). */
	#once<S>(slot: { id: string; state: S } | null, make: ((c: ItemContainer) => S) | undefined, set: (v: { id: string; state: S }) => void): S | null {
		const container = this.container;
		if (!container || !make) return null;
		if (slot?.id === container.id) return slot.state;
		const state = untrack(() => make(container));
		set({ id: container.id, state });
		return state;
	}

	get changes(): ItemChanges | null {
		return this.#once(this.#changes, this.tools.changes, (v) => (this.#changes = v));
	}
	get apps(): A | null {
		return this.#once(this.#apps, this.tools.apps, (v) => (this.#apps = v));
	}
	get previews(): P | null {
		return this.#once(this.#previews, this.tools.previews, (v) => (this.#previews = v));
	}
	get terminals(): T | null {
		return this.#once(this.#terminals, this.tools.terminals, (v) => (this.#terminals = v));
	}

	/** The box's use (CPU, memory, out-of-memory kills) from the workspace's usage. */
	async loadBox(): Promise<void> {
		const container = this.container;
		if (!container || !this.deps.usage) return;
		try {
			const usage = await this.deps.usage(container.workspaceId);
			this.box = usage.boxes.find((box) => box.container === container.slug) ?? null;
		} catch {
			this.box = null;
		} finally {
			this.boxLoaded = true;
		}
	}

	async loadCrew(): Promise<void> {
		const container = this.container;
		if (!container || !this.deps.crew || this.crew) return;
		try {
			this.crew = await this.deps.crew(container.id);
		} catch {
			this.crew = { rules: [], settings: null as unknown as CrewOverview["settings"] };
		}
	}

	toggleFailure(): void {
		this.failureOpen = !this.failureOpen;
	}
}

/** What the box panel warns of: out-of-memory kills in the last day, or memory near its limit. */
export function boxNotice(box: BoxUsage | null): { tone: "warning" | "danger"; title: string; text: string } | null {
	if (!box) return null;
	if (box.oomKills24h > 0) {
		const last = box.lastOomKill?.command ? ` The last one stopped \`${box.lastOomKill.command}\`.` : "";
		return { tone: "danger", title: `${box.oomKills24h} out-of-memory ${box.oomKills24h === 1 ? "kill" : "kills"} today`, text: `The box ran out of memory.${last} Give it a higher memory limit, or run less at once.` };
	}
	if (box.memBytes != null && box.memLimitBytes && box.memBytes / box.memLimitBytes > 0.9) return { tone: "warning", title: "Memory nearly full", text: "The box uses over 90% of its memory limit." };
	return null;
}
