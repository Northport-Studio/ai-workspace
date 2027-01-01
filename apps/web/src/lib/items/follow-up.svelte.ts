/**
 * Follow-ups on an item's page (W11, W13, W42): what the work left to do goes back into the item's conversation.
 * A follow-up the agent's report lists becomes a child item ("Make an item"), and the team's thread says so with a
 * link to it. A failed turn's run card (its error, its failing tests) puts a follow-up for the agent in the
 * conversation's composer, on the Conversation tab; the person sends it.
 */
import { plural } from "@yard/shared";
import type { Item } from "@yard/shared/contract";
import type { RunCardView } from "#lib/runs/run-card.ts";

export interface FollowUpDeps {
	/** `POST /v1/projects/{project}/items`. */
	create(project: string, body: { title: string; parentId: string; kind: "task" }): Promise<Item>;
	/** A line in the item's team thread; false when there is no thread to post in. */
	note(text: string): Promise<boolean>;
	/** Puts the text in the conversation's composer and shows the Conversation tab. */
	draft(text: string): void;
	toast(text: string, tone?: "default" | "error"): void;
	/** Where an item opens. */
	href(key: string): string;
}

/** The thread's line about a follow-up made from the report. */
export function followUpNote(made: Pick<Item, "key" | "title">, href: string, detail: string): string {
	const more = detail.trim() ? `\n\n${detail.trim()}` : "";
	return `Follow-up [${made.key} ${made.title}](${href}) made from the report.${more}`;
}

/** What a run card asks the agent to do next; null when the turn went fine. */
export function runFollowUp(card: Pick<RunCardView, "status" | "error" | "tests">): string | null {
	if (card.status !== "failed") return null;
	const parts: string[] = [];
	if (card.error) parts.push(`The last turn stopped: ${card.error.trim()}`);
	if (card.tests?.failed) parts.push(`${plural(card.tests.failed, "test")} failed${card.tests.command ? ` in \`${card.tests.command}\`` : ""}.`);
	if (!parts.length) parts.push("The last turn did not finish.");
	return `${parts.join(" ")}\nLook into why, fix it, and run the checks again.`;
}

export class ItemFollowUps {
	/** The report follow-up being made, by title. */
	busy = $state<string | null>(null);

	constructor(
		private readonly deps: FollowUpDeps,
		private readonly item: () => Pick<Item, "id" | "projectId" | "key"> | null,
	) {}

	/** "Make an item" on a follow-up of the report: a child item, and a line in the thread. Null when it was not made. */
	async fromReport(title: string, detail: string): Promise<Item | null> {
		const it = this.item();
		const name = title.trim();
		if (!it || !name || this.busy) return null;
		this.busy = name;
		try {
			const made = await this.deps.create(it.projectId, { title: name.slice(0, 200), parentId: it.id, kind: "task" });
			await this.deps.note(followUpNote(made, this.deps.href(made.key), detail)).catch(() => false);
			this.deps.toast(`Made ${made.key}, a follow-up of ${it.key}`);
			return made;
		} catch (err) {
			this.deps.toast(err instanceof Error ? err.message : "Could not make the follow-up.", "error");
			return null;
		} finally {
			this.busy = null;
		}
	}

	/** "Follow up" on a failed run card: the message for the agent, in the composer. */
	fromRun(card: Pick<RunCardView, "status" | "error" | "tests">): boolean {
		const text = runFollowUp(card);
		if (!text) return false;
		this.deps.draft(text);
		return true;
	}
}
