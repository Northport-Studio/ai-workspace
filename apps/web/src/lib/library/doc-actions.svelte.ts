/**
 * What a doc's row or card offers on a right-click, in the column and on the Docs home: star it, copy its link, rename
 * it in place, download it, show its file, or put it in the Trash. The Docs layout makes one and its pages share it.
 */
import type { ContextMenuItem } from "@yard/shared/ui";
import { errorText } from "#lib/format/nav.ts";
import type { Pin } from "@yard/shared/contract";
import type { DocRow } from "./docs.svelte.ts";

export interface DocActionsDeps {
	href: (row: DocRow) => string;
	goto: (href: string) => void;
	/** Opens an address in a tab of the browser. */
	browse: (href: string) => void;
	copy: (href: string) => Promise<boolean>;
	notify: (text: string, tone?: "default" | "error") => void;
	canEdit: () => boolean;
	/** The person's pins: a starred doc is one of them. */
	pins: () => { pins: readonly Pin[]; pin(key: string, projectId: string | null): Promise<void>; unpin(id: string): Promise<void> } | null;
	exportHref: (row: DocRow) => string;
	/** Where its file is in Files; null for one without. */
	filesHref: (row: DocRow) => string | null;
	rename: (row: DocRow, title: string) => Promise<unknown>;
	trash: (row: DocRow) => Promise<unknown>;
}

export class DocActions {
	/** The doc (its row's id) whose name is being typed, and where: the column (`side`) or a section of the home. */
	renaming = $state.raw<{ id: string; section: string } | null>(null);
	/** The doc asked about: "Move to the Trash?" */
	trashing = $state.raw<DocRow | null>(null);
	busy = $state(false);

	constructor(private readonly deps: DocActionsDeps) {}

	#pin(row: DocRow): Pin | undefined {
		return this.deps.pins()?.pins.find((p) => p.entityKey === `doc:${row.docId}`);
	}

	starred(row: DocRow): boolean {
		return !!row.docId && !!this.#pin(row);
	}

	menu(row: DocRow): ContextMenuItem[] {
		const edit = this.deps.canEdit() && !!row.docId;
		return [
			{ id: "open", label: "Open", icon: "arrow-right" },
			{ id: "browser", label: "Open in browser tab", icon: "external-link" },
			{ id: "sep-1", separator: true },
			...(this.deps.pins() && row.docId ? [{ id: "star", label: this.starred(row) ? "Remove star" : "Star", icon: "star" as const }] : []),
			{ id: "copy", label: "Copy link", icon: "link" },
			...(edit ? [{ id: "rename", label: "Rename", icon: "pencil" as const }] : []),
			...(row.docId ? [{ id: "export", label: "Download as Markdown", icon: "download" as const }] : []),
			...(this.deps.filesHref(row) ? [{ id: "files", label: "Show in Files", icon: "folder-tree" as const }] : []),
			...(edit && row.bundled ? [{ id: "sep-2", separator: true }, { id: "trash", label: "Move to Trash", icon: "trash-2" as const, danger: true }] : []),
		];
	}

	run(id: string, row: DocRow, section: string): void {
		const href = this.deps.href(row);
		if (id === "open") this.deps.goto(href);
		else if (id === "browser") this.deps.browse(href);
		else if (id === "star") void this.star(row);
		else if (id === "copy") void this.deps.copy(href).then((ok) => this.deps.notify(ok ? "Link copied" : "The browser did not allow copying", ok ? "default" : "error"));
		else if (id === "rename") this.renaming = { id: row.id, section };
		else if (id === "export") this.deps.browse(this.deps.exportHref(row));
		else if (id === "files") this.deps.goto(this.deps.filesHref(row)!);
		else if (id === "trash") this.trashing = row;
	}

	async star(row: DocRow): Promise<void> {
		const pins = this.deps.pins();
		const pin = this.#pin(row);
		try {
			if (pin) await pins?.unpin(pin.id);
			else await pins?.pin(`doc:${row.docId}`, row.projectId);
		} catch (err) {
			this.deps.notify(`The doc could not be starred: ${errorText(err)}`, "error");
		}
	}

	async rename(row: DocRow, typed: string): Promise<void> {
		const title = typed.trim();
		this.renaming = null;
		if (!title || title === row.title) return;
		try {
			await this.deps.rename(row, title);
		} catch (err) {
			this.deps.notify(`The doc could not be renamed: ${errorText(err)}`, "error");
		}
	}

	async trash(): Promise<void> {
		const row = this.trashing;
		if (!row || this.busy) return;
		this.busy = true;
		try {
			await this.deps.trash(row);
			this.trashing = null;
		} catch (err) {
			this.deps.notify(`The doc could not be moved to the Trash: ${errorText(err)}`, "error");
		} finally {
			this.busy = false;
		}
	}
}
