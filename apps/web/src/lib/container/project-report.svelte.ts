import type { ReportFollowUp } from "@yard/shared";
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";

type ContainerFollowUpEntry = components["schemas"]["ContainerFollowUpEntry"];

/**
 * A project's report (`.yard/report.md`, kept by the API), for the Report card of its page. The project says when
 * its report was last written (`reportAt`); the text is read when that changes.
 */
export class ProjectReport {
	/** The report as Markdown; null until it is read, and for a project without one. */
	text = $state<string | null>(null);
	/** The last read failed: the card says so instead of showing nothing. */
	failed = $state(false);
	/** The workspace's feedback entries its follow-ups became (once the project closed, or with "Add to Feedback"). */
	followUps = $state.raw<ContainerFollowUpEntry[]>([]);
	/** "Add to Feedback" is on its way. */
	adding = $state(false);
	/** The `reportAt` the text belongs to. */
	#at: string | null = null;
	#seq = 0;

	async load(containerId: string, reportAt: string | null): Promise<void> {
		const seq = ++this.#seq;
		if (reportAt === null) {
			this.text = null;
			this.followUps = [];
			this.failed = false;
			this.#at = null;
			return;
		}
		if (reportAt === this.#at && this.text !== null) return;
		try {
			const report = await unwrap(api.GET("/v1/containers/{id}/report", { params: { path: { id: containerId } } }));
			if (seq !== this.#seq) return;
			this.text = report.text;
			this.followUps = report.followUps;
			this.failed = false;
			this.#at = reportAt;
		} catch {
			// What was shown stays while a read fails.
			if (seq === this.#seq) this.failed = true;
		}
	}

	/** "Add to Feedback" on a project closed before follow-ups went there by themselves. Answers false when it failed. */
	async addToFeedback(containerId: string): Promise<boolean> {
		if (this.adding) return false;
		this.adding = true;
		try {
			const added = await unwrap(api.POST("/v1/containers/{id}/follow-ups/feedback", { params: { path: { id: containerId } } }));
			this.followUps = added.entries;
			return true;
		} catch {
			return false;
		} finally {
			this.adding = false;
		}
	}
}

/**
 * The feedback entry a follow-up became, by its title. An entry's title is cut at 140 characters (with "…"), so a
 * longer follow-up matches the start of its title.
 */
export function followUpEntry(entries: ContainerFollowUpEntry[], item: ReportFollowUp): ContainerFollowUpEntry | null {
	return entries.find((e) => e.title === item.title || (e.title.endsWith("…") && item.title.startsWith(e.title.slice(0, -1)))) ?? null;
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

/** What a follow-up becomes as a sub-project: its title (cut to fit) and the item as the agent wrote it. */
export function subProjectOf(item: ReportFollowUp): { title: string; instructions: string } {
	return { title: item.title.length > 80 ? `${item.title.slice(0, 79)}…` : item.title, instructions: followUpText(item) };
}

/**
 * The sub-project a follow-up became, among the project's children: the one whose instructions start with the item's
 * text (as `subProjectOf` wrote them), so the link holds after a reload and once the agent edits its spec.
 */
export function madeFrom<T extends { instructions: string }>(children: T[], item: ReportFollowUp): T | null {
	const text = followUpText(item).trim();
	return children.find((child) => child.instructions.trim().startsWith(text)) ?? null;
}

/** The message for "Continue here" on several follow-ups at once: the items, and what to do with them. */
export function continueMessage(items: ReportFollowUp[]): string {
	if (items.length === 1) return followUpMessage(items[0]!, "continue");
	return `Continue on this branch with these follow-ups from your report:\n\n${items.map((item) => `> - ${followUpText(item)}`).join("\n")}\n\nDo them in this project's worktrees as part of this project, commit them, then update \`.yard/report.md\`: take them out of \`## Follow-ups\` and describe them with the rest of the work.`;
}

/**
 * The buttons of the report's follow-ups: which one is being sent to the agent, and which were. Sent is kept per
 * follow-up's title while the page is open; the agent then takes the item out of its report. Several can be picked
 * (by title) and made into sub-projects at once, without asking the agent.
 */
export class FollowUpActions {
	/** The follow-up (its title) whose message is on its way. */
	pending = $state<string | null>(null);
	/** What was asked for each follow-up already sent, by title. */
	sent = $state.raw<Record<string, FollowUpWay>>({});
	/** The follow-ups picked, by title. */
	picked = $state.raw<string[]>([]);
	/** Sub-projects are being made from the picked follow-ups (or one). */
	creating = $state(false);

	toggle(title: string, on: boolean): void {
		this.picked = on ? [...new Set([...this.picked, title])] : this.picked.filter((one) => one !== title);
	}

	/** Select all: every one that can still be picked, or none when all of them already are. */
	toggleAll(titles: string[]): void {
		this.picked = titles.every((title) => this.picked.includes(title)) ? [] : titles;
	}

	/** Makes the items sub-projects of the project in one call (`create`), then clears what was picked. */
	async createSubProjects(items: ReportFollowUp[], create: (items: { title: string; instructions: string }[]) => Promise<unknown[] | null>): Promise<number> {
		if (this.creating || !items.length) return 0;
		this.creating = true;
		try {
			const made = await create(items.map(subProjectOf));
			if (!made) return 0;
			this.picked = this.picked.filter((title) => !items.some((item) => item.title === title));
			return made.length;
		} finally {
			this.creating = false;
		}
	}

	/** "Continue here" on the picked follow-ups: one message to the agent. */
	async continueAll(items: ReportFollowUp[], send: (text: string) => Promise<boolean>): Promise<void> {
		if (this.pending || !items.length) return;
		this.pending = items[0]!.title;
		try {
			if (await send(continueMessage(items))) {
				this.sent = { ...this.sent, ...Object.fromEntries(items.map((item) => [item.title, "continue" as const])) };
				this.picked = this.picked.filter((title) => !items.some((item) => item.title === title));
			}
		} finally {
			this.pending = null;
		}
	}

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
