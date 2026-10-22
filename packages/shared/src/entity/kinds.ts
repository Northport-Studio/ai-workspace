/**
 * The registry of entity kinds: what a thing is, as parts. Each kind is one descriptor, and every surface (a drop
 * target, the composer, the pins, the chat context, a project's files) reads its parts here instead of switching
 * on the kind itself.
 *
 * A block of a canvas is the kind `block` with a sub-kind per block type (`block:note`, `block:prototype`, …). A
 * sub-kind names its `parent` and inherits every part it leaves out, so a new block type that only says what it is
 * called already has files, children and drop conversions; it overrides the parts that differ.
 */
import type { Becomes } from "./becomes.ts";
import type { ContextLeaf, EvaluateContext } from "./bundle.ts";
import type { ContextFile, KindHost } from "./plan.ts";
import type { EntityKind, EntityRef } from "./ref.ts";

/** A kind's key: an `EntityKind`, or `block:<blockType>` for a block's sub-kind. */
export type KindKey = EntityKind | `block:${string}`;

/** The parts a kind may define. Every one is optional: what a sub-kind leaves out comes from its parent. */
export interface KindParts {
	label: string;
	/** An icon name of the shared icon set. */
	icon: string;
	/** The kinds this one holds when something is dropped on it. A kind not listed is refused with a reason. */
	accepts: readonly EntityKind[];
	/** May be given as context. A hidden or archived thing never is, whatever its kind says (`contextual` in `blocks.ts`). */
	contextual: boolean;
	/** Stands only for what it shows (a mirror): context through its `children`, never copied or linked itself. */
	proxy: boolean;
	/** What it is called, from the thing itself (a block, a doc row). */
	title(thing: unknown): string;
	/** Where it opens, relative to the workspace (`/docs/<id>`); null for what has no page. */
	href(ref: EntityRef): string | null;
	/** The files that are the thing itself. */
	files(ref: EntityRef, host: KindHost): ContextFile[] | Promise<ContextFile[]>;
	/** The things it depends on: followed by the resolver, each once. */
	children(ref: EntityRef, host: KindHost): EntityRef[] | Promise<EntityRef[]>;
	/** Only for what has no file of its own (a stat, a monitor, a branch): the text of the file the resolver writes. */
	generate(ref: EntityRef, host: KindHost): { path: string; text: string } | null | Promise<{ path: string; text: string } | null>;
	/** What a drop of it turns into on each surface. */
	becomes: Becomes;
	/** @deprecated The text bundle's reader, until the resolver over `files` replaces `collect`. */
	evaluate(ref: EntityRef, context: EvaluateContext): ContextLeaf | Promise<ContextLeaf>;
}

export interface EntityKindDescriptor extends Partial<KindParts> {
	kind: KindKey;
	/** The kind it inherits from: `block` for every `block:<type>`. */
	parent?: KindKey;
}

/** A descriptor with its parents' parts filled in. `label`, `icon`, `accepts`, `contextual` and `proxy` are always there. */
export type ResolvedKind = Partial<KindParts> & Pick<KindParts, "label" | "icon" | "accepts" | "contextual" | "proxy"> & { kind: KindKey; parent?: KindKey };

const kinds = new Map<KindKey, EntityKindDescriptor>();
const resolved = new Map<KindKey, ResolvedKind>();

/** Registers a kind. A later registration of the same kind adds to what it declared (the server adds its parts). */
export function registerEntityKind(descriptor: EntityKindDescriptor): () => void {
	const existing = kinds.get(descriptor.kind);
	const merged = existing ? { ...existing, ...descriptor } : descriptor;
	kinds.set(descriptor.kind, merged);
	resolved.clear();
	return () => {
		if (kinds.get(descriptor.kind) !== merged) return;
		// Taking a registration back leaves what was there before it.
		if (existing) kinds.set(descriptor.kind, existing);
		else kinds.delete(descriptor.kind);
		resolved.clear();
	};
}

/** Adds parts to a kind that is registered (a server's `files` or `generate`), without touching what it declares. */
export function setKindParts(kind: KindKey, parts: Partial<KindParts>): void {
	const existing = kinds.get(kind);
	if (!existing) return;
	kinds.set(kind, { ...existing, ...parts });
	resolved.clear();
}

/** @deprecated Attaches the text bundle's reader of a kind; goes with `collect`. */
export const setEntityEvaluator = (kind: KindKey, evaluate: KindParts["evaluate"]): void => setKindParts(kind, { evaluate });

/** The key of a ref's kind: a block with a block type is its sub-kind. */
export const kindKey = (ref: Pick<EntityRef, "kind" | "blockType">): KindKey => (ref.kind === "block" && ref.blockType ? `block:${ref.blockType}` : ref.kind);

function resolve(key: KindKey): ResolvedKind | undefined {
	const hit = resolved.get(key);
	if (hit) return hit;
	const chain: EntityKindDescriptor[] = [];
	const seen = new Set<KindKey>();
	for (let at: KindKey | undefined = key; at && !seen.has(at); at = kinds.get(at)?.parent) {
		seen.add(at);
		const descriptor = kinds.get(at);
		if (!descriptor) break;
		chain.push(descriptor);
	}
	if (!chain.length) return undefined;
	// The nearest definition of each part wins: the sub-kind's own, else its parent's, and so on up.
	const out = {} as ResolvedKind;
	for (const descriptor of chain.reverse()) {
		const { becomes, ...parts } = descriptor;
		Object.assign(out, Object.fromEntries(Object.entries(parts).filter(([, value]) => value !== undefined)));
		// `becomes` is a part of parts: a sub-kind that turns into something else on a canvas still drops into a doc as its parent does.
		if (becomes) out.becomes = { ...out.becomes, ...becomes };
	}
	out.kind = key;
	const own = kinds.get(key);
	if (own?.parent) out.parent = own.parent;
	else delete out.parent;
	out.label ??= key;
	out.icon ??= "square";
	out.accepts ??= [];
	out.contextual ??= true;
	out.proxy ??= false;
	resolved.set(key, out);
	return out;
}

/**
 * The kind of a ref (a block resolves to its sub-kind), with every part it inherits. A block type that is not
 * registered is the plain `block`; a kind that is not registered at all is undefined.
 */
export function kindOf(ref: Pick<EntityRef, "kind" | "blockType"> | KindKey): ResolvedKind | undefined {
	const key = typeof ref === "string" ? ref : kindKey(ref);
	return resolve(key) ?? (key.startsWith("block:") ? resolve("block") : undefined);
}

/** A kind by its key, as `kindOf` resolves it. */
export const entityKindOf = (kind: string): ResolvedKind | undefined => kindOf(kind as KindKey);
/** The top-level kinds, without the block sub-kinds. */
export const registeredEntityKinds = (): EntityKind[] => [...kinds.keys()].filter((key): key is EntityKind => !key.includes(":"));
/** Every registered key, the block sub-kinds included. */
export const registeredKindKeys = (): KindKey[] => [...kinds.keys()];

/** Why `holder` refuses `held`: null when it takes it. A thing never holds itself. */
export function refusalOf(holder: EntityRef, held: EntityRef): string | null {
	if (holder.kind === held.kind && holder.id === held.id && (holder.repo?.repoId ?? "") === (held.repo?.repoId ?? "")) return `${kindOf(held)?.label ?? "This"} cannot be attached to itself`;
	const kind = kindOf(holder);
	if (!kind) return "Nothing can be dropped here";
	if (!kind.accepts.includes(held.kind)) return `A ${kind.label.toLowerCase()} does not take a ${(kindOf(held)?.label ?? held.kind).toLowerCase()}`;
	return null;
}
