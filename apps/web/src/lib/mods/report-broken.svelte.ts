/**
 * Report broken (plan 04), the system behind `ReportBroken.svelte`: the note typed, Yard's read of what went wrong
 * with a mod, a run or a webhook, and the copy for an agent chat. Made by the mod page for each run or webhook picked.
 */
import type { ModReportDto } from "@yard/shared/contract";
import { copyText } from "@yard/shared/ui/dnd/clipboard.ts";
import { api, unwrap } from "#lib/api.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

/** What was broken: a run, an entity the mod made, or a webhook. */
export interface ReportTarget {
	run?: string;
	entity?: string;
	webhook?: string;
}

export class ReportBrokenState {
	note = $state("");
	report = $state.raw<ModReportDto | null>(null);
	busy = $state(false);
	readonly workspaceId: string;
	readonly modId: string;
	readonly target: ReportTarget;

	constructor(workspaceId: string, modId: string, target: ReportTarget) {
		this.workspaceId = workspaceId;
		this.modId = modId;
		this.target = target;
	}

	async send(): Promise<void> {
		this.busy = true;
		const note = this.note.trim();
		try {
			this.report = await unwrap(api.POST("/v1/workspaces/{ws}/mods/{mod}/report", { params: { path: { ws: this.workspaceId, mod: this.modId } }, body: { ...this.target, ...(note ? { note } : {}) } }));
		} catch (err) {
			toasts.show((err as Error).message || "Report broken did not work.", "error");
		} finally {
			this.busy = false;
		}
	}

	/** The prompt and what the agent would need, for an agent chat. */
	copy(): void {
		const report = this.report;
		if (report) void copyText(`${report.prompt}\n\n${report.context}`).then((ok) => ok && toasts.show("Copied: paste it into an agent chat."));
	}
}
