/**
 * Rename, Access… and Delete… for a sheet (a canvas, or the document that keeps a library's docs), the same wherever
 * they are offered: the canvas's head (`CanvasHead`), the strip of canvas tabs (`CanvasTabs`) and a doc's header
 * (`DocShell`, Access… only). Which sheet is being renamed, whose access dialog is open, the delete confirm, and doing
 * each of them.
 */
import { errorText } from "#lib/format/nav.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

export interface SheetActionsOptions {
	/** Before a sheet is deleted: leave it if it is on screen. */
	beforeDelete?: (id: string) => Promise<unknown> | void;
	/** What the toast says once it is gone. */
	deleted?: (name: string) => string;
}

export class SheetActions {
	/** The sheet whose name is being written. */
	renaming = $state<string | null>(null);
	/** The sheet waiting for the delete confirm. */
	deleting = $state.raw<{ id: string; name: string } | null>(null);
	deleteBusy = $state(false);

	constructor(
		private readonly session: WorkspaceSession,
		private readonly options: SheetActionsOptions = {},
	) {}

	startRename(id: string): void {
		this.renaming = id;
	}

	cancelRename(): void {
		this.renaming = null;
	}

	/** Saves a new name; an empty one, or the same, changes nothing. */
	async rename(id: string, name: string | null): Promise<void> {
		this.renaming = null;
		const sheets = this.session.sheets;
		const sheet = sheets?.byId(id);
		if (!sheets || !sheet || !name || name === sheet.name) return;
		await sheets.rename(id, name).catch((err) => this.session.toast(errorText(err), "error"));
	}


	/** "Delete…": the confirm first. */
	askDelete(id: string, name?: string): void {
		this.deleting = { id, name: name ?? this.session.sheets?.byId(id)?.name ?? "this canvas" };
	}

	cancelDelete(): void {
		this.deleting = null;
	}

	async confirmDelete(): Promise<void> {
		const doomed = this.deleting;
		const sheets = this.session.sheets;
		if (!doomed || !sheets) return;
		this.deleteBusy = true;
		try {
			await this.options.beforeDelete?.(doomed.id);
			await sheets.remove(doomed.id);
			this.session.toast(this.options.deleted?.(doomed.name) ?? `Deleted "${doomed.name}".`);
			this.deleting = null;
		} catch (err) {
			this.session.toast(errorText(err), "error");
		} finally {
			this.deleteBusy = false;
		}
	}
}
