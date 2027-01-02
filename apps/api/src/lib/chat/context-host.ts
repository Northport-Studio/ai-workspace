/**
 * The resolver's host on the API: what a kind's parts read, from the workspace's documents (one per sheet, or a
 * project's own), limited to what the person asking may open. A sheet is read once per request into a snapshot;
 * `open` returns null for a sheet the person may not open, which the resolver tells as "no access".
 */
import { archivedIds, type Block, docFilePaths, type Edge, hasNoteText, noteFragmentName, pageFragment, parseDocId, readBlocks, readDocs, readEdges, specLinks } from "@yard/shared/canvas";
import { fragmentToMarkdown } from "@yard/shared/doc";
import { contextual, entityKey, referencesOfMarkdown, setKindParts, titleOfBlock, type EntityRef, type HostDoc, type KindHost, type KindKey, type PathLookup } from "@yard/shared/entity";
import type { ContextManifestEntry } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import type * as Y from "yjs";
import type { Db } from "../../db/client.ts";
import type { DocRooms } from "../../ws/doc-rooms.ts";
import { canvasSheet } from "../../db/schema/index.ts";
import type { LinkRegistry } from "../link-registry.ts";
import { DOC_LAYOUT_V1, type DocLayout, docLayoutOf } from "../make-doc.ts";
import { entityContextFile } from "../entities/store.ts";
import { sheetPlace } from "../sheets.ts";
import { attachedTo, taskContextFile } from "../task-context.ts";
import { docSections } from "./context.ts";

/** One document as the resolver reads it: its blocks, connectors, note texts and docs. */
export interface SheetSnapshot {
	/** The sheet; null for the workspace's own document, and for a project's. */
	sheetId: string | null;
	/** Where its files are, from the root the agent reads from: "" or `sheets/<id>/`. */
	prefix: string;
	name: string;
	blocks: Map<string, Block>;
	edges: Edge[];
	/** A spec block's links to its context are stored as connector rows; only Write spec on that block reads them. */
	specLinkRows: Edge[];
	/** The Markdown of every block that has text (a note, a spec). */
	notes: Map<string, string>;
	/** `file`: from where the sheet's files are (`prefix`). */
	docs: Map<string, { title: string; file: string; markdown: string }>;
	/** Archived blocks and what is inside an archived group. */
	archived: Set<string>;
}

/** Reads a document into a snapshot. Pure: a test hands it a `Y.Doc` of its own. */
export function snapshotOf(doc: Y.Doc, place: { sheetId: string | null; prefix: string; name: string }, docsAt: DocLayout = DOC_LAYOUT_V1): SheetSnapshot {
	const all = readBlocks(doc);
	const notes = new Map<string, string>();
	for (const block of all) if (hasNoteText(block)) notes.set(block.id, fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(block.id))));
	const metas = readDocs(doc);
	const files = docFilePaths(metas, docsAt.layout, docsAt.bundles);
	const docs = new Map(metas.map((meta) => [meta.id, { title: meta.title || "Untitled", file: files.get(meta.id)!, markdown: fragmentToMarkdown(pageFragment(doc, meta.id)) }]));
	return { ...place, blocks: new Map(all.map((b) => [b.id, b])), edges: [], specLinkRows: readEdges(doc), notes, docs, archived: archivedIds(all) };
}

export interface DocsHostOptions {
	/** The sheet a ref without a sheet is read from: the one the message was sent from, or a project's document (null). */
	home: string | null;
	/** The sheets that keep docs, in the order a doc is looked for when its ref names none. */
	docSheets?: (string | null)[];
	repos?: { repoId: string; slug: string }[];
	/** Blocks left out of this request (pins the person took out): not followed into, even inside a group. */
	excluded?: ReadonlySet<string>;
	/** In a project: what it was given (`container.context`), where a doc copied into it is found (its file is all it has of it). */
	copies?: readonly ContextManifestEntry[];
	/** The file of a thing that has none of its own (a stat, a monitor), written where the plan is read. */
	generate?: (ref: EntityRef, block: Block | null) => Promise<{ path: string; text: string } | null> | { path: string; text: string } | null;
	/** The workspace's rows, as this person reads them: a task's text and what is attached to a thing (`entity_link`). */
	rows?: { db: Db; workspaceId: string; userId: string; chatId?: string };
}

/** The kinds that have no file of their own: the host writes one for each, from the database (`DocsHostOptions.generate`). */
const GENERATED_KINDS: KindKey[] = ["conversation", "monitor", "stat", "task", "block:flow", "block:cron", "block:insight", "block:environment", "block:stat"];
for (const kind of GENERATED_KINDS) setKindParts(kind, { generate: (ref, host) => (host instanceof DocsHost ? host.generate(ref) : null) });

/**
 * The host over the workspace's documents as one person may open them (`sheetPlace` decides), read through the
 * runner's rooms: what a chat turn, a new project and a link into one resolve their context with.
 */
