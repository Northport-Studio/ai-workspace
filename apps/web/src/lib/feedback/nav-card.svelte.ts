/**
 * The Feedback rail entry's hover card (W24 `nav.hover`; the old mod's `views/hover.json`): New and Open, each with
 * its count and its latest entries, for the project in view. In the `all` scope the card asks for a project, since
 * feedback is kept per project.
 */
import { api, unwrap } from "#lib/api.ts";
import type { FeedbackEntry } from "./inbox.svelte.ts";

export type FeedbackCardSection = "new" | "open";

export interface FeedbackCardRow {
	id: FeedbackCardSection;
	label: string;
	count: number;
	entries: Pick<FeedbackEntry, "id" | "title" | "kind" | "status">[];
	/** The inbox filtered to it (`?state=`). */
	state: "new" | "all";
}

/** The card's two sections from the inbox's entries: counts of all, the `per` latest of each. */
export function feedbackCardRows(entries: readonly Pick<FeedbackEntry, "id" | "title" | "kind" | "status">[], per = 3): FeedbackCardRow[] {
	const fresh = entries.filter((e) => e.status === "new");
	const open = entries.filter((e) => e.status !== "done");
	return [
		{ id: "new", label: "New", count: fresh.length, entries: fresh.slice(0, per), state: "new" },
		{ id: "open", label: "Open", count: open.length, entries: open.slice(0, per), state: "all" },
	];
}

export interface FeedbackCardDeps {
	/** The project's inbox (not the archive); null when no project is in view. */
	project: () => string | null;
	list?: (ws: string) => Promise<Pick<FeedbackEntry, "id" | "title" | "kind" | "status">[]>;
}

const list = async (ws: string) => (await unwrap(api.GET("/v1/workspaces/{ws}/feedback", { params: { path: { ws }, query: { archived: "false" } } }))).entries as FeedbackEntry[];

export class FeedbackNavCardState {
	rows = $state.raw<FeedbackCardRow[]>([]);
	loading = $state(false);
	/** No project in view: the card says to pick one. */
	noProject = $state(false);
	#at = 0;
	#for: string | null = null;

	constructor(private readonly deps: FeedbackCardDeps) {}

	/** Read on hover; a second hover within 30 seconds, for the same project, keeps what was read. */
	async load(now = Date.now()): Promise<void> {
		const ws = this.deps.project();
		this.noProject = !ws;
		if (!ws || this.loading || (this.#for === ws && this.rows.length && now - this.#at < 30_000)) return;
		this.loading = true;
		try {
			this.rows = feedbackCardRows(await (this.deps.list ?? list)(ws));
			this.#at = now;
			this.#for = ws;
		} catch {
			// The card is a glance: without it the rail entry still opens Feedback.
		} finally {
			this.loading = false;
		}
	}
}
