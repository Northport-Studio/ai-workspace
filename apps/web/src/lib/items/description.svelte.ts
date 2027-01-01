/**
 * An item's Description (wave 21): its own document at the top of the item page, apart from the spec, the report and
 * the conversation. Read folded to a few lines when long, with Show more; Edit opens the Docs editor on a copy of it
 * (a local Yjs document, never live) and Save sends the Markdown as the next version (`PATCH /items/{id}` `body`,
 * `bodyVersion`). When someone saved a newer version meanwhile the save is refused: the page reads theirs, the editor
 * keeps yours, and Save again replaces theirs knowingly.
 */
import type { Item, ItemDescription } from "@yard/shared/contract";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import * as Y from "yjs";

export interface DescriptionDeps {
	save(itemId: string, body: string, base: number): Promise<Item>;
	/** Reads the item again (the new version, or the one that won). */
	refresh(): Promise<void>;
	toast?: (text: string, tone?: "default" | "error") => void;
}

/** Longer than this many lines (or characters) reads folded, with Show more. */
export const FOLD_LINES = 6;
export const FOLD_CHARS = 480;

const codeOf = (err: unknown) => (err as { code?: string } | null)?.code ?? null;
const message = (err: unknown) => (err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err));

export class ItemDescriptionState {
	/** Show more was pressed. */
	expanded = $state(false);
	editing = $state(false);
	saving = $state(false);
	error = $state<string | null>(null);
	/** A newer version was saved while this one was edited: Save again replaces it. */
	conflict = $state(false);
	/** The copy the editor edits while `editing`. */
	fragment = $state.raw<Y.XmlFragment | null>(null);
	#base = 0;

	constructor(
		readonly deps: DescriptionDeps,
		readonly current: () => { itemId: string | null; description: ItemDescription | null; canEdit: boolean },
	) {}

	get description(): ItemDescription | null {
		return this.current().description;
	}
	get text(): string {
		return this.description?.body.trim() ?? "";
	}
	get long(): boolean {
		return this.text.split("\n").length > FOLD_LINES || this.text.length > FOLD_CHARS;
	}
	get folded(): boolean {
		return this.long && !this.expanded;
	}
	get canEdit(): boolean {
		const now = this.current();
		return now.canEdit && !!now.itemId;
	}

	toggle = () => (this.expanded = !this.expanded);

	edit = () => {
		if (!this.canEdit) return;
		const fragment = new Y.Doc().getXmlFragment("description");
		if (this.text) applyMarkdownToFragment(fragment, this.description!.body, "description");
		this.#base = this.description?.version ?? 0;
		this.fragment = fragment;
		this.error = null;
		this.conflict = false;
		this.editing = true;
	};

	cancel = () => {
		this.editing = false;
		this.fragment = null;
		this.error = null;
		this.conflict = false;
	};

	/** The Markdown the editor holds now. */
	markdown(): string {
		return this.fragment ? fragmentToMarkdown(this.fragment).trim() : "";
	}

	save = async (): Promise<boolean> => {
		const itemId = this.current().itemId;
		if (!itemId || !this.fragment || this.saving) return false;
		// Save again after a conflict: over the version read since.
		const base = this.conflict ? (this.description?.version ?? 0) : this.#base;
		this.saving = true;
		this.error = null;
		try {
			await this.deps.save(itemId, this.markdown(), base);
			await this.deps.refresh();
			this.cancel();
			return true;
		} catch (err) {
			if (codeOf(err) === "description_conflict") {
				await this.deps.refresh();
				this.conflict = true;
				this.error = "Someone saved a newer description while you were editing. Save again to replace it with yours, or Cancel to read theirs.";
			} else this.error = `Could not save the description: ${message(err)}`;
			return false;
		} finally {
			this.saving = false;
		}
	};
}
