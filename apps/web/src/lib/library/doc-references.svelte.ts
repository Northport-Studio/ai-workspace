/**
 * What a doc of the Docs app can mention and embed: any object of the org (an item, a prototype, a file, a run, a
 * doc, a person, an agent), found through the org's search (`GET /v1/orgs/{org}/search`) and kept as an `object`
 * reference (`[[object:obj_…]](Title)`). A card or a chip shows the object as the registry has it now (the shared
 * object cache, `objects/resolve`): its title, kind, key and when it last changed, or that it is gone.
 */
import type { ObjectSearchHit } from "@yard/shared/contract";
import type { Reference } from "@yard/shared/doc";
import type { ReferenceKind } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { shortAgo } from "#lib/items/format.ts";
import { objectHref } from "#lib/shell/chip/objects.ts";
import { previewModel } from "#lib/shell/chip/preview.ts";
import type { ProjectBlocks } from "./doc-blocks.svelte.ts";
import type { ObjectCache, ObjectEntry } from "#lib/shell/chip/resolve.svelte.ts";
import type { EditorFiles } from "#lib/editor/attachments.svelte.ts";
import { plainReference, type EditorReferences, type ReferenceOption, type ReferencePrompt, type ReferenceScope, type ReferenceShown } from "#lib/editor/reference-shown.ts";

/** "/ Embed an object…": what a card can show live. */
export const EMBED_SCOPE = "kind:object" satisfies ReferenceScope;
/** "/ Mention a person or agent…". */
export const PEOPLE_SCOPE = "kind:person" satisfies ReferenceScope;

const EMBED_KINDS = ["item", "prototype", "file", "run", "doc", "canvas", "automation"];
const PEOPLE_KINDS = ["person", "agent"];

/** The registry kinds a scope searches: "@" (`any`) all of them, the embed picker the things, the mention picker people. */
export function kindsFor(scope: ReferenceScope): string[] | null {
	if (scope === "any") return [...PEOPLE_KINDS, ...EMBED_KINDS];
	if (scope === EMBED_SCOPE) return EMBED_KINDS;
	if (scope === PEOPLE_SCOPE) return PEOPLE_KINDS;
	return null;
}

const SHOWN_KIND: Record<string, ReferenceKind> = { item: "issue", prototype: "prototype", file: "file", run: "task", doc: "doc", research: "doc", canvas: "canvas", person: "person", agent: "person", conversation: "conversation", message: "conversation-message", automation: "cycle" };
const KIND_NAME: Record<string, string> = { item: "Item", prototype: "Prototype", file: "File", run: "Run", doc: "Doc", research: "Research", canvas: "Canvas", person: "Person", agent: "Agent", conversation: "Conversation", message: "Message", automation: "Automation" };
const GROUP: Record<string, string> = { person: "People and agents", agent: "People and agents" };

export const shownKind = (kind: string): ReferenceKind => SHOWN_KIND[kind] ?? "doc";
export const kindName = (kind: string): string => KIND_NAME[kind] ?? "Object";

/** A search hit as the picker offers it: picking it puts an `object` reference to it in. */
export function hitOption(hit: ObjectSearchHit): ReferenceOption {
	const title = hit.title || hit.key || hit.refId;
	const meta = [hit.key ?? (hit.kind === "file" ? hit.path : null), hit.projectKey].filter(Boolean).join(" · ") || kindName(hit.kind);
	return { id: hit.id, kind: shownKind(hit.kind), title, meta, group: GROUP[hit.kind] ?? kindName(hit.kind), ref: { kind: "object", target: hit.id, title } };
}

/**
 * What an `object` reference shows, from the cache's entry: while it is looked up, its own label; once known, the
 * object as it is now (a renamed item shows its new title); a deleted one, or one the reader may not open, as missing.
 */
export function objectShown(ref: Reference, entry: ObjectEntry, now = Date.now()): ReferenceShown {
	const object = entry.object;
	if (entry.state === "missing" || entry.state === "no-access") return { kind: "doc", title: ref.title || "Object", label: "Object", meta: entry.state === "missing" ? "Deleted or moved" : "You cannot open this", missing: true };
	if (!object) return { kind: "doc", title: ref.title || "Object", label: "Object" };
	const ago = object.updatedAt ? shortAgo(object.updatedAt, now) : "";
	const meta = [object.key, object.projectKey && object.projectKey !== object.key ? object.projectKey : null, object.kind === "file" ? object.path : null, ago ? (ago === "now" ? "updated just now" : `updated ${ago} ago`) : null].filter(Boolean).join(" · ");
	// What the hover preview says of it (`previewModel`): on a line of its own the card reads as the preview does.
	const text = previewModel(entry, "", {}, now).body;
	return { kind: shownKind(object.kind), title: object.title || ref.title || object.refId, label: kindName(object.kind), ...(meta ? { meta } : {}), ...(text ? { text } : {}), ...(entry.state === "archived" ? { status: "Archived" } : {}) };
}

