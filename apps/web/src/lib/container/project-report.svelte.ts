import type { ReportFollowUp } from "@yard/shared";
import { api, unwrap } from "#lib/api.ts";

/**
 * A project's report (`.yard/report.md`, kept by the API), for the Report card of its page. The project says when
 * its report was last written (`reportAt`); the text is read when that changes.
 */
export class ProjectReport {
	/** The report as Markdown; null until it is read, and for a project without one. */
	text = $state<string | null>(null);
	/** The last read failed: the card says so instead of showing nothing. */
	failed = $state(false);
	/** The `reportAt` the text belongs to. */
	#at: string | null = null;
	#seq = 0;

	async load(containerId: string, reportAt: string | null): Promise<void> {
		const seq = ++this.#seq;
		if (reportAt === null) {
			this.text = null;
			this.failed = false;
			this.#at = null;
			return;
		}
		if (reportAt === this.#at && this.text !== null) return;
		try {
			const report = await unwrap(api.GET("/v1/containers/{id}/report", { params: { path: { id: containerId } } }));
			if (seq !== this.#seq) return;
			this.text = report.text;
			this.failed = false;
			this.#at = reportAt;
		} catch {
			// What was shown stays while a read fails.
			if (seq === this.#seq) this.failed = true;
		}
	}
}

/** What a follow-up of the report becomes: a project of its own, or more work on this project's branch. */
export type FollowUpWay = "project" | "continue";

/** A follow-up as one line of text: its title, then what the agent wrote about it. */
export function followUpText(item: ReportFollowUp): string {
	return item.detail === item.title ? item.title : `${item.title}: ${item.detail}`;
}

/** The message the project's agent gets for a follow-up of its report: the item as it wrote it, and what to do with it. */
export function followUpMessage(item: ReportFollowUp, way: FollowUpWay): string {
	const quoted = `> ${followUpText(item)}`;
	if (way === "continue")
		return `Continue on this branch with this follow-up from your report:\n\n${quoted}\n\nDo it in this project's worktrees as part of this project, commit it, then update \`.yard/report.md\`: take it out of \`## Follow-ups\` and describe it with the rest of the work.`;
	return `Start this follow-up from your report as a new project with \`yard project create\`, and do not do its work here:\n\n${quoted}\n\nWrite its instructions complete, since the new project does not see this chat: what is left to do, the paths and names, and what this project already did. Then in \`.yard/report.md\` take it out of \`## Follow-ups\` and note under \`## For the reviewer\` which project it moved to.`;
}

/**
 * The buttons of the report's follow-ups: which one is being sent to the agent, and which were. Sent is kept per
 * follow-up's title while the page is open; the agent then takes the item out of its report.
 */
export class FollowUpActions {
	/** The follow-up (its title) whose message is on its way. */
	pending = $state<string | null>(null);
	/** What was asked for each follow-up already sent, by title. */
	sent = $state.raw<Record<string, FollowUpWay>>({});

	async run(item: ReportFollowUp, way: FollowUpWay, send: (text: string) => Promise<boolean>): Promise<void> {
		if (this.pending) return;
		this.pending = item.title;
		try {
			if (await send(followUpMessage(item, way))) this.sent = { ...this.sent, [item.title]: way };
		} finally {
			this.pending = null;
		}
	}
}
