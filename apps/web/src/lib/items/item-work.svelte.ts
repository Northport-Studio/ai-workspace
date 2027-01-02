/**
 * "Plan it" and inline Start work in the Items list (step W7). Plan it turns what was written in the list head's
 * composer into an item (the first line its title), puts the rest and the attachments in the item's conversation for
 * the agent, and starts the work with Plan first: the plan shows on the item for a person to approve. Start work on a
 * row starts (or queues) the work of that item with the list's agent choice. The API calls are injected.
 */
import type { ItemSummary, StartWork, WorkResult } from "@yard/shared/contract";
import type { ComposerMessage } from "#lib/composer/types.ts";

export interface ItemWorkDeps {
	create(project: string, body: { title: string; body?: string }): Promise<ItemSummary>;
	/** Writes the brief into the conversation the item page shows: its box's once the start made one, else the item's own. */
	brief(itemId: string, containerId: string | null, message: ComposerMessage): Promise<unknown>;
	start(itemId: string, body: StartWork): Promise<WorkResult>;
	/** The agent, account and place Start work uses (the list's `StartWorkState`). */
	body(planFirst: boolean): StartWork;
	toast?: (text: string, tone?: "default" | "error") => void;
}

const TITLE_MAX = 300;

/** The title and the brief of what was written: the first line (cut at 300), and the rest when there is more. */
export function planItText(text: string): { title: string; brief: string } {
	const trimmed = text.trim();
	const [first = "", ...rest] = trimmed.split(/\r?\n/);
	let title = first.trim().replace(/^#+\s*/, "");
	let brief = rest.join("\n").trim();
	if (title.length > TITLE_MAX) {
		const cut = title.lastIndexOf(" ", TITLE_MAX - 1);
		const at = cut > TITLE_MAX / 2 ? cut : TITLE_MAX - 1;
		brief = [title, brief].filter(Boolean).join("\n\n");
		title = `${title.slice(0, at).trimEnd()}…`;
	}
	return { title, brief };
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

export class ItemWork {
	planning = $state(false);
	/** The row whose Start work is in flight. */
	starting = $state<string | null>(null);
	error = $state<string | null>(null);
	/** The last item Plan it made, and how its start went. */
	last = $state.raw<{ item: ItemSummary; result: WorkResult } | null>(null);

	constructor(
		private readonly deps: ItemWorkDeps,
		private readonly project: () => string | null,
		/** The item it made or started: its list shows it where it belongs. */
		private readonly changed: (itemId: string) => void = () => {},
	) {}

	get canPlan(): boolean {
		return !!this.project();
	}

	/** Plan it: makes the item, starts it with Plan first, then gives it the brief where its page shows it. */
	async planIt(msg: ComposerMessage): Promise<boolean> {
		const project = this.project();
		const { title, brief } = planItText(msg.text);
		if (!project || !title || this.planning) return false;
		this.planning = true;
		this.error = null;
		try {
			// The brief is the item's body: what the agent is given when it starts. The message shows it to the people.
			const made = await this.deps.create(project, brief ? { title, body: brief } : { title });
			const result = await this.deps.start(made.id, this.deps.body(true));
			if (brief || msg.files.length || msg.links.length) await this.deps.brief(made.id, result.containerId, { ...msg, text: brief });
			this.last = { item: made, result };
			this.deps.toast?.(result.outcome === "queued" ? `${made.key} is queued to plan` : `The agent is planning ${made.key}`);
			this.changed(made.id);
			return true;
		} catch (err) {
			this.error = `Could not plan it: ${message(err)}`;
			return false;
		} finally {
			this.planning = false;
		}
	}

	/** Start work on a row. */
	async start(row: Pick<ItemSummary, "id" | "key">, planFirst = false): Promise<WorkResult | null> {
		if (this.starting) return null;
		this.starting = row.key;
		this.error = null;
		try {
			const result = await this.deps.start(row.id, this.deps.body(planFirst));
			this.deps.toast?.(result.outcome === "queued" ? `${row.key} is queued` : `Started work on ${row.key}`);
			this.changed(row.id);
			return result;
		} catch (err) {
			this.error = `Could not start ${row.key}: ${message(err)}`;
			this.deps.toast?.(this.error, "error");
			return null;
		} finally {
			this.starting = null;
		}
	}
}
