/**
 * A board's docs: pages that grow downwards, kept in the board's one document beside its library of blocks.
 *
 *   doc.getMap("docs")               docId → `DocMeta`
 *   doc.getXmlFragment("page:<id>")  the page: text, and blocks placed by id
 *
 * A block is placed in a page as a `reference` node of kind `block` (an embed: one block, full width) or as a
 * `cards` node holding several of them (a group that wraps three to a row). Both hold only ids: the block itself
 * stays in the library, filed by kind and folder, and can be placed in any number of docs.
 */
import * as Y from "yjs";
import { newId } from "../ids.ts";
import { bundlePathOf } from "../objects/bundle.ts";
import { foldAccents, slugify } from "../slug.ts";
import { blockTitle, DocMeta, FolderPath, pageFragmentName, type Block } from "./model.ts";
import { blocksMap, getBlock, readBlocks, readSettings } from "./ops.ts";

export const docsMap = (doc: Y.Doc): Y.Map<DocMeta> => doc.getMap<DocMeta>("docs");
export const pageFragment = (doc: Y.Doc, docId: string): Y.XmlFragment => doc.getXmlFragment(pageFragmentName(docId));

/** A document that keeps docs (moved to docs, or with a doc made in it): it has no canvas to place blocks on any more. */
export const keepsDocs = (doc: Y.Doc): boolean => (readSettings(doc).docsVersion ?? 0) >= 1 || docsMap(doc).size > 0;

/** The board's docs that pass validation, in side-nav order. */
export function readDocs(doc: Y.Doc): DocMeta[] {
	const out: DocMeta[] = [];
	for (const value of docsMap(doc).values()) {
		const parsed = DocMeta.safeParse(value);
		if (parsed.success) out.push(parsed.data);
	}
	return out.sort((a, b) => a.position - b.position || (a.createdAt ?? "").localeCompare(b.createdAt ?? "") || a.id.localeCompare(b.id));
}

/** The docs listed as docs: not those a record owns (a ticket's description is edited in the ticket). */
export function listedDocs(doc: Y.Doc): DocMeta[] {
	return readDocs(doc).filter((meta) => !meta.owner);
}

export function getDoc(doc: Y.Doc, id: string): DocMeta | null {
	const parsed = DocMeta.safeParse(docsMap(doc).get(id));
	return parsed.success ? parsed.data : null;
}

/** How long an untitled doc waits for someone to pick a name before it takes the first suggestion. */
export const AUTO_NAME_MS = 5 * 60 * 1000;

/** Adds a doc at the end of the list. Without a title it is "Untitled" and names itself (see `DocMeta`). */
export function addDoc(doc: Y.Doc, input: { id?: string; title?: string; by?: string; byId?: string; sheet?: string; position?: number; owner?: string } = {}, origin?: unknown): DocMeta {
	const title = input.title?.trim() ?? "";
	const last = readDocs(doc).at(-1);
	const meta = DocMeta.parse({
		id: input.id ?? newId("doc"),
		title,
		naming: title ? "named" : "untitled",
		by: input.by,
		byId: input.byId,
		sheet: input.sheet,
		createdAt: new Date().toISOString(),
		position: input.position ?? (last ? last.position + 1 : 0),
		owner: input.owner,
	});
	doc.transact(() => docsMap(doc).set(meta.id, meta), origin);
	return meta;
}

function patchDoc(doc: Y.Doc, id: string, patch: Partial<DocMeta>, origin?: unknown): DocMeta | null {
	const current = getDoc(doc, id);
	if (!current) return null;
	const next = DocMeta.safeParse({ ...current, ...patch, id });
	if (!next.success) return null;
	doc.transact(() => docsMap(doc).set(id, next.data), origin);
	return next.data;
}

/** Names a doc. A name someone gave is final: suggestions and the automatic name go. */
export function renameDoc(doc: Y.Doc, id: string, title: string, origin?: unknown): DocMeta | null {
	const name = title.trim().slice(0, 200);
	if (!name) return null;
	return patchDoc(doc, id, { title: name, naming: "named", suggestions: undefined, autoNameAt: undefined }, origin);
}

