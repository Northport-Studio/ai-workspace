/**
 * Work started from a selection in a doc: a task of it (its text says where it came from), and what the Start a project
 * dialog offers (the workspace's repositories, the current cycle). The project itself is made by `ContainersState.create`.
 */
import type { AgentItemResult, DocStartWorkBody } from "@yard/shared/contract";
import type { Reference } from "@yard/shared/doc";
import { api, unwrap } from "#lib/api.ts";
import { taskBodyFrom, titleOfSelection, type SelectionActions } from "#lib/editor/selection-actions.ts";
import { workspaceRepos } from "#lib/monitors/repos.ts";
import { currentCycle } from "#lib/plan/plan.svelte.ts";

/** A task made from a passage of a doc, as the reference the doc's card shows. */
export async function taskFromSelection(ws: string, docId: string, docTitle: string, quote: string): Promise<{ ref: Reference; label: string }> {
	const title = titleOfSelection(quote) || "From the doc";
	const made = await unwrap(api.POST("/v1/workspaces/{ws}/tasks", { params: { path: { ws } }, body: { title, body: taskBodyFrom(docId, docTitle, quote) } }));
	return { ref: { kind: "task", target: made.id, title: `${made.ref} ${made.title}` }, label: made.ref };
}

/** A task of the current cycle for a project just made. */
export async function addCycleTask(ws: string, cycleId: string, title: string): Promise<void> {
	await unwrap(api.POST("/v1/workspaces/{ws}/tasks", { params: { path: { ws } }, body: { title, cycleId } }));
}

/** What the Start a project dialog offers: the workspace's repositories and its current cycle. */
export class StartChoices {
	repos = $state.raw<{ value: string; label: string }[]>([]);
	cycle = $state.raw<{ id: string; name: string } | null>(null);

	constructor(readonly workspaceId: string) {}

	load(): void {
		const ws = this.workspaceId;
		void workspaceRepos(ws)
			.then((mounted) => (this.repos = mounted.map((item) => ({ value: item.repo.id, label: item.repo.fullName }))))
			.catch(() => (this.repos = []));
		void unwrap(api.GET("/v1/workspaces/{ws}/cycles", { params: { path: { ws } } }))
			.then((list) => {
				const now = currentCycle(list.cycles);
				this.cycle = now ? { id: now.id, name: now.name } : null;
			})
			.catch(() => (this.cycle = null));
	}
}

// ── A32: work an agent does from a doc in a project (the object model's docs) ──────────────────────────────────

/** What a doc's Start work, "Make a prototype" and a selection's "Create issue" call; a fake in tests and stories. */
export interface DocWorkClient {
	start(project: string, doc: string, body: DocStartWorkBody): Promise<AgentItemResult>;
	issue(project: string, doc: string, quote: string): Promise<AgentItemResult>;
	/** Undo of an issue just made: it goes to the trash. */
	trash(itemId: string): Promise<void>;
}

export const docWorkApi: DocWorkClient = {
	start: (project, doc, body) => unwrap(api.POST("/v1/projects/{project}/docs/{doc}/start-work", { params: { path: { project, doc } }, body })),
	issue: (project, doc, quote) => unwrap(api.POST("/v1/projects/{project}/docs/{doc}/issue-from-selection", { params: { path: { project, doc } }, body: { quote } })),
	trash: async (id) => {
		await unwrap(api.DELETE("/v1/items/{id}", { params: { path: { id } } }));
	},
};

export interface DocWorkDeps {
	client?: DocWorkClient;
	/** A toast; `action` is its button (Open, Undo). */
	notify: (text: string, tone?: "default" | "error", action?: { label: string; run: () => void }) => void;
	/** Opens an item's page by its `KEY-n`. */
	open: (key: string) => void;
}

/**
 * A doc's agent work (A32): Start work turns the doc into a plan and items, "Make a prototype" asks for a `.yproto`
 * from it, and a selection's "Create issue" makes an item quoting it (with Undo). Each says what happened in a toast.
 */
export class DocWork {
	/** What is being asked for, while the request is out. */
	busy = $state<"plan" | "prototype" | "issue" | null>(null);
	readonly #client: DocWorkClient;

	constructor(
		private readonly scope: () => { project: string | null; doc: string | null; title: string },
		private readonly deps: DocWorkDeps,
	) {
		this.#client = deps.client ?? docWorkApi;
	}

	/** Start work (`plan`) or Make a prototype (`prototype`). */
	async start(kind: "plan" | "prototype"): Promise<AgentItemResult | null> {
		const { project, doc, title } = this.scope();
		if (!project || !doc || this.busy) return null;
		this.busy = kind;
		try {
			const made = await this.#client.start(project, doc, { kind, title, planFirst: true });
			const open = { label: "Open", run: () => this.deps.open(made.key) };
			if (made.notStarted) this.deps.notify(`Made ${made.key}, but the work did not start: ${made.notStarted.message}`, "default", open);
			else this.deps.notify(kind === "plan" ? `Claude is turning ${title} into a plan` : `Claude is making a prototype from ${title}`, "default", open);
			return made;
		} catch (err) {
			this.deps.notify(`${kind === "plan" ? "The work" : "The prototype"} could not be started: ${(err as Error).message}`, "error");
			return null;
		} finally {
			this.busy = null;
		}
	}

	/** "Create issue" on a selection: the item, said in a toast with Undo. Nothing is put in the doc. */
	async issue(quote: string): Promise<null> {
		const { project, doc } = this.scope();
		if (!project || !doc || !quote.trim()) return null;
		this.busy = "issue";
		try {
			const made = await this.#client.issue(project, doc, quote);
			this.deps.notify(`Created ${made.key} from the selection`, "default", {
				label: "Undo",
				run: () => void this.#client.trash(made.itemId).catch((err: Error) => this.deps.notify(`${made.key} could not be taken back: ${err.message}`, "error")),
			});
		} catch (err) {
			this.deps.notify(`The issue could not be made: ${(err as Error).message}`, "error");
		} finally {
			this.busy = null;
		}
		return null;
	}

	/** The editor's selection menu: Task becomes "Create issue". */
	selectionActions(): SelectionActions | null {
		const { project, doc } = this.scope();
		return project && doc ? { task: (quote) => this.issue(quote) } : null;
	}
}