export function workspaceHost(deps: { db: Db; rooms: DocRooms; links: LinkRegistry }, at: { runnerId: string; userId: string; workspaceId: string }, options: DocsHostOptions): DocsHost {
	return new DocsHost(async (sheetId) => {
		const place = await sheetPlace(deps.db, at.userId, at.workspaceId, sheetId);
		if (!place) return null;
		const docsAt = place.sheetId ? DOC_LAYOUT_V1 : await docLayoutOf(deps, at);
		return deps.rooms.read(place.docId, at.runnerId, (doc) => snapshotOf(doc, { sheetId: place.sheetId, prefix: place.prefix, name: place.name }, docsAt));
	}, { ...options, rows: options.rows ?? { db: deps.db, workspaceId: at.workspaceId, userId: at.userId } });
}

/** The kind host over documents that `open` reads (and caches): the engine's over the runner, a test's over `Y.Doc`s. */
export class DocsHost implements KindHost {
	readonly #open: (sheetId: string | null) => Promise<SheetSnapshot | null> | SheetSnapshot | null;
	readonly #cache = new Map<string, Promise<SheetSnapshot | null>>();
	readonly #options: DocsHostOptions;

	constructor(open: (sheetId: string | null) => Promise<SheetSnapshot | null> | SheetSnapshot | null, options: DocsHostOptions) {
		this.#open = open;
		this.#options = options;
	}

	/** A sheet's snapshot, read once; null when it is gone or not the person's to open. */
	sheet(sheetId: string | null | undefined): Promise<SheetSnapshot | null> {
		const id = sheetId === undefined ? this.#options.home : sheetId;
		const key = id ?? "";
		let hit = this.#cache.get(key);
		if (!hit) {
			hit = Promise.resolve(this.#open(id)).catch(() => null);
			this.#cache.set(key, hit);
		}
		return hit;
	}

	#here(snap: SheetSnapshot, id: string): EntityRef | null {
		const block = snap.blocks.get(id);
		return block ? { kind: "block", id, blockType: block.type, scope: { sheetId: snap.sheetId } } : null;
	}

	async canOpen(sheetId: string | null): Promise<boolean> {
		return (await this.sheet(sheetId)) !== null;
	}

	async block(ref: EntityRef): Promise<Block | null> {
		const snap = await this.sheet(ref.scope?.sheetId);
		const block = snap?.blocks.get(ref.id);
		if (!snap || !block) return null;
		// Inside an archived group, a block is archived too: the resolver leaves it out by `contextual`.
		return snap.archived.has(block.id) && !block.archived ? ({ ...block, archived: { at: "" } } as Block) : block;
	}

	async title(ref: EntityRef, block: Block | null): Promise<string | null> {
		if (ref.kind === "doc") return (await this.doc(ref))?.title ?? null;
		if (ref.kind === "canvas" || ref.kind === "research") return (await this.sheet(ref.id))?.name || null;
		if (!block) return null;
		const snap = await this.sheet(ref.scope?.sheetId);
		return titleOfBlock(block, snap?.notes.get(block.id) ?? null);
	}