/** Suggested names for an untitled doc; the first is applied at `autoNameAt` if nobody picks one. */
export function suggestDocNames(doc: Y.Doc, id: string, suggestions: string[], now = Date.now(), origin?: unknown): DocMeta | null {
	const current = getDoc(doc, id);
	if (!current || current.naming === "named") return current;
	const names = [...new Set(suggestions.map((s) => s.replace(/\s+/g, " ").trim().slice(0, 80)).filter(Boolean))].slice(0, 3);
	if (!names.length) return current;
	return patchDoc(doc, id, { naming: "suggested", suggestions: names, autoNameAt: current.autoNameAt ?? new Date(now + AUTO_NAME_MS).toISOString() }, origin);
}

/** Applies the first suggestion to a doc whose `autoNameAt` has passed. Returns the doc when it was named. */
export function autoNameDoc(doc: Y.Doc, id: string, now = Date.now(), origin?: unknown): DocMeta | null {
	const current = getDoc(doc, id);
	if (!current || current.naming !== "suggested" || !current.suggestions?.[0] || !current.autoNameAt || Date.parse(current.autoNameAt) > now) return null;
	return renameDoc(doc, id, current.suggestions[0], origin);
}

/** Puts the docs in this order; docs not named keep their order after them. */
export function reorderDocs(doc: Y.Doc, ids: readonly string[], origin?: unknown): void {
	const all = readDocs(doc);
	const order = [...ids.filter((id) => all.some((d) => d.id === id)), ...all.map((d) => d.id).filter((id) => !ids.includes(id))];
	doc.transact(() => {
		order.forEach((id, position) => {
			const meta = all.find((d) => d.id === id)!;
			if (meta.position !== position) docsMap(doc).set(id, { ...meta, position });
		});
	}, origin);
}

/** Archives a doc (it leaves the board's list of docs, its page kept) or brings it back. */
export function archiveDoc(doc: Y.Doc, id: string, archived: boolean, origin?: unknown): DocMeta | null {
	return patchDoc(doc, id, archived ? { archived: true } : { archived: undefined, movedTo: undefined }, origin);
}

/** Archives a doc that was made again elsewhere (research moved to the org), saying where it went. */
export function archiveMovedDoc(doc: Y.Doc, id: string, movedTo: { id: string; projectId: string }, origin?: unknown): DocMeta | null {
	return patchDoc(doc, id, { archived: true, movedTo }, origin);
}

/** How agents' edits to the doc land: ask first, apply directly, or (null) as the workspace says. */
export function setDocAgentEdits(doc: Y.Doc, id: string, mode: "ask" | "direct" | null, origin?: unknown): DocMeta | null {
	return patchDoc(doc, id, { agentEdits: mode ?? undefined }, origin);
}

/** Deletes a doc and its page. The blocks it placed stay in the library. */
export function deleteDoc(doc: Y.Doc, id: string, origin?: unknown): boolean {
	if (!docsMap(doc).has(id)) return false;
	doc.transact(() => {
		docsMap(doc).delete(id);
		const page = pageFragment(doc, id);
		if (page.length) page.delete(0, page.length);
	}, origin);
	return true;
}

/** An embed of one block, as the page holds it (a `reference` node of kind `block`). */
export function embedElement(block: Block): Y.XmlElement {
	const el = new Y.XmlElement("reference");
	el.setAttribute("kind", "block");
	el.setAttribute("target", block.id);
	el.setAttribute("title", blockTitle(block));
	return el;
}

const isEmbed = (node: Y.XmlElement | Y.XmlText | Y.XmlHook): node is Y.XmlElement => node instanceof Y.XmlElement && node.nodeName === "reference" && node.getAttribute("kind") === "block";
const textOf = (node: Y.XmlElement | Y.XmlText | Y.XmlHook): string =>
	node instanceof Y.XmlText ? node.toString().replace(/<[^>]*>/g, "") : node instanceof Y.XmlElement ? node.toArray().map(textOf).join("") : "";

/** Where to place: a top-level index, after the section a heading starts (before the next heading of its level or higher), or the end. */
export type PlaceAt = number | { afterHeading: string } | "end";

function indexFor(page: Y.XmlFragment, at: PlaceAt): number {
	if (typeof at === "number") return Math.max(0, Math.min(page.length, at));
	if (at === "end") return page.length;
	const nodes = page.toArray();
	const want = at.afterHeading.trim().toLowerCase();
	const start = nodes.findIndex((n) => n instanceof Y.XmlElement && n.nodeName === "heading" && textOf(n).trim().toLowerCase() === want);
	if (start < 0) return page.length;
	const level = Number((nodes[start] as Y.XmlElement).getAttribute("level")) || 1;
	const next = nodes.findIndex((n, i) => i > start && n instanceof Y.XmlElement && n.nodeName === "heading" && (Number(n.getAttribute("level")) || 1) <= level);
	return next < 0 ? page.length : next;
}

