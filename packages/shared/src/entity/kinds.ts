/**
 * The registry of entity kinds: what a kind is called, what it can hold, where it opens and how it becomes context.
 * A kind registers once; every surface (a drop target, the composer, the pins, the chat context) reads it.
 */
import type { ContextLeaf, EvaluateContext } from "./bundle.ts";
import type { EntityKind, EntityRef } from "./ref.ts";

export interface EntityKindDescriptor {
	kind: EntityKind;
	label: string;
	/** An icon name of the shared icon set. */
	icon: string;
	/** The kinds this one can hold as an attachment or a link. A kind not listed here is refused with a reason. */
	accepts: readonly EntityKind[];
	/** Where it opens, relative to the workspace (`/docs/<id>`); null for what has no page. */
	href?(ref: EntityRef): string | null;
	/** What the agent reads of it. Server side; the registry only holds it. */
	evaluate?(ref: EntityRef, context: EvaluateContext): ContextLeaf | Promise<ContextLeaf>;
}

const kinds = new Map<EntityKind, EntityKindDescriptor>();

export function registerEntityKind(descriptor: EntityKindDescriptor): () => void {
	const existing = kinds.get(descriptor.kind);
	// A later registration adds to an earlier one (the server adds `evaluate` to what the shared set declared).
	const merged = existing ? { ...existing, ...descriptor } : descriptor;
	kinds.set(descriptor.kind, merged);
	return () => {
		if (kinds.get(descriptor.kind) === merged) kinds.delete(descriptor.kind);
	};
}

/** Attaches the evaluator of a kind (server side) without touching what the kind declares. */
export function setEntityEvaluator(kind: EntityKind, evaluate: NonNullable<EntityKindDescriptor["evaluate"]>): void {
	const existing = kinds.get(kind);
	if (existing) kinds.set(kind, { ...existing, evaluate });
}

export const entityKindOf = (kind: string): EntityKindDescriptor | undefined => kinds.get(kind as EntityKind);
export const registeredEntityKinds = (): EntityKind[] => [...kinds.keys()];

/** Why `holder` refuses `held`: null when it takes it. A thing never holds itself. */
export function refusalOf(holder: EntityRef, held: EntityRef): string | null {
	if (holder.kind === held.kind && holder.id === held.id && (holder.repo?.repoId ?? "") === (held.repo?.repoId ?? "")) return `${entityKindOf(held.kind)?.label ?? "This"} cannot be attached to itself`;
	const kind = entityKindOf(holder.kind);
	if (!kind) return "Nothing can be dropped here";
	if (!kind.accepts.includes(held.kind)) return `A ${kind.label.toLowerCase()} does not take a ${(entityKindOf(held.kind)?.label ?? held.kind).toLowerCase()}`;
	return null;
}

const ALL_OBJECTS: readonly EntityKind[] = ["doc", "prototype", "project", "research", "canvas", "block", "file", "repo", "repo-branch", "repo-pr", "repo-commit", "url"];
const NOTHING: readonly EntityKind[] = [];
/** A canvas, and an investigation's tab, open as a tab of their board: `?sheet=<id>` on the workspace's address. */
const sheetHref = (ref: EntityRef): string => `?sheet=${encodeURIComponent(ref.id)}`;

/** The built-in kinds. `registerBuiltinEntityKinds` is idempotent. */
export const BUILTIN_ENTITY_KINDS: EntityKindDescriptor[] = [
	{ kind: "doc", label: "Doc", icon: "file-text", accepts: ALL_OBJECTS },
	{ kind: "prototype", label: "Prototype", icon: "square-dashed", accepts: ["doc", "block", "file", "repo", "repo-branch", "repo-pr", "url", "prototype"] },
	{ kind: "project", label: "Project", icon: "folder", accepts: ["doc", "prototype", "canvas", "block", "file", "repo", "repo-branch", "repo-pr", "repo-commit", "url"] },
	{ kind: "research", label: "Investigation", icon: "search", accepts: ["doc", "prototype", "block", "file", "repo", "repo-branch", "repo-pr", "url"], href: sheetHref },
	{ kind: "canvas", label: "Canvas", icon: "grid", accepts: ["doc", "prototype", "project", "block", "file", "repo", "repo-branch", "repo-pr", "url"], href: sheetHref },
	{ kind: "board", label: "Board", icon: "board", accepts: NOTHING },
	{ kind: "block", label: "Block", icon: "square", accepts: NOTHING },
	{ kind: "file", label: "File", icon: "file", accepts: NOTHING },
	{ kind: "repo", label: "Repository", icon: "repo", accepts: NOTHING },
	{ kind: "repo-branch", label: "Branch", icon: "branch", accepts: NOTHING },
	{ kind: "repo-pr", label: "Pull request", icon: "pull-request", accepts: NOTHING },
	{ kind: "repo-commit", label: "Commit", icon: "commit", accepts: NOTHING },
	{ kind: "chat", label: "Chat", icon: "chat", accepts: NOTHING },
	{ kind: "monitor", label: "Monitor", icon: "activity", accepts: NOTHING },
	{ kind: "url", label: "Link", icon: "link", accepts: NOTHING },
];

export function registerBuiltinEntityKinds(): void {
	for (const descriptor of BUILTIN_ENTITY_KINDS) if (!kinds.has(descriptor.kind)) kinds.set(descriptor.kind, descriptor);
}
