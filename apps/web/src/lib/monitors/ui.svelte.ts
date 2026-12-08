/**
 * What any page of a workspace can ask the monitors for: the "Draft monitors" dialog, and a draft opened with "Needs
 * you" beside it. One instance; `MonitorHost` (mounted by the workspace layout) draws both.
 */
import type { DraftKind } from "./store.svelte.ts";

/** What "Draft monitors" starts from. */
export interface DraftMonitorsRequest {
	/** Repositories to tick (`Repo.id`); absent: all of them. */
	repoIds?: string[];
	/** The tab the drafts go on; undefined: the open tab, or the first tab of the first board away from a board. */
	sheetId?: string | null;
}

export class MonitorUi {
	/** "Draft monitors" is open. */
	dialog = $state.raw<DraftMonitorsRequest | null>(null);
	/** The draft that is open, with "Needs you" beside it. */
	draft = $state.raw<{ kind: DraftKind; id: string } | null>(null);

	draftMonitors(request: DraftMonitorsRequest = {}): void {
		this.dialog = request;
	}

	openDraft(kind: DraftKind, id: string): void {
		this.draft = { kind, id };
	}

	close(): void {
		this.dialog = null;
		this.draft = null;
	}
}

export const monitorUi = new MonitorUi();