export type SearchFn = (org: string, q: string, kinds: string[], limit: number) => Promise<ObjectSearchHit[]>;
const viaApi: SearchFn = async (org, q, kinds, limit) => (await unwrap(api.GET("/v1/orgs/{org}/search", { params: { path: { org }, query: { q, kinds: kinds.join(","), limit } } }))).results;

const PROMPTS: Partial<Record<ReferenceScope, ReferencePrompt>> = {
	[EMBED_SCOPE]: { label: "Embed an object", placeholder: "Search items, prototypes, files, runs…", empty: "Nothing matches. Try a title or a key like SHED-41." },
	[PEOPLE_SCOPE]: { label: "Mention someone", placeholder: "Search people and agents…", empty: "No person or agent matches." },
};

export interface DocReferencesOpts {
	org: () => string;
	cache: ObjectCache;
	open: (href: string) => void;
	failed?: (error: unknown) => void;
	/** The doc's workspace files: what an uploaded picture or file shows. */
	files?: () => EditorFiles | null;
	/** The doc's project's canvas blocks: what a block embedded from the library (`[[block:…]]`) shows, and where it opens. */
	blocks?: () => { blocks: ProjectBlocks; canvasHref: string } | null;
	search?: SearchFn;
	/** How long typing must pause before a search goes out. */
	wait?: number;
}

export class DocReferences implements EditorReferences {
	readonly #opts: DocReferencesOpts;
	readonly offers = { objects: true, people: true };
	#results = $state.raw<Map<string, ReferenceOption[]>>(new Map());
	#busy = $state(0);
	#timer: ReturnType<typeof setTimeout> | null = null;
	#asked = new Set<string>();

	constructor(opts: DocReferencesOpts) {
		this.#opts = opts;
	}

	get loading(): boolean {
		return this.#busy > 0;
	}

	show(ref: Reference): ReferenceShown {
		if (ref.kind === "block") {
			const at = this.#opts.blocks?.();
			if (at) return at.blocks.shown(ref.target, ref.title ?? "");
		}
		// An uploaded picture or file, a link: shown by its own words (and the picture's address).
		if (ref.kind !== "object") return plainReference(ref, this.#opts.files?.() ?? null);
		return objectShown(ref, this.#opts.cache.get(this.#opts.org(), ref.target));
	}

	open(ref: Reference): void {
		if (ref.kind === "link") return void window.open(ref.target, "_blank", "noopener");
		if (ref.kind === "image" || ref.kind === "file") {
			const url = this.#opts.files?.()?.url(ref.target);
			if (url) window.open(url, "_blank", "noopener");
			return;
		}
		if (ref.kind === "block") {
			const at = this.#opts.blocks?.();
			const target = at?.blocks.target(ref.target, at.canvasHref);
			if (target?.external) window.open(target.href, "_blank", "noopener");
			else if (target) this.#opts.open(target.href);
			return;
		}
		if (ref.kind !== "object") return;
		const object = this.#opts.cache.get(this.#opts.org(), ref.target).object;
		if (object) this.#opts.open(objectHref(this.#opts.org(), object));
	}

	options(scope: ReferenceScope): ReferenceOption[] {
		return this.search(scope, "") ?? [];
	}

	/** What the org's search answered for this scope and words; asks for it (after a pause in typing) when it has not. */
	search(scope: ReferenceScope, query: string): ReferenceOption[] | null {
		const kinds = kindsFor(scope);
		if (!kinds) return null;
		const key = `${scope}\n${query.trim().toLowerCase()}`;
		const found = this.#results.get(key);
		if (found) return found;
		if (!this.#asked.has(key)) {
			if (this.#timer) clearTimeout(this.#timer);
			this.#timer = setTimeout(() => void this.#fetch(key, query.trim(), kinds), query.trim() ? (this.#opts.wait ?? 150) : 0);
		}
		// While the answer is on its way, the nearest shorter search already answered keeps the list from flickering.
		for (let cut = query.trim().length - 1; cut >= 0; cut--) {
			const shorter = this.#results.get(`${scope}\n${query.trim().toLowerCase().slice(0, cut)}`);
			if (shorter) return shorter.filter((option) => `${option.title} ${option.meta ?? ""}`.toLowerCase().includes(query.trim().toLowerCase()));
		}
		return [];
	}

	prompt(scope: ReferenceScope): ReferencePrompt | null {
		return PROMPTS[scope] ?? null;
	}

	async pick(option: ReferenceOption): Promise<Reference> {
		return option.ref;
	}

	failed(error: unknown): void {
		this.#opts.failed?.(error);
	}

	async #fetch(key: string, q: string, kinds: string[]): Promise<void> {
		if (this.#asked.has(key)) return;
		this.#asked.add(key);
		this.#busy++;
		try {
			const org = this.#opts.org();
			const hits = await (this.#opts.search ?? viaApi)(org, q, kinds, 20);
			this.#opts.cache.prime(org, hits);
			const next = new Map(this.#results);
			next.set(key, hits.map(hitOption));
			this.#results = next;
		} catch (err) {
			this.#asked.delete(key);
			this.#opts.failed?.(err);
		} finally {
			this.#busy--;
		}
	}
}
