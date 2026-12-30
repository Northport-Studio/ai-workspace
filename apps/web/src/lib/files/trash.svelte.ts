/**
 * A project's Trash on the Files page (A12, `files/~trash`): what was moved there and from where, Restore (to where
 * it was; a bundle back where its kind lives), and Delete forever behind a confirm, typed past 20 entries.
 */
import type { TrashEntry } from "@yard/shared/contract";
import type { Selection } from "@yard/shared/ui/collections/list-context.ts";
import { errorText } from "#lib/format/nav.ts";
import { filesApi, type FilesClient } from "./client.ts";
import { NO_SELECTION, type Notice } from "./folder.svelte.ts";
import { needsTypedConfirm } from "./listing.ts";

/** A row of the trash table: the entry, selected by its trash id. */
export type TrashRow = TrashEntry;

export interface PurgeConfirm {
	ids: string[];
	/** Past 20 entries the count has to be typed. */
	typed: boolean;
	text: string;
}

export class TrashState {
	entries = $state.raw<TrashEntry[]>([]);
	keptDays = $state(30);
	truncated = $state(false);
	loaded = $state(false);
	loading = $state(false);
	error = $state<string | null>(null);
	selection = $state.raw<Selection>(NO_SELECTION);
	busy = $state(false);
	confirm = $state<PurgeConfirm | null>(null);

	readonly #client: FilesClient;
	readonly #notify: Notice;
	#seq = 0;

	constructor(
		private readonly project: () => string | null,
		deps: { client?: FilesClient; notify?: Notice } = {},
	) {
		this.#client = deps.client ?? filesApi;
		this.#notify = deps.notify ?? (() => {});
	}

	/** Newest first. */
	get rows(): TrashRow[] {
		return [...this.entries].sort((a, b) => b.trashedAt.localeCompare(a.trashedAt));
	}

	get selected(): string[] {
		return this.selection.ids;
	}

	#keep(ids: string[]): void {
		this.selection = { ids, anchor: this.selection.anchor && ids.includes(this.selection.anchor) ? this.selection.anchor : null, cursor: this.selection.cursor && ids.includes(this.selection.cursor) ? this.selection.cursor : null };
	}

	/** The typed confirm is done: the text is the count. */
	get confirmReady(): boolean {
		const c = this.confirm;
		return !!c && (!c.typed || c.text.trim() === String(c.ids.length));
	}

	async load(): Promise<void> {
		const project = this.project();
		if (!project) return;
		const seq = ++this.#seq;
		this.loading = true;
		try {
			const list = await this.#client.trash(project);
			if (seq !== this.#seq) return;
			this.entries = list.entries;
			this.keptDays = list.keptDays;
			this.truncated = list.truncated;
			this.error = null;
			this.#keep(this.selected.filter((id) => list.entries.some((e) => e.id === id)));
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) {
				this.loading = false;
				this.loaded = true;
			}
		}
	}

	select(selection: Selection): void {
		this.selection = selection;
	}

	/** Puts entries back where they were. One whose place is taken stays, and says so. */
	async restore(ids: string[] = this.selected): Promise<void> {
		const project = this.project();
		if (!project || !ids.length || this.busy) return;
		this.busy = true;
		try {
			const { restored, failed } = await this.#client.restore(project, ids);
			const back = new Set(restored.map((r) => r.id));
			this.entries = this.entries.filter((e) => !back.has(e.id));
			this.#keep(this.selected.filter((id) => !back.has(id)));
			if (restored.length) this.#notify(restored.length === 1 ? `Restored ${restored[0]!.path}` : `Restored ${restored.length} items`);
			if (failed.length) {
				const name = this.entries.find((e) => e.id === failed[0]!.id)?.name ?? failed[0]!.id;
				this.#notify(failed[0]!.code === "exists" ? `${name} could not go back: something else is there now` : `${name}: ${failed[0]!.message}`, "error");
			}
		} catch (err) {
			this.#notify(errorText(err), "error");
		} finally {
			this.busy = false;
		}
	}

	/** Delete forever asks first; past 20 entries it asks for the count. */
	askPurge(ids: string[] = this.selected): void {
		if (!ids.length) return;
		this.confirm = { ids, typed: needsTypedConfirm(ids.length), text: "" };
	}

	askEmpty(): void {
		this.askPurge(this.entries.map((e) => e.id));
	}

	typeConfirm(text: string): void {
		if (this.confirm) this.confirm = { ...this.confirm, text };
	}

	cancelPurge(): void {
		this.confirm = null;
	}

	async confirmPurge(): Promise<void> {
		const project = this.project();
		const confirm = this.confirm;
		if (!project || !confirm || !this.confirmReady || this.busy) return;
		this.busy = true;
		try {
			const { removed } = await this.#client.purge(project, confirm.ids);
			const gone = new Set(removed);
			this.entries = this.entries.filter((e) => !gone.has(e.id));
			this.#keep(this.selected.filter((id) => !gone.has(id)));
			this.confirm = null;
			this.#notify(removed.length === 1 ? "Deleted forever" : `Deleted ${removed.length} items forever`);
		} catch (err) {
			this.#notify(errorText(err), "error");
		} finally {
			this.busy = false;
		}
	}
}
