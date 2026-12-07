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
import type { ContextFile, KindHost } from "./plan.ts";
import { canonicalKind, CORE_STORE_KINDS, MOD_KIND_PATTERN, type EntityKind, type EntityRef } from "./ref.ts";

/** A kind's key: an `EntityKind`, or `block:<blockType>` for a block's sub-kind. */
export type KindKey = EntityKind | `block:${string}`;

/** What an address may need that the key does not say: a project's slug (`/c/<slug>`). */
export interface HrefContext {
	projectSlug?: (id: string) => string | undefined;
}

/** How an attached thing is kept with a project: read live, copied once, linked, or pinned at a commit. */
export const KEPT_AS = ["live", "copy", "link", "commit"] as const;
export type KeptAs = (typeof KEPT_AS)[number];

/** How a thing opens over the pane it was clicked in, without leaving the page. What has none goes to its page. */
export const IN_PLACE_VIEWS = ["doc", "file", "report", "sheet", "prototype", "project", "monitor", "commit", "goal"] as const;
export type InPlaceView = (typeof IN_PLACE_VIEWS)[number];

/** What a surface may do with a thing. Data on the kind: a component reads these and never compares kinds. */
export interface KindCapabilities {
	/** Has a place of its own to open in a tab or page. */
	openable: boolean;
	/** Opens in place as this view; null: only on its own page or tab. */
	inPlace: InPlaceView | null;
	/** Can be picked up (a row, a chip, a tab). */
	draggable: boolean;
	/** Things can be dropped on it. Follows `accepts` unless a kind says otherwise. */
	droppable: boolean;
	/** Can be attached to a chat, a draft or a project. Follows `contextual` unless a kind says otherwise. */
	attachable: boolean;
	/** Can be named with `@` in a composer. */
	mentionable: boolean;
	/** Unfolds to what it holds (a tree row's chevron). */
	expandable: boolean;
	/** The ways it can be kept when attached, the default first. */
	keptAs: readonly KeptAs[];
}

/** The parts a kind may define. Every one is optional: what a sub-kind leaves out comes from its parent. */
export interface KindParts extends KindCapabilities {
	label: string;
	/** An icon name of the shared icon set. */
	icon: string;
	/** Its name is a path, branch or hash: shown in the mono font. */
	mono: boolean;
	/** The kinds this one holds when something is dropped on it. A kind not listed is refused with a reason. */
	accepts: readonly EntityKind[];
	/** Takes anything that may be given as context besides what `accepts` lists (a project): a mod's kind, a chart, a task. */
	acceptsContext: boolean;
	/** May be given as context. A hidden or archived thing never is, whatever its kind says (`contextual` in `blocks.ts`). */
	contextual: boolean;
	/** Stands only for what it shows (a mirror): context through its `children`, never copied or linked itself. */
	proxy: boolean;
	/** What it is called, from the thing itself (a block, a doc row). */
	title(thing: unknown): string;
	/** Where it opens, relative to the workspace (`/docs/<id>`); null for what has no page (`entityHref` in `search.ts`). */
	href(ref: EntityRef, at: HrefContext): string | null;
	/** The files that are the thing itself. */
	files(ref: EntityRef, host: KindHost): ContextFile[] | Promise<ContextFile[]>;
	/** The things it depends on: followed by the resolver, each once. */
	children(ref: EntityRef, host: KindHost): EntityRef[] | Promise<EntityRef[]>;
	/** One line on what the agent finds in its files, or reads off it (a link's address, an excerpt's lines). */
	about(ref: EntityRef, host: KindHost): string | null | Promise<string | null>;
	/** Only for what has no file of its own (a stat, a monitor, a branch): the text of the file the resolver writes. */
	generate(ref: EntityRef, host: KindHost): { path: string; text: string } | null | Promise<{ path: string; text: string } | null>;
	/** What a drop of it turns into on each surface. */
	becomes: Becomes;
}

export interface EntityKindDescriptor extends Partial<KindParts> {
	kind: KindKey;
	/** The kind it inherits from: `block` for every `block:<type>`. */
	parent?: KindKey;
}

/** A descriptor with its parents' parts filled in. `label`, `icon`, `accepts`, `contextual`, `proxy`, `mono` and the capabilities are always there. */
export type ResolvedKind = Partial<KindParts> & Pick<KindParts, "label" | "icon" | "accepts" | "contextual" | "proxy" | "mono" | keyof KindCapabilities> & { kind: KindKey; parent?: KindKey };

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
	out.acceptsContext ??= false;
	out.contextual ??= true;
	out.proxy ??= false;
	out.mono ??= false;
	// A kind that says nothing is a full citizen: it opens, drags, attaches and is mentioned. Taking part is the default.
	out.openable ??= true;
	out.inPlace ??= null;
	out.draggable ??= true;
	out.droppable ??= out.accepts.length > 0;
	out.attachable ??= out.contextual;
	out.mentionable ??= out.attachable;
	out.expandable ??= false;
	out.keptAs ??= ["link"];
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

/** What cannot be done with a thing of no registered kind: nothing. */
const NO_CAPABILITIES: KindCapabilities = { openable: false, inPlace: null, draggable: false, droppable: false, attachable: false, mentionable: false, expandable: false, keptAs: [] };

/** What a surface may do with a ref. A kind nobody registered can do nothing, rather than throw. */
export function capabilitiesOf(ref: Pick<EntityRef, "kind" | "blockType"> | KindKey): KindCapabilities {
	const kind = kindOf(ref);
	if (!kind) return NO_CAPABILITIES;
	const { openable, inPlace, draggable, droppable, attachable, mentionable, expandable, keptAs } = kind;
	return { openable, inPlace, draggable, droppable, attachable, mentionable, expandable, keptAs };
}

/** Whether `kind` is `other`, or inherits from it. */
function isKind(kind: KindKey, other: EntityKind): boolean {
	const seen = new Set<KindKey>();
	for (let at: KindKey | undefined = kind; at && !seen.has(at); at = kinds.get(at)?.parent) {
		if (at === other) return true;
		seen.add(at);
	}
	return false;
}

/**
 * Whether `ref` may be given as context: its kind is attachable, or it is kept in the entity store (a chart, a
 * mod's kind), which a page may not have registered; its `Context` component still decides when it is read.
 */
export function givenAsContext(ref: Pick<EntityRef, "kind" | "blockType">): boolean {
	const kind = kindOf(ref);
	if (kind) return kind.attachable;
	return (CORE_STORE_KINDS as readonly string[]).includes(ref.kind) || MOD_KIND_PATTERN.test(ref.kind);
}

/** Why `holder` refuses `held`: null when it takes it. A thing never holds itself. */
export function refusalOf(holder: EntityRef, held: EntityRef): string | null {
	if (canonicalKind(holder.kind) === canonicalKind(held.kind) && holder.id === held.id && (holder.repo?.repoId ?? "") === (held.repo?.repoId ?? "")) return `${kindOf(held)?.label ?? "This"} cannot be attached to itself`;
	const kind = kindOf(holder);
	if (!kind) return "Nothing can be dropped here";
	// What inherits from a kind is held where that kind is: `file-lines` and `upload` go wherever a `file` goes.
	// A project takes anything that may be context, except another project: a project inside one is made, not dropped.
	if (kind.acceptsContext && canonicalKind(held.kind) !== kind.kind && givenAsContext(held)) return null;
	if (!kind.accepts.some((taken) => isKind(held.kind, taken))) return `A ${kind.label.toLowerCase()} does not take a ${(kindOf(held)?.label ?? held.kind).toLowerCase()}`;
	return null;
}