	async noteReferences(ref: EntityRef): Promise<EntityRef[]> {
		const snap = await this.sheet(ref.scope?.sheetId);
		const text = snap?.notes.get(ref.id);
		return snap && text ? referencesOfMarkdown(text, { sheetId: snap.sheetId, repoIdOfSlug: (slug) => this.#repoIdOf(slug) }) : [];
	}

	async members(ref: EntityRef): Promise<EntityRef[]> {
		const snap = await this.sheet(ref.scope?.sheetId);
		if (!snap) return [];
		const out: EntityRef[] = [];
		for (const block of snap.blocks.values()) if (block.parent === ref.id && !this.#options.excluded?.has(block.id)) out.push(this.#here(snap, block.id)!);
		return out;
	}

	async specLinks(ref: EntityRef): Promise<EntityRef[]> {
		const snap = await this.sheet(ref.scope?.sheetId);
		if (!snap) return [];
		return specLinks(snap.edges, ref.id).flatMap((id) => this.#here(snap, id) ?? []);
	}

	async mirrorSource(ref: EntityRef): Promise<EntityRef | null> {
		const mirror = await this.block(ref);
		if (mirror?.type !== "mirror" || mirror.hidden) return null;
		const where = parseDocId(mirror.source.doc);
		if (!where || where.container) return null;
		const snap = await this.sheet(where.sheet);
		const source = snap?.blocks.get(mirror.source.block);
		// A mirror of a mirror is not followed: what is shown is always an original.
		if (!snap || !source || source.type === "mirror") return null;
		return { ...this.#here(snap, source.id)!, ...(ref.label ? { label: ref.label } : {}) };
	}

	async doc(ref: EntityRef): Promise<HostDoc | null> {
		const sheets = ref.scope?.sheetId !== undefined ? [ref.scope.sheetId] : (this.#options.docSheets ?? [this.#options.home]);
		for (const sheetId of sheets) {
			const snap = await this.sheet(sheetId);
			const doc = snap?.docs.get(ref.id);
			if (!snap || !doc) continue;
			const body = ref.parts?.length ? docSections(doc.markdown, ref.parts) : doc.markdown;
			return { title: doc.title, path: `${snap.prefix}${doc.file}`, references: referencesOfMarkdown(body, { sheetId: snap.sheetId, repoIdOfSlug: (slug) => this.#repoIdOf(slug) }) };
		}
		// A doc copied into a project: its file is there; what it references came along beside it.
		const copy = this.#options.copies?.find((entry) => entry.key.split("@")[0] === `doc:${ref.id}` && entry.files.length);
		return copy ? { title: copy.title, path: copy.files[0]!, references: [] } : null;
	}

	async sheetBlocks(ref: EntityRef): Promise<EntityRef[]> {
		const snap = await this.sheet(ref.id);
		if (!snap) return [];
		return [...snap.blocks.values()].filter((b) => !b.parent && contextual(b) && !snap.archived.has(b.id)).map((b) => this.#here(snap, b.id)!);
	}

	async entity(ref: EntityRef): Promise<{ path: string; text: string } | null> {
		const rows = this.#options.rows;
		return rows ? entityContextFile(rows.db, rows.workspaceId, entityKey(ref), { userId: rows.userId }, rows.chatId) : null;
	}

	async generate(ref: EntityRef): Promise<{ path: string; text: string } | null> {
		const rows = this.#options.rows;
		if (ref.kind === "task") return rows ? taskContextFile(rows.db, rows.workspaceId, ref.id) : null;
		if (!this.#options.generate) return null;
		const block = ref.kind === "block" ? await this.block(ref) : null;
		return (await this.#options.generate(ref, block)) ?? null;
	}

	/**
	 * What a path given as context is, from the documents read here: a docs file of a sheet that keeps docs, a
	 * prototype's folder on the home sheet or one of those, a repository's directory.
	 */
	async lookup(): Promise<PathLookup> {
		const sheets = [...new Set([this.#options.home, ...(this.#options.docSheets ?? [])])];
		const snaps = (await Promise.all(sheets.map((id) => this.sheet(id)))).filter((s): s is SheetSnapshot => !!s);
		return {
			docOfFile: (sheetId, file) => [...(snaps.find((s) => s.sheetId === sheetId)?.docs ?? new Map()).entries()].find(([, d]) => d.file === file)?.[0],
			fileOfDoc: (sheetId, docId) => snaps.find((s) => s.sheetId === sheetId)?.docs.get(docId)?.file,
			prototypeOfDir: (dir) => {
				for (const snap of snaps) for (const b of snap.blocks.values()) if (b.type === "prototype" && b.dir === dir) return { id: b.id, sheetId: snap.sheetId };
				return undefined;
			},
			dirOfPrototype: (id, sheetId) => {
				const block = snaps.find((s) => s.sheetId === sheetId)?.blocks.get(id);
				return block?.type === "prototype" ? block.dir || undefined : undefined;
			},
			repoIdOfSlug: (slug) => this.#repoIdOf(slug),
			repoSlug: (repoId) => this.repoSlug(repoId),
		};
	}

	/**
	 * What is attached to a thing (only `attached` links). A link names a block by its id alone: it is looked for on
	 * the home sheet, the sheets that keep docs, then every other sheet the person may open.
	 */
	async attached(ref: EntityRef): Promise<EntityRef[]> {
		const rows = this.#options.rows;
		if (!rows) return [];
		const out: EntityRef[] = [];
		let sheets: (string | null)[] | null = null;
		for (const thing of await attachedTo(rows.db, rows, entityKey(ref))) {
			if (thing.kind !== "block" || thing.scope?.sheetId !== undefined) {
				out.push(thing);
				continue;
			}
			sheets ??= [...new Set([this.#options.home, ...(this.#options.docSheets ?? []), null, ...(await rows.db.select({ id: canvasSheet.id }).from(canvasSheet).where(eq(canvasSheet.workspaceId, rows.workspaceId))).map((s) => s.id)])];
			let found: EntityRef | null = null;
			for (const sheetId of sheets) {
				const snap = await this.sheet(sheetId);
				if (snap?.blocks.has(thing.id)) {
					found = this.#here(snap, thing.id);
					break;
				}
			}
			// Not on a sheet the person may open: the resolver tells it as missing.
			out.push(found ?? thing);
		}
		return out;
	}

	repoSlug(repoId: string): string | undefined {
		return this.#options.repos?.find((r) => r.repoId === repoId)?.slug;
	}

	#repoIdOf(slug: string): string | undefined {
		return this.#options.repos?.find((r) => r.slug === slug)?.repoId;
	}
}
