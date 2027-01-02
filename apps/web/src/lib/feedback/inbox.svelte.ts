import type { components } from "@yard/shared/client";
import { feedbackHeadline, feedbackRequestText } from "@yard/shared";
import type { IconName } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { API_URL } from "#lib/env.ts";
import { copyText } from "@yard/shared/ui/dnd/clipboard.ts";
import { errorText } from "#lib/format/nav.ts";
import type { ToastAction } from "#lib/state/toasts.svelte.ts";
import { UNDO_MS, undoDeletes as appUndoDeletes, type InlinePlace, type InlineUndo, type UndoDeletes } from "#lib/state/undo-delete.svelte.ts";
import { countSources, fromSource, type FeedbackSourceFilter } from "./sources.ts";
import { Selection } from "#lib/workspace/selection.svelte.ts";

export type { FeedbackSourceFilter } from "./sources.ts";

type S = components["schemas"];
export type FeedbackEntry = S["FeedbackEntry"];
export type FeedbackForm = S["FeedbackForm"];
export type FeedbackEmailField = S["FeedbackEmailField"];
export type FeedbackView = "inbox" | "archived";
export type FeedbackStatus = FeedbackEntry["status"];
/** Which states the list shows: every entry, or only the new, seen, in progress or done ones. */
export type FeedbackStateFilter = FeedbackStatus | "all";

interface Host {
	workspaceId: string;
	workspaceName: string;
	canEdit: () => boolean;
	toast: (text: string, tone?: "default" | "error", action?: ToastAction) => void;
	/** The workspace's address (`/org/w/slug`): a delete waiting for its Undo is committed when the person leaves it. */
	scope?: string;
	/** Where Undo is offered; the app's one unless a test passes its own. */
	undos?: UndoDeletes;
}

/** A row of the list: an entry, or what is left of one that was removed (with its Undo). */
export type FeedbackRow = { kind: "entry"; key: string; entry: FeedbackEntry } | { kind: "removed"; key: string; removed: InlineUndo };

const STATUS_WORD = { new: "new", seen: "seen", in_progress: "in progress", done: "done" } as const;
const STATUS_ICON: Record<FeedbackStatus, IconName> = { new: "circle", seen: "eye", in_progress: "play", done: "check" };
const entriesNoun = (n: number) => `${n} ${n === 1 ? "entry" : "entries"}`;
/** How long rows animate after a removal: other changes of the list (a filter, a reload) do not. */
const MOTION_MS = 400;

/** A task's title is at most this long (`CreateTaskBody`). */
const ITEM_TITLE_MAX = 300;

/**
 * The item made from an entry: titled after it, with the request an agent would be asked for as its body. Yard's own
 * feedback names its page by path, so `host` goes in front.
 */
export function itemOf(entry: FeedbackEntry, host: string): { title: string; body: string } {
	const headline = feedbackHeadline(entry);
	const title = headline.length > ITEM_TITLE_MAX ? `${headline.slice(0, ITEM_TITLE_MAX - 1).trimEnd()}…` : headline;
	return { title, body: feedbackRequestText({ ...entry, host: entry.source === "yard" ? host : null }) };
}

/** An item about to be made from an entry, as the person edits it: its title, and its description (the agent's prompt). */
export interface ItemDraft {
	entryId: string;
	title: string;
	body: string;
}

export interface FormDraft {
	title: string;
	slug: string;
	description: string;
	email: FeedbackEmailField;
	published: boolean;
}

/**
 * A workspace's Feedback page: the inbox and the archive, and the hosted form's setup. One instance per page.
 */
const keptSelections = new Map<string, string[]>();

export class FeedbackInbox {
	readonly #host: Host;
	readonly #undos: UndoDeletes;
	view = $state<FeedbackView>("inbox");
	entries = $state.raw<FeedbackEntry[] | null>(null);
	counts = $state({ inbox: 0, archived: 0 });
	error = $state<string | null>(null);
	/** The entry or action in flight. */
	busy = $state<string | null>(null);