/**
 * Places blocks in a doc: one block as an embed, several as one Cards block of them. Blocks that are not in the
 * library are skipped. Returns the ids placed.
 */
export function placeInDoc(doc: Y.Doc, docId: string, blockIds: readonly string[], at: PlaceAt = "end", origin?: unknown): string[] {
	if (!getDoc(doc, docId)) return [];
	const blocks = [...new Set(blockIds)].map((id) => getBlock(doc, id)).filter((b): b is Block => b !== null);
	if (!blocks.length) return [];
	const page = pageFragment(doc, docId);
	doc.transact(() => {
		const index = indexFor(page, at);
		if (blocks.length === 1) page.insert(index, [embedElement(blocks[0]!)]);
		else {
			const cards = new Y.XmlElement("cards");
			page.insert(index, [cards]);
			cards.insert(0, blocks.map(embedElement));
		}
	}, origin);
	return blocks.map((b) => b.id);
}

/** A doc of the board by its id, else by its title (the newest of that title, ignoring case and archived docs last). */
export function findDoc(doc: Y.Doc, idOrTitle: string): DocMeta | null {
	const docs = readDocs(doc);
	const want = idOrTitle.trim();
	const byId = docs.find((meta) => meta.id === want);
	if (byId) return byId;
	const named = docs.filter((meta) => meta.title.trim().toLowerCase() === want.toLowerCase());
	return named.find((meta) => !meta.archived) ?? named[0] ?? null;
}

/** Every block id a page places, in order, cards included. */
export function pageBlockIds(page: Y.XmlFragment): string[] {
	const out: string[] = [];
	const walk = (node: Y.XmlElement | Y.XmlText | Y.XmlHook) => {
		if (isEmbed(node)) {
			const target = node.getAttribute("target");
			if (typeof target === "string" && !out.includes(target)) out.push(target);
		} else if (node instanceof Y.XmlElement) node.toArray().forEach(walk);
	};
	page.toArray().forEach(walk);
	return out;
}

/** A reference a page holds, as a card or as a chip in its text. */
type PageRef = { kind: string; target: string };

/** The blocks references stand for, in order, each once: a block by its id, a repository by its repository block (by the slug). */
function refBlockIds(doc: Y.Doc, refs: readonly PageRef[]): string[] {
	const repos = refs.some((ref) => ref.kind === "repo") ? readBlocks(doc).filter((b): b is Extract<Block, { type: "repo" }> => b.type === "repo") : [];
	const out: string[] = [];
	for (const { kind, target } of refs) {
		const id = kind === "block" ? (getBlock(doc, target) ? target : null) : kind === "repo" ? ((repos.find((b) => b.slug === target && !b.archived) ?? repos.find((b) => b.slug === target))?.id ?? null) : null;
		if (id && !out.includes(id)) out.push(id);
	}
	return out;
}

/**
 * Every block a page refers to, in order, each once: what it places (embeds and cards), the blocks it mentions in its
 * text, and the repository block of each repository it names. What a doc brings as context, where `pageBlockIds` is
 * only what it places.
 */
export function pageReferenceIds(doc: Y.Doc, docId: string): string[] {
	const refs: PageRef[] = [];
	const walk = (node: Y.XmlElement | Y.XmlText | Y.XmlHook) => {
		if (!(node instanceof Y.XmlElement)) return;
		if (node.nodeName === "reference" || node.nodeName === "mention") {
			const kind = node.getAttribute("kind");
			const target = node.getAttribute("target");
			if (typeof kind === "string" && typeof target === "string") refs.push({ kind, target });
		} else node.toArray().forEach(walk);
	};
	pageFragment(doc, docId).toArray().forEach(walk);
	return refBlockIds(doc, refs);
}

/** The same for a page's Markdown (or a part of it): the blocks and repositories its `[[block:…]]` and `[[repo:…]]` references name. */
export function markdownReferenceIds(doc: Y.Doc, markdown: string): string[] {
	return refBlockIds(doc, [...markdown.matchAll(/\[\[(block|repo):([A-Za-z0-9._-]{1,64})\]\]/g)].map((m) => ({ kind: m[1]!, target: m[2]! })));
}

/** The docs that place a block, in side-nav order. */
export function placedIn(doc: Y.Doc, blockId: string): DocMeta[] {
	return readDocs(doc).filter((meta) => pageBlockIds(pageFragment(doc, meta.id)).includes(blockId));
}

