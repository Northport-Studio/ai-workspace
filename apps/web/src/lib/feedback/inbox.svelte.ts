import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { API_URL } from "#lib/env.ts";
import { copyText, errorText } from "#lib/format/nav.ts";
import type { ToastAction } from "#lib/state/toasts.svelte.ts";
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
	readonly sourceCounts = $derived(countSources(this.entries ?? []));
	/** The entries of the chosen source, whatever their state. */
	readonly #ofSource = $derived(this.entries && this.source !== "all" ? this.entries.filter((e) => fromSource(e, this.source)) : this.entries);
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

	readonly #host: Host;

	constructor(host: Host) {
		this.#host = host;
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

	setStatus(id: string, status: FeedbackEntry["status"]): Promise<boolean> {
		return this.#run(id, async () => {
			const { takeBack, ...next } = await unwrap(api.PATCH("/v1/feedback-entries/{id}", { params: { path: { id } }, body: { status } }));
			this.entries = this.entries?.map((e) => (e.id === id ? (next as FeedbackEntry) : e)) ?? null;
			this.#keepSelected();
			if (takeBack) this.#host.toast(`Marked ${status}`, "default", this.#undo(takeBack));
		});
	}

	setArchived(id: string, archived: boolean): Promise<boolean> {
		return this.#run(id, async () => {
			const { takeBack } = await unwrap(api.PATCH("/v1/feedback-entries/{id}", { params: { path: { id } }, body: { archived } }));
			this.entries = this.entries?.filter((e) => e.id !== id) ?? null;
			this.#keepSelected();
			this.counts = { inbox: this.counts.inbox + (archived ? -1 : 1), archived: this.counts.archived + (archived ? 1 : -1) };
			this.#host.toast(archived ? "Archived" : "Moved back to the inbox", "default", this.#undo(takeBack));
		});
	}

	/** The selected entries marked new, seen or done together; the selection stays, to do more with it. */
	markSelected(status: FeedbackEntry["status"]): Promise<boolean> {
		const ids = this.selected.filter((e) => e.status !== status).map((e) => e.id);
		if (ids.length === 0) return Promise.resolve(true);
		return this.#run("selection", async () => {
			const { entries, takeBack } = await unwrap(api.PATCH("/v1/workspaces/{ws}/feedback", { params: { path: { ws: this.#host.workspaceId } }, body: { ids, status } }));
			const next = new Map((entries as FeedbackEntry[]).map((e) => [e.id, e]));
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
			this.entries = this.entries?.filter((e) => !moved.has(e.id)) ?? null;
			this.#keepSelected();
			const n = moved.size;
			this.counts = { inbox: this.counts.inbox + (archived ? -n : n), archived: this.counts.archived + (archived ? n : -n) };
			this.#host.toast(`${n === 1 ? "1 entry" : `${n} entries`} ${archived ? "archived" : "moved back to the inbox"}`, "default", this.#undo(takeBack));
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

	remove(id: string): Promise<boolean> {
		return this.#run(id, async () => {
			await unwrap(api.DELETE("/v1/feedback-entries/{id}", { params: { path: { id } } }));
			this.entries = this.entries?.filter((e) => e.id !== id) ?? null;
			this.#keepSelected();
			this.counts = this.view === "inbox" ? { ...this.counts, inbox: this.counts.inbox - 1 } : { ...this.counts, archived: this.counts.archived - 1 };
			this.#host.toast("Deleted");
		});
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
