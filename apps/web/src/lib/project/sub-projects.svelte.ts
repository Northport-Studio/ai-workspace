/**
 * The Sub-projects card of a project's Overview: the project's open sub-projects (projects of their own, not crew
 * children), picked and acted on together with the same bar as the Projects page (start, stop, push, close…), and
 * "New sub-project", which makes one on this project's branch without starting it. "Move under…" in the project menu
 * picks a parent from `parentChoices`. One per project page.
 */
import type { SelectionAction } from "@yard/shared/ui";
import type { ContainerDto } from "#lib/state/containers.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { bulkActions, ProjectBulk } from "#lib/workspace/project-bulk.svelte.ts";
import { descendants, projectTree, type ProjectNode } from "#lib/workspace/project-tree.ts";
import { Selection } from "#lib/workspace/selection.svelte.ts";

/** A top-level project is level 1; sub-projects go at most this many levels deep (the API's `MAX_PROJECT_DEPTH`). */
export const MAX_PROJECT_DEPTH = 3;

/** How deep a project sits (1 at the top), by its parents among `all`. */
export function depthIn(all: readonly ContainerDto[], id: string): number {
	let depth = 1;
	const seen = new Set([id]);
	let at = all.find((c) => c.id === id)?.parentId ?? null;
	while (at && !seen.has(at)) {
		seen.add(at);
		depth++;
		at = all.find((c) => c.id === at)?.parentId ?? null;
	}
	return depth;
}

/** A project's node in the tree of `all`, with everything under it. */
function nodeIn(all: readonly ContainerDto[], id: string): ProjectNode<ContainerDto> | null {
	const find = (nodes: ProjectNode<ContainerDto>[]): ProjectNode<ContainerDto> | null => {
		for (const node of nodes) {
			if (node.item.id === id) return node;
			const below = find(node.children);
			if (below) return below;
		}
		return null;
	};
	return find(projectTree(all));
}

/** How many levels a subtree has, its top included. */
const heightOf = (node: ProjectNode<ContainerDto>): number => 1 + Math.max(0, ...node.children.map(heightOf));

/**
 * The open projects `project` may be moved under: not itself or one of its own sub-projects (a cycle), not its parent
 * already, and not so deep that the tree would pass `MAX_PROJECT_DEPTH` levels. The API checks the same.
 */
export function parentChoices(all: readonly ContainerDto[], project: ContainerDto): ContainerDto[] {
	const own = nodeIn(all, project.id);
	const below = new Set(own ? descendants(own).map((c) => c.id) : []);
	const height = own ? heightOf(own) : 1;
	return all.filter((c) => c.id !== project.id && c.id !== project.parentId && !below.has(c.id) && depthIn(all, c.id) + height <= MAX_PROJECT_DEPTH);
}

export class SubProjects {
	readonly selection = new Selection();
	readonly bulk: ProjectBulk;
	/** "New sub-project": the title being typed; null while the field is closed. */
	draft = $state<string | null>(null);
	creating = $state(false);

	#session: WorkspaceSession;
	#parentId: () => string | null;

	constructor(session: WorkspaceSession, parentId: () => string | null) {
		this.#session = session;
		this.#parentId = parentId;
		this.bulk = new ProjectBulk(session, this.selection);
	}

	/** The project's open sub-projects, oldest first. */
	readonly children = $derived.by(() => {
		const id = this.#parentId();
		return id ? (this.#session.containerState?.childrenOf(id) ?? []) : [];
	});
	readonly order = $derived(this.children.map((c) => c.id));
	readonly picked = $derived(this.selection.ordered(this.order).map((id) => this.children.find((c) => c.id === id)!).filter(Boolean));
	/** The select-all box: every one picked, some, or none. */
	readonly allState = $derived<boolean | "mixed">(this.picked.length === 0 ? false : this.picked.length === this.children.length ? true : "mixed");

	readonly actions = $derived.by<SelectionAction[]>(() => (this.#session.canEdit ? bulkActions(this.picked).filter((action) => action.id !== "review") : []));

	toggleAll(): void {
		this.selection.replace(this.allState === true ? [] : this.order);
	}

	pick(id: string, range: boolean): void {
		if (range) this.selection.range(this.order, id);
		else this.selection.toggle(id);
	}

	/** Keeps the selection to the children that are still open. Called from a component's effect. */
	sync(): void {
		this.selection.prune(this.order);
	}

	/** Makes a sub-project with the typed title: on this project's branch, not started. */
	async create(): Promise<void> {
		const parentId = this.#parentId();
		const title = this.draft?.trim();
		const store = this.#session.containerState;
		if (!parentId || !title || !store || this.creating) return;
		this.creating = true;
		try {
			const made = await store.createChildren(parentId, [{ title: title.slice(0, 80), instructions: "" }]);
			if (made?.length) {
				this.draft = null;
				this.#session.toast(`Sub-project created: ${made[0]!.title}. It starts when someone opens it.`);
			} else this.#session.toast(store.error ? `The sub-project could not be created: ${store.error}` : "The sub-project could not be created.", "error");
		} finally {
			this.creating = false;
		}
	}
}
