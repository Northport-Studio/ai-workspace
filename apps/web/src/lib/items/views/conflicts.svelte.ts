/**
 * The open conflicts behind Items › Conflicts (W15): one `ConflictsState` (`#lib/conflicts`, the same list Files ›
 * Conflicts and the item's Changes tab read) per project of the scope, each kept current from its channel. The rows
 * are `conflicts.ts`; the items they name come from `ProjectsWork`'s containers.
 */
import { ConflictsState, type FileConflict } from "#lib/conflicts/conflicts.svelte.ts";
import type { ConflictsProject } from "./conflicts.ts";

/** One project's list: `ConflictsState` in the app, a fake in tests. */
export interface ProjectConflictList {
	readonly list: FileConflict[];
	readonly loaded: boolean;
	readonly error: string | null;
	start(): () => void;
}

export class ScopeConflicts {
	#lists = $state.raw<Record<string, ProjectConflictList>>({});
	#started = $state(false);

	constructor(
		private readonly projects: () => readonly ConflictsProject[],
		private readonly make: (projectId: string) => ProjectConflictList = (id) => new ConflictsState(id),
	) {}

	/** Starts following every project's conflicts. Returns the teardown. */
	follow(): () => void {
		const lists = Object.fromEntries(this.projects().map((p) => [p.id, this.make(p.id)]));
		this.#lists = lists;
		this.#started = true;
		const stops = Object.values(lists).map((l) => l.start());
		return () => stops.forEach((stop) => stop());
	}

	/** Per project id, its open conflicts. */
	readonly byProject = $derived(Object.fromEntries(Object.entries(this.#lists).map(([id, l]) => [id, l.list])));
	readonly loaded = $derived(this.#started && Object.values(this.#lists).every((l) => l.loaded));
	readonly error = $derived(Object.values(this.#lists).find((l) => l.error)?.error ?? null);
}
