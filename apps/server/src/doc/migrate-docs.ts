/**
 * The one-time move of canvases to docs (`settings.docsVersion = 1`): the workspace's first canvas becomes the doc
 * "Main" of its own document (from before boards went, each board's tabs became its docs). Each tab becomes a doc
 * named after it; its blocks go into the library (the first tab's document, which holds them already) as filed. On the doc's page, each group becomes a heading followed by a Cards block of its members (a group
 * in a group: a smaller heading), and the loose blocks are listed in reading order, top to bottom, then left to
 * right. A tab with nothing on it makes no doc. Connectors stay in the `edges` map, out of the docs. The other tabs' documents are left as they were, as a
 * fallback.
 */
import { addDoc, Block, blocksMap, embedElement, getBlock, noteFragmentName, pageFragment, readBlocks, readDocs, readSettings, settingsMap, type DocMeta } from "@yard/shared/canvas";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import * as Y from "yjs";

export const DOCS_VERSION = 1;

export interface TabSource {
	/** The tab's sheet id; null for the workspace's own document. */
	sheet: string | null;
	title: string;
	/** The tab's document. For the first tab, the document that keeps the docs itself. */
	doc: Y.Doc;
	/** The tab's collaborative document id (`ws:…` or `sheet:…:…`), to resolve blocks shown from another tab. */
	docId: string;
}

/** Not part of a doc: a project frame, a placeholder, a chat log. */
const skipped = (block: Block): boolean => block.type === "container" || block.type === "setup" || block.type === "chatlog" || !!block.archived;
const reading = (a: Block, b: Block) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id);

function heading(level: number, title: string): Y.XmlElement {
	const el = new Y.XmlElement("heading");
	el.setAttribute("level", level as unknown as string);
	el.insert(0, [new Y.XmlText(title)]);
	return el;
}

/** Whether the document was moved to docs already. */
export const isMigrated = (home: Y.Doc): boolean => (readSettings(home).docsVersion ?? 0) >= DOCS_VERSION;

/**
 * Moves tabs into docs, once. `tabs` are in order, the first being the document that keeps the docs. Returns the
 * docs made, or [] when it was moved before.
 */
export function migrateTabsToDocs(home: Y.Doc, tabs: readonly TabSource[], origin: unknown = "migrate"): DocMeta[] {
	if (isMigrated(home)) return [];
	const made: DocMeta[] = [];
	// A block shown on one tab from another (a mirror) is placed as the block it shows, when that tab is one of these.
	const byDocId = new Map(tabs.map((t) => [t.docId, t]));
	home.transact(() => {
		const position = (readDocs(home).at(-1)?.position ?? -1) + 1;
		tabs.forEach((tab) => {
			const own = tab.doc === home;
			const all = readBlocks(tab.doc).filter((b) => !skipped(b));
			// Blocks of another tab join the library, out of any group: groups are headings on the page now.
			if (!own) {
				for (const block of all) {
					if (block.type === "mirror" || block.type === "context" || getBlock(home, block.id)) continue;
					const { parent: _parent, ...rest } = block;
					const copy = Block.safeParse({ ...rest, ...(block.type === "note" || block.type === "spec" ? { file: undefined } : {}), filed: true });
					if (!copy.success) continue;
					blocksMap(home).set(block.id, copy.data);
					if (block.type === "note" || block.type === "spec") applyMarkdownToFragment(home.getXmlFragment(noteFragmentName(block.id)), fragmentToMarkdown(tab.doc.getXmlFragment(noteFragmentName(block.id))), origin);
				}
			}
			const resolve = (block: Block): Block | null => {
				if (block.type !== "mirror") return block.type === "context" ? null : getBlock(home, block.id);
				if (block.hidden) return null;
				const source = byDocId.get(block.source.doc);
				return source ? getBlock(home, block.source.block) : null;
			};
			const children = new Map<string, Block[]>();
			const top: Block[] = [];
			const ids = new Set(all.map((b) => b.id));
			for (const block of all) {
				if (block.parent && ids.has(block.parent) && block.parent !== block.id) children.set(block.parent, [...(children.get(block.parent) ?? []), block]);
				else top.push(block);
			}
			const nodes: Y.XmlElement[] = [];
			let loose: Block[] = [];
			const flush = () => {
				if (loose.length === 1) nodes.push(embedElement(loose[0]!));
				else if (loose.length > 1) nodes.push(cards(loose));
				loose = [];
			};
			const group = (g: Block, level: number, seen: Set<string>) => {
				nodes.push(heading(level, "title" in g && typeof g.title === "string" && g.title ? g.title : "Group"));
				const members = (children.get(g.id) ?? []).filter((b) => !seen.has(b.id)).sort(reading);
				const plain = members.flatMap((b) => (b.type === "context" ? [] : [resolve(b)].filter((x): x is Block => x !== null)));
				if (plain.length) nodes.push(cards(plain));
				for (const inner of members.filter((b) => b.type === "context")) group(inner, Math.min(level + 1, 4), new Set(seen).add(g.id));
			};
			for (const block of top.sort(reading)) {
				if (block.type === "context") {
					flush();
					group(block, 2, new Set([block.id]));
					continue;
				}
				const placed = resolve(block);
				if (placed) loose.push(placed);
			}
			flush();
			// A tab with nothing on it becomes no doc: a new workspace may have none.
			if (!nodes.length) return;
			const meta = addDoc(home, { title: tab.title || "Untitled", sheet: tab.sheet ?? undefined, position: position + made.length }, origin);
			made.push(meta);
			pageFragment(home, meta.id).insert(0, nodes);
		});
		settingsMap(home).set("docsVersion", DOCS_VERSION);
	}, origin);
	return made;
}

function cards(blocks: readonly Block[]): Y.XmlElement {
	const el = new Y.XmlElement("cards");
	el.insert(0, blocks.map(embedElement));
	return el;
}