	/** The state the list is filtered to; it stays when switching between the inbox and the archive. */
	state = $state<FeedbackStateFilter>("new");
	/**
	 * Where the entries the list shows come from: what people sent, until another tab is chosen (follow-ups of closed
	 * projects are not mixed in by default). It stays when switching between the inbox and the archive too.
	 */
	source = $state<FeedbackSourceFilter>("feedback");
	/** How many entries of the list come from each source. */
	readonly sourceCounts = $derived.by(() => countSources(this.#kept ?? []));
	/** The entries, less those deleted a moment ago whose Undo is still offered. */
	readonly #kept = $derived(this.entries?.filter((e) => !this.#undos.isHidden(`feedback:${e.id}`)) ?? null);
	/** The entries of the chosen source, whatever their state. */
	readonly #ofSource = $derived(this.#kept && this.source !== "all" ? this.#kept.filter((e) => fromSource(e, this.source)) : this.#kept);
	/** How many entries of the chosen source are in each state: the summary above the list. */
	readonly stateCounts = $derived.by(() => {
		const counts = { all: 0, new: 0, seen: 0, in_progress: 0, done: 0 };
		for (const e of this.#ofSource ?? []) {
			counts.all++;
			counts[e.status]++;
		}
		return counts;
	});
	/** The entries the list shows: those of the chosen source and state. */
	readonly shown = $derived(this.#ofSource && this.state !== "all" ? this.#ofSource.filter((e) => e.status === this.state) : this.#ofSource);
	/** Which list the removed rows belong to: this workspace's inbox or archive. */
	readonly #list = $derived.by(() => `feedback:${this.#host.workspaceId}:${this.view}`);
	/** The removed rows of this list, oldest first: each in the place of the entry it was. */
	readonly removed = $derived.by(() => this.#undos.inlineFor(this.#list));
	/** How long a removed row offers Undo, and the keys that take it back (the row says them). */
	readonly undoMs = UNDO_MS;
	get undoKeys(): { keys: string; ariaKeys: string } {
		return this.#undos.undoKeys;
	}
	/** What the list draws: the shown entries, with each removed row where its entry was. */
	readonly rows = $derived(placeRemoved(this.shown ?? [], this.removed));
	/** Rows animate (collapse, slide up) only for a removal, not when a filter or a reload changes the list. */
	moving = $state(false);
	/** The removed row whose Undo takes the focus when it shows: the control that removed the entry left with it. */
	focusRemoved = $state<string | null>(null);
	#motionTimer: ReturnType<typeof setTimeout> | null = null;

	/** The ticked entries, by id: to make one project or prototype from, or to mark or archive together. Only entries the list shows. */
	readonly selection = new Selection();
	/** The ticked entries, in the order the list shows them. */
	readonly selected = $derived(this.shown?.filter((e) => this.selection.has(e.id)) ?? []);
	/** Every entry the list shows is ticked. */
	readonly allSelected = $derived(!!this.shown?.length && this.selected.length === this.shown.length);

	form = $state.raw<FeedbackForm | null>(null);
	settingsLoaded = $state(false);

	/** The form dialog's fields while it is open. */
	draft = $state<FormDraft | null>(null);
	draftError = $state<string | null>(null);

	/** The items about to be made, one per entry, while their dialog is open: nothing is made before `makeItems`. */
	itemDrafts = $state<ItemDraft[] | null>(null);
	#openItems: () => void = () => {};

	constructor(host: Host) {
		this.#host = host;
		this.#undos = host.undos ?? appUndoDeletes;
	}

	get canEdit(): boolean {
		return this.#host.canEdit();
	}

	/** Where an API key sends entries. */
	get apiUrl(): string {
		return `${API_URL}/v1/workspaces/${this.#host.workspaceId}/feedback`;
	}

	async start(): Promise<void> {
		await Promise.all([this.load(), this.loadSettings()]);
		const kept = keptSelections.get(this.#host.workspaceId);
		if (kept) this.selection.ids = kept;
		keptSelections.delete(this.#host.workspaceId);
		this.#keepSelected();
	}

	/** Leaving the page (for the start box, to make something from the selection): the selection is there on the way back. */
	remember(): void {
		if (this.selection.ids.length) keptSelections.set(this.#host.workspaceId, [...this.selection.ids]);
	}

	async load(): Promise<void> {
		const view = this.view;
		try {
			const found = await unwrap(api.GET("/v1/workspaces/{ws}/feedback", { params: { path: { ws: this.#host.workspaceId }, query: { archived: view === "archived" ? "true" : "false" } } }));
			// A slow answer for the list that was left is dropped.
			if (view !== this.view) return;
			this.entries = found.entries as FeedbackEntry[];
			this.#keepSelected();
			this.counts = { inbox: found.inbox, archived: found.archived };
			this.error = null;
		} catch (err) {
			if (view === this.view) this.error = errorText(err);
		}
	}

	async loadSettings(): Promise<void> {
		try {
			const found = await unwrap(api.GET("/v1/workspaces/{ws}/feedback/settings", { params: { path: { ws: this.#host.workspaceId } } }));
			this.form = found.form;
			this.settingsLoaded = true;
		} catch (err) {
			this.#host.toast(errorText(err), "error");
		}
	}

	show(view: FeedbackView): void {
		if (view === this.view) return;
		this.view = view;
		this.entries = null;
		this.error = null;
		this.focusRemoved = null;
		this.selection.clear();
		void this.load();
	}

	/** Shows only the entries of one state, or all of them; entries it hides are no longer selected. */
	filter(state: FeedbackStateFilter): void {
		if (state === this.state) return;
		this.state = state;
		this.#keepSelected();
	}

	/** Shows only feedback people sent, only follow-ups, or both; entries it hides are no longer selected. */
	filterSource(source: FeedbackSourceFilter): void {
		if (source === this.source) return;
		this.source = source;
		this.#keepSelected();
	}

	toggle(id: string, on: boolean): void {
		if (on !== this.selection.has(id)) this.selection.toggle(id);
	}

	/** "Select all": ticks every entry the list shows, or none once all are. */
	selectAll(on: boolean): void {
		this.selection.replace(on ? (this.shown?.map((e) => e.id) ?? []) : []);
	}

	clearSelection(): void {
		this.selection.clear();
	}

	/** An entry that left the list (archived, deleted, gone after a reload, hidden by the state filter) is no longer selected. */
	#keepSelected(): void {
		this.selection.prune(this.shown?.map((e) => e.id) ?? []);
	}

	async #run(key: string, work: () => Promise<void>): Promise<boolean> {
		if (this.busy) return false;
		this.busy = key;
		try {
			await work();
			return true;
		} catch (err) {
			this.#host.toast(errorText(err), "error");
			return false;
		} finally {
			this.busy = null;
		}
	}

	/**
	 * Marks one entry. When the state filter then hides it, it leaves the list as a removed row ("marked done") whose
	 * Undo takes the mark back; otherwise the toast offers Undo, as before.
	 */
	setStatus(id: string, status: FeedbackEntry["status"]): Promise<boolean> {
		const entry = this.entries?.find((e) => e.id === id);
		const leaves = this.state !== "all" && this.state !== status && !!this.shown?.some((e) => e.id === id);
		const place = entry && leaves ? this.#place(id, STATUS_ICON[status]) : null;
		return this.#run(id, async () => {
			const { takeBack, ...next } = await unwrap(api.PATCH("/v1/feedback-entries/{id}", { params: { path: { id } }, body: { status } }));
			if (place) this.#moving();
			this.entries = this.entries?.map((e) => (e.id === id ? (next as FeedbackEntry) : e)) ?? null;
			this.#keepSelected();
			if (!takeBack) return;
			if (place && entry) this.#offerTakeBack(`"${feedbackHeadline(entry)}" marked ${STATUS_WORD[status]}`, place, takeBack);
			else this.#host.toast(`Marked ${status}`, "default", this.#undo(takeBack));
		});
	}

	/** Archives one entry (or, in the archive, moves it back to the inbox): it leaves the list as a removed row with Undo. */
	setArchived(id: string, archived: boolean): Promise<boolean> {
		const entry = this.entries?.find((e) => e.id === id);
		const place = entry && this.shown?.some((e) => e.id === id) ? this.#place(id, "archive") : null;
		return this.#run(id, async () => {
			const { takeBack } = await unwrap(api.PATCH("/v1/feedback-entries/{id}", { params: { path: { id } }, body: { archived } }));
			this.#moving();
			this.entries = this.entries?.filter((e) => e.id !== id) ?? null;
			this.#keepSelected();
			this.counts = { inbox: this.counts.inbox + (archived ? -1 : 1), archived: this.counts.archived + (archived ? 1 : -1) };
			const text = archived ? "archived" : "moved back to the inbox";
			if (place && entry && takeBack) this.#offerTakeBack(`"${feedbackHeadline(entry)}" ${text}`, place, takeBack);
			else this.#host.toast(archived ? "Archived" : "Moved back to the inbox", "default", this.#undo(takeBack));
		});
	}

	/** The selected entries marked new, seen or done together; the selection stays, to do more with it. */
	markSelected(status: FeedbackEntry["status"]): Promise<boolean> {
		const ids = this.selected.filter((e) => e.status !== status).map((e) => e.id);
		if (ids.length === 0) return Promise.resolve(true);
		return this.#run("selection", async () => {
			const { entries, takeBack } = await unwrap(api.PATCH("/v1/workspaces/{ws}/feedback", { params: { path: { ws: this.#host.workspaceId } }, body: { ids, status } }));
			const next = new Map((entries as FeedbackEntry[]).map((e) => [e.id, e]));
			if (this.state !== "all" && this.state !== status) this.#moving();
			this.entries = this.entries?.map((e) => next.get(e.id) ?? e) ?? null;
			this.#keepSelected();
			this.#host.toast(`${ids.length === 1 ? "1 entry" : `${ids.length} entries`} marked ${status}`, "default", this.#undo(takeBack));
		});
	}

	/** The selected entries archived (or, in the archive, moved back to the inbox) together: they leave the list. */
	archiveSelected(archived: boolean): Promise<boolean> {
		const ids = this.selected.map((e) => e.id);
		if (ids.length === 0) return Promise.resolve(true);
		return this.#run("selection", async () => {
			const { entries, takeBack } = await unwrap(api.PATCH("/v1/workspaces/{ws}/feedback", { params: { path: { ws: this.#host.workspaceId } }, body: { ids, archived } }));
			const moved = new Set(entries.map((e) => e.id));
			this.#moving();
			this.entries = this.entries?.filter((e) => !moved.has(e.id)) ?? null;
			this.#keepSelected();
			const n = moved.size;
			this.counts = { inbox: this.counts.inbox + (archived ? -n : n), archived: this.counts.archived + (archived ? n : -n) };
			this.#host.toast(`${n === 1 ? "1 entry" : `${n} entries`} ${archived ? "archived" : "moved back to the inbox"}`, "default", this.#undo(takeBack));
		});
	}

	/**
	 * New item: opens one draft per entry, titled after it with its request as the prompt (what was sent stays in its
	 * untrusted block, for the agent it is handed to), for the person to change. `host` is the site Yard's own feedback
	 * was sent from; `open` goes to Items.
	 */
	draftItems(entries: FeedbackEntry[], host: string, open: () => void): void {
		if (!entries.length) return;
		this.#openItems = open;
		this.itemDrafts = entries.map((entry) => ({ entryId: entry.id, ...itemOf(entry, host) }));
	}

	closeItems(): void {
		if (this.busy !== "items") this.itemDrafts = null;
	}

	/**
	 * Makes the drafted items (through the project's task route), each then listed on its entry, which becomes seen. One
	 * that fails stays in the dialog with those after it, as the person wrote them.
	 */
	makeItems(): Promise<boolean> {
		const drafts = this.itemDrafts;
		if (!drafts?.length || drafts.some((d) => !d.title.trim())) return Promise.resolve(false);
		return this.#run("items", async () => {
			const made: string[] = [];
			let unlinked = 0;
			for (const draft of [...drafts]) {
				const item = await unwrap(api.POST("/v1/workspaces/{ws}/tasks", { params: { path: { ws: this.#host.workspaceId } }, body: { title: draft.title.trim(), body: draft.body } }));
				made.push(draft.title.trim());
				this.itemDrafts = this.itemDrafts?.filter((d) => d.entryId !== draft.entryId) ?? null;
				try {
					const next = (await unwrap(api.POST("/v1/feedback-entries/{id}/links", { params: { path: { id: draft.entryId } }, body: { kind: "task", id: item.id } }))) as FeedbackEntry;
					this.entries = this.entries?.map((e) => (e.id === draft.entryId ? next : e)) ?? null;
				} catch {
					// The item is there either way; only the entry does not list it.
					unlinked++;
				}
			}
			this.itemDrafts = null;
			this.selection.clear();
			const said = made.length === 1 ? `Made the item "${made[0]}"` : `${made.length} items made`;
			this.#host.toast(unlinked ? `${said}; ${unlinked === 1 ? "one entry does" : `${unlinked} entries do`} not list it yet.` : said, "default", { label: "Open items", run: this.#openItems });
		});
	}

	/** The toast's Undo for a change, when it changed anything. */
	#undo(token: string | null | undefined): ToastAction | undefined {
		return token ? { label: "Undo", run: () => void this.takeBack(token) } : undefined;
	}

	/**
	 * Takes a mark or archive back: the entries it changed get what they had before (who marked them included), unless
	 * someone changed them since. The list is read again, since entries may come back to it.
	 */
	takeBack(token: string): Promise<boolean> {
		return this.#run("selection", async () => {
			await unwrap(api.POST("/v1/workspaces/{ws}/feedback/take-back", { params: { path: { ws: this.#host.workspaceId } }, body: { token } }));
			await this.load();
			this.#host.toast("Undone");
		});
	}

	/**
	 * Deletes an entry, without asking: it leaves the list at once as a removed row with Undo, and is deleted on the
	 * server only once Undo is no longer offered (10 s, the tab closing, or the person leaving the workspace).
	 */
	remove(id: string): void {
		const entry = this.entries?.find((e) => e.id === id);
		if (!entry) return;
		const title = feedbackHeadline(entry);
		const view = this.view;
		const place = this.#place(id, "trash");
		this.#moving();
		const offered = this.#undos.offer({
			text: `"${title}" deleted`,
			noun: entriesNoun,
			...(this.#host.scope ? { scope: this.#host.scope } : {}),
			inline: place,
			parts: [
				{
					count: 1,
					hides: [`feedback:${id}`],
					commit: async ({ keepalive }) => {
						try {
							await unwrap(api.DELETE("/v1/feedback-entries/{id}", { params: { path: { id } }, ...(keepalive ? { keepalive: true } : {}) }));
						} catch (err) {
							return [{ title, reason: errorText(err) }];
						}
						this.entries = this.entries?.filter((e) => e.id !== id) ?? null;
						this.counts = view === "inbox" ? { ...this.counts, inbox: this.counts.inbox - 1 } : { ...this.counts, archived: this.counts.archived - 1 };
						return [];
					},
				},
			],
		});
		this.focusRemoved = offered;
		this.#keepSelected();
	}

	/** A removed row's Undo (and ⌘Z): the entry comes back. */
	undoRemoved(id: string): void {
		this.#moving();
		this.#undos.undo(id);
	}

	/** The pointer or the focus is on a removed row: its time stands still. */
	holdRemoved(id: string, by: "pointer" | "focus", held: boolean): void {
		this.#undos.hold(id, by, held);
	}

	/** A removed row that goes when its time is over: the rows below slide up again. */
	readonly #endWatch = $effect.root(() => {
		let before = new Set<string>();
		$effect(() => {
			const now = new Set(this.removed.map((r) => r.id));
			if ([...before].some((id) => !now.has(id))) this.#moving();
			before = now;
		});
	});

	/** Where the entry `id` is in the list now: the removed row is drawn there. */
	#place(id: string, icon: IconName): InlinePlace {
		const rows = this.rows;
		const index = Math.max(0, rows.findIndex((row) => row.kind === "entry" && row.entry.id === id));
		return { list: this.#list, key: id, after: rows[index - 1]?.key ?? null, index, icon };
	}

	/** One entry archived or marked out of the list: its removed row's Undo takes the change back on the server. */
	#offerTakeBack(text: string, place: InlinePlace, token: string): void {
		this.focusRemoved = this.#undos.offer({
			text,
			noun: entriesNoun,
			...(this.#host.scope ? { scope: this.#host.scope } : {}),
			inline: place,
			parts: [
				{
					count: 1,
					lostWhy: "it was changed since",
					undo: async () => {
						try {
							await unwrap(api.POST("/v1/workspaces/{ws}/feedback/take-back", { params: { path: { ws: this.#host.workspaceId } }, body: { token } }));
						} catch {
							return false;
						}
						await this.load();
						return true;
					},
				},
			],
		});
	}

	/** Rows animate for a moment: the change that follows is a removal (or an Undo of one). */
	#moving(): void {
		this.moving = true;
		if (this.#motionTimer) clearTimeout(this.#motionTimer);
		this.#motionTimer = setTimeout(() => {
			this.moving = false;
			this.#motionTimer = null;
		}, MOTION_MS);
	}

	dispose(): void {
		this.#endWatch();
		if (this.#motionTimer) clearTimeout(this.#motionTimer);
	}

	// ── The hosted form ─────────────────────────────────────────────────
	editForm(): void {
		const form = this.form;
		this.draftError = null;
		this.draft = form ? { title: form.title, slug: form.slug, description: form.description ?? "", email: form.email, published: form.published } : { title: `${this.#host.workspaceName} feedback`, slug: "", description: "", email: "optional", published: true };
	}

	closeForm(): void {
		this.draft = null;
	}

	async saveForm(): Promise<void> {
		const draft = this.draft;
		if (!draft || this.busy) return;
		this.busy = "form";
		this.draftError = null;
		try {
			const slug = draft.slug.trim();
			const saved = await unwrap(api.PUT("/v1/workspaces/{ws}/feedback/form", { params: { path: { ws: this.#host.workspaceId } }, body: { title: draft.title.trim(), description: draft.description.trim() || null, email: draft.email, published: draft.published, ...(slug ? { slug } : {}) } }));
			if (!saved) return;
			this.form = saved;
			this.draft = null;
			this.#host.toast(saved.published ? "Form saved and published" : "Form saved as a draft");
		} catch (err) {
			this.draftError = errorText(err);
		} finally {
			this.busy = null;
		}
	}

	async copy(text: string, what: string): Promise<void> {
		this.#host.toast((await copyText(text)) ? `Copied ${what}` : "Could not copy. Select the text and copy it yourself.", "default");
	}
}

/**
 * The shown entries with the removed rows in their places: each after the row it followed when it was removed (an
 * entry or an earlier removed row), else at the index it had, so several removals in a row keep their order.
 */
export function placeRemoved(shown: FeedbackEntry[], removed: InlineUndo[]): FeedbackRow[] {
	const rows: FeedbackRow[] = shown.map((entry) => ({ kind: "entry", key: entry.id, entry }));
	for (const item of removed) {
		const row: FeedbackRow = { kind: "removed", key: `removed:${item.id}`, removed: item };
		const at = item.after === null ? 0 : rows.findIndex((r) => r.key === item.after) + 1;
		rows.splice(at > 0 || item.after === null ? at : Math.min(item.index, rows.length), 0, row);
	}
	return rows;
}