/**
 * Files blocks: into `folder` of the Files tree (null: the kind's own group, no folder), and out of Uploads. Ids do
 * not change, so every doc and chat that uses them keeps working. Returns the ids filed.
 */
export function fileBlocks(doc: Y.Doc, blockIds: readonly string[], folder: string | null, origin?: unknown): string[] {
	if (folder !== null && !FolderPath.safeParse(folder).success) return [];
	const done: string[] = [];
	doc.transact(() => {
		for (const id of blockIds) {
			const block = getBlock(doc, id);
			if (!block) continue;
			const { folder: _old, ...rest } = block;
			blocksMap(doc).set(id, (folder ? { ...rest, folder, filed: true } : { ...rest, filed: true }) as Block);
			done.push(id);
		}
	}, origin);
	return done;
}

/** The folders of a board's Files tree, each with how many blocks are in it (folders above them listed too). */
export function folderCounts(blocks: readonly Block[]): { folder: string; count: number }[] {
	const counts = new Map<string, number>();
	for (const block of blocks) {
		if (!block.folder || block.archived) continue;
		const parts = block.folder.split("/");
		for (let i = 1; i <= parts.length; i++) {
			const path = parts.slice(0, i).join("/");
			counts.set(path, (counts.get(path) ?? 0) + (i === parts.length ? 1 : 0));
		}
	}
	return [...counts.entries()].map(([folder, count]) => ({ folder, count })).sort((a, b) => a.folder.localeCompare(b.folder));
}

/** Blocks still in Uploads, newest first. */
export function uploadsOf(doc: Y.Doc): Block[] {
	return readBlocks(doc)
		.filter((b) => b.filed === false && !b.archived)
		.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
}

/** Lowercase words joined by dashes: a doc's file name (`docs/<id prefix>-<slug>.md`) and a folder name the agent makes. */
export function docFileSlug(title: string, fallback = "untitled"): string {
	return slugify(foldAccents(title), 60) || fallback;
}

/** The start of a doc's file name: the first 8 characters of its id, which no rename changes. */
export const docFilePrefix = (id: string): string => id.replace(/^doc_/, "").slice(0, 8);

/**
 * A file name per doc, unique on the board: its id's prefix, then the slug of its title (`hhfs2a83-launch-plan`), so a
 * file still names its doc after a rename, and a new "Untitled" doc never takes the name another had. Two docs whose
 * ids start alike get `-2`, `-3`.
 */
export function docSlugs(docs: readonly DocMeta[]): Map<string, string> {
	const out = new Map<string, string>();
	const used = new Set<string>();
	for (const meta of docs) {
		const base = `${docFilePrefix(meta.id)}-${docFileSlug(meta.title || "untitled")}`;
		let slug = base;
		for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;
		used.add(slug);
		out.set(meta.id, slug);
	}
	return out;
}

/**
 * Layout v2: the bundle folder per doc (`.yard/docs/launch-plan.ydoc`), the slug of its title, `-2`, `-3` on a clash.
 * A doc that has one already (`known`) keeps it, so a rename never moves its folder.
 */
export function docBundles(docs: readonly DocMeta[], known: ReadonlyMap<string, string> = new Map()): Map<string, string> {
	const out = new Map<string, string>();
	const used = new Set<string>();
	for (const meta of docs) {
		const bundle = known.get(meta.id);
		if (!bundle || used.has(bundle)) continue;
		out.set(meta.id, bundle);
		used.add(bundle);
	}
	for (const meta of docs) {
		if (out.has(meta.id)) continue;
		const base = docFileSlug(meta.title || "untitled");
		let bundle = bundlePathOf("doc", base);
		for (let n = 2; used.has(bundle); n++) bundle = bundlePathOf("doc", `${base}-${n}`);
		used.add(bundle);
		out.set(meta.id, bundle);
	}
	return out;
}

/** The file each doc is kept in: `docs/<prefix>-<slug>.md` on layout v1, its bundle's `index.md` on v2. */
export function docFilePaths(docs: readonly DocMeta[], layout: 1 | 2, known?: ReadonlyMap<string, string>): Map<string, string> {
	if (layout === 2) return new Map([...docBundles(docs, known)].map(([id, bundle]) => [id, `${bundle}/index.md`]));
	return new Map([...docSlugs(docs)].map(([id, slug]) => [id, `docs/${slug}.md`]));
}
