/**
 * What the workspace's sidebar tree has folded: its kind sections (Docs, Prototypes, Projects, Investigate), each folded
 * to its header or not. Going to an item unfolds the section it is in, once; nothing the person folded opens again
 * until they go to another item of it. Remembered in this browser, per workspace (an older tree's board folds are
 * ignored). The layout owns one, for the sidebar and a narrow window's drawer.
 */
import type { NavKindSection } from "@yard/shared/ui";

export type NavGroup = NavKindSection["id"];

const KEY = "yard:nav-tree";
const KINDS: readonly NavGroup[] = ["docs", "prototypes", "projects", "research"];

interface Stored {
	/** Kinds folded to their header. */
	kinds?: string[];
}

function read(key: string): unknown {
	try {
		const raw = localStorage.getItem(key);
		return raw ? (JSON.parse(raw) as unknown) : null;
	} catch {
		return null;
	}
}

export class NavTree {
	/** Kinds folded to their header. */
	kinds = $state.raw<ReadonlySet<NavGroup>>(new Set());

	#key: string;
	/** What `reveal` last saw on screen: it unfolds only when that changes. */
	#item: string | null = null;

	/** `workspace`: the workspace's id, so each one keeps its own tree. */
	constructor(workspace: string) {
		this.#key = `${KEY}:${workspace}`;
		const stored = read(this.#key);
		const kinds = stored && typeof stored === "object" ? (stored as Stored).kinds : undefined;
		this.kinds = new Set((Array.isArray(kinds) ? kinds : []).filter((kind): kind is NavGroup => KINDS.includes(kind as NavGroup)));
	}

	#save(): void {
		try {
			localStorage.setItem(this.#key, JSON.stringify({ kinds: [...this.kinds] } satisfies Stored));
		} catch {
			// Not remembered, then.
		}
	}

	folded(kind: NavGroup): boolean {
		return this.kinds.has(kind);
	}

	/** Folds a section to its header, or unfolds it; without `folded`, the other way from now. */
	fold(kind: NavGroup, folded = !this.folded(kind)): void {
		if (folded === this.folded(kind)) return;
		const next = new Set(this.kinds);
		if (folded) next.add(kind);
		else next.delete(kind);
		this.kinds = next;
		this.#save();
	}

	/** The item on screen (`id`, of `kind`): going to it unfolds its section, once; folding it again holds until another item. */
	reveal(kind: NavGroup | null, id: string | null): void {
		const key = kind && id ? `${kind}:${id}` : null;
		if (key === this.#item) return;
		this.#item = key;
		if (kind && this.folded(kind)) this.fold(kind, false);
	}
}
