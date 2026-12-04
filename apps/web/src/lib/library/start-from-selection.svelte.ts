/**
 * Work started from a selection in a doc: a task of it (its text says where it came from), and what the Start a project
 * dialog offers (the workspace's repositories, the current cycle). The project itself is made by `ContainersState.create`.
 */
import type { Reference } from "@yard/shared/doc";
import { api, unwrap } from "#lib/api.ts";
import { taskBodyFrom, titleOfSelection } from "#lib/editor/selection-actions.ts";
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
