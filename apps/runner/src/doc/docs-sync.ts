import { existsSync } from "node:fs";
import { join } from "node:path";
import { addDoc, type Block, docsMap, getDoc, embedTitles, labelEmbeds, pageFragment, readBlocks, readDocs, renameDoc, updateBlock } from "@yard/shared/canvas";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import { merge3, resolveHunks } from "@yard/shared/merge";
import { safeCopy, safeList, safeMkdir, safeRead, safeReadText, safeRemove } from "../fs/safe.ts";
import { log } from "../log.ts";
import { type CanvasDoc, type DocStoreDeps, filesDir, hash } from "./canvas-doc.ts";
import { layoutVersion } from "../fs/layout.ts";
import { bundleOfDocFile, DOC_BUNDLES_DIR, DOC_PAGE, DOCS_DIR, DOCS_INDEX, docFiles, docFileText, type DocIndexEntry, docMetaFile, docMetaText, docOfFile, formerFiles, parseDocIndex, readDocFile, readDocMeta } from "./docs-files.ts";

/** How the store writes a file of a canvas (see `DocStore.write` and `DocStore.put`). */
export interface DocWriter {
	/** Writes a text file when it differs from what was last written, and remembers it. */
	write(entry: CanvasDoc, relPath: string, content: string): boolean;
	/** Writes a file for the workspace user. */
	put(entry: CanvasDoc, relPath: string, content: string | Uint8Array): boolean;
}

/**
 * A document's docs as their files say (`.yard/docs.json` and `docs/<id prefix>-<slug>.md`), when the index is there: the files
 * win, as block metadata does. A document without the index keeps what it holds.
 */
export function reconcileDocs(entry: CanvasDoc, origin: string): void {
	const { doc, dir } = entry;
	const indexText = safeReadText(dir, DOCS_INDEX);
	const index = parseDocIndex(indexText);
	if (!index) return;
	doc.transact(() => {
		const map = docsMap(doc);
		for (const id of [...map.keys()]) if (!index.some((e) => e.id === id)) map.delete(id);
		for (const { file: _file, formerFiles: _former, ...meta } of index) if (JSON.stringify(map.get(meta.id)) !== JSON.stringify(meta)) map.set(meta.id, meta);
	}, origin);
	entry.metas.set(DOCS_INDEX, indexText!);
	for (const { id, file } of index) {
		const text = safeReadText(dir, file);
		if (text === null) continue;
		entry.files.set(file, hash(text));
		entry.texts.set(file, text);
		const page = pageFragment(doc, id);
		const body = readDocFile(text).page;
		if (fragmentToMarkdown(page) !== body) applyMarkdownToFragment(page, body, origin);
	}
}

/** Writes a document's docs out: one Markdown file per doc and the index. Returns what changed, in words. */
export function materializeDocs(io: DocWriter, entry: CanvasDoc): string[] {
	const { doc } = entry;
	// A doc's file an agent edited since the last look is read first: an edit of the document that arrives meanwhile
	// (a canvas or a block placed in the doc) is written out over the file, and would otherwise undo that edit.
	if (!entry.ref.container) pollDocs(entry);
	const docs = readDocs(doc);
	const changes: string[] = [];
	const before = parseDocIndex(entry.metas.get(DOCS_INDEX) ?? null) ?? [];
	// Layout v2: a doc is a bundle whose name stays across renames; its `.meta/meta.json` says which doc it is.
	const files = docFiles(docs, layoutVersion(entry.dir), before);
	const titles = embedTitles(doc);
	if (!docs.length && !before.length) return changes;
	for (const meta of docs) {
		const file = files.get(meta.id)!;
		const text = docFileText(meta, labelEmbeds(fragmentToMarkdown(pageFragment(doc, meta.id)), titles));
		if (io.write(entry, file, text) && before.some((e) => e.id === meta.id)) changes.push(`Edited the doc ${meta.title || "Untitled"}`);
		const metaFile = docMetaFile(file);
		if (metaFile) io.write(entry, metaFile, docMetaText(meta));
	}
	// A doc that went, or was renamed to another file: its old file goes. A renamed doc's old text is kept, as the base
	// to merge against when an agent still writes to that path (see `pollDocs`).
	const taken = new Set(files.values());
	for (const old of before) {
		if (files.get(old.id) === old.file) continue;
		if (!taken.has(old.file)) {
			safeRemove(entry.dir, old.file);
			// A deleted doc's bundle loses its page and its meta; anything else in it (its assets) stays.
			const metaFile = docMetaFile(old.file);
			if (metaFile && !files.has(old.id)) {
				safeRemove(entry.dir, metaFile);
				entry.files.delete(metaFile);
			}
		}
		entry.files.delete(old.file);
		if (!files.has(old.id)) {
			entry.texts.delete(old.file);
			changes.push(`Deleted the doc ${old.title || "Untitled"}`);
		}
	}
	for (const meta of docs) if (!before.some((e) => e.id === meta.id)) changes.push(`Added the doc ${meta.title || "Untitled"}`);
	const indexText = `${JSON.stringify(
		docs.map((meta) => {
			const file = files.get(meta.id)!;
			const former = formerFiles(
				before.find((e) => e.id === meta.id),
				file,
				taken,
			);
			return { ...meta, file, ...(former.length ? { formerFiles: former } : {}) };
		}),
		null,
		2,
	)}\n`;
	if (entry.metas.get(DOCS_INDEX) !== indexText && io.put(entry, DOCS_INDEX, indexText)) entry.metas.set(DOCS_INDEX, indexText);
	return changes;
}

/**
 * An image or file block of the library filed into a folder: its file moves to `files/<folder>/<name>` in the workspace
 * home. The block keeps its id, so the docs and chats that use it keep working.
 */
export function moveFiledFiles(deps: Pick<DocStoreDeps, "chown" | "dirFor">, entry: CanvasDoc): void {
	if (entry.ref.container) return;
	const files = filesDir(deps, entry);
	for (const block of readBlocks(entry.doc)) {
		if ((block.type !== "image" && block.type !== "file") || !block.folder || !block.file || block.uploading) continue;
		const folder = `files/${block.folder}`;
		if (block.file.startsWith(`${folder}/`)) continue;
		const name = block.file.split("/").pop()!;
		let target = `${folder}/${name}`;
		if (safeRead(files, target, 1) !== null) target = `${folder}/${block.id.slice(-8)}-${name}`;
		try {
			let rel = "";
			for (const part of folder.split("/")) {
				rel = rel ? `${rel}/${part}` : part;
				if (!existsSync(join(files, rel))) deps.chown(safeMkdir(files, rel), entry.account);
			}
			if (!safeCopy(files, block.file, files, target)) continue;
			deps.chown(join(files, target), entry.account);
			safeRemove(files, block.file);
		} catch (err) {
			log.warn("doc_file_move_failed", { doc: entry.id, block: block.id, error: (err as Error).message });
			continue;
		}
		updateBlock(entry.doc, block.id, { file: target } as Partial<Block>, "file");
	}
}

/**
 * A doc file edited on disk (by an agent, or by hand): its page, and its title when the heading changed, go into the
 * document. So does what was written to a path the doc's file had before a rename (the last one written, not moved
 * yet, any other file of `docs/` that starts with the doc's id prefix, and those `.yard/docs.json` lists as
 * `formerFiles`): an agent given that path keeps writing there, and its write-up would otherwise land in a file no
 * doc reads.
 */
export function pollDocs(entry: CanvasDoc): void {
	const { doc, dir } = entry;
	const docs = readDocs(doc);
	const index = parseDocIndex(entry.metas.get(DOCS_INDEX) ?? null) ?? [];
	const version = layoutVersion(dir);
	const files = docFiles(docs, version, index);
	const taken = new Set(files.values());
	for (const meta of docs) {
		const listed = index.find((e) => e.id === meta.id);
		for (const former of listed ? [listed.file, ...(listed.formerFiles ?? [])] : []) if (!taken.has(former)) adoptFormerFile(entry, meta.id, former);
	}
	// v1 files are found by their id prefix; a v2 bundle keeps its name, so there is nothing to find.
	if (version === 1) for (const name of safeList(dir, DOCS_DIR)) {
		const rel = `${DOCS_DIR}/${name}`;
		const owner = taken.has(rel) ? null : docOfFile(rel, docs);
		if (owner) adoptFormerFile(entry, owner.id, rel);
	}
	for (const meta of readDocs(doc)) {
		const rel = files.get(meta.id)!;
		const text = safeReadText(dir, rel);
		if (text === null || entry.files.get(rel) === hash(text)) continue;
		// Not written by us yet (a doc made a moment ago): the next write-out puts it there.
		if (!entry.files.has(rel)) continue;
		// The doc changed too since its file was last written (a canvas or a block placed in it a moment ago): the
		// file's edit and the doc's are merged, as for a note. Lines both added at the same place are kept, the file's
		// first. When the two changed the same lines, the file wins, as it always did.
		const base = entry.texts.get(rel);
		const ours = docFileText(meta, labelEmbeds(fragmentToMarkdown(pageFragment(doc, meta.id)), embedTitles(doc)));
		const merged = base !== undefined && base !== ours && ours !== text ? merge3(base, text, ours) : null;
		const addedOnly = !!merged && merged.hunks.every((hunk) => hunk.kind !== "conflict" || hunk.base.length === 0);
		if (merged && !addedOnly) log.info("doc_page_conflict", { doc: entry.id, path: rel });
		entry.files.set(rel, hash(text));
		entry.texts.set(rel, text);
		const { title, page } = readDocFile(merged && addedOnly ? resolveHunks(merged.hunks, () => "both") : text);
		doc.transact(() => {
			applyMarkdownToFragment(pageFragment(doc, meta.id), page, "file");
			if (title && title !== meta.title && title !== "Untitled") renameDoc(doc, meta.id, title, "file");
		}, "file");
	}
	if (version === 2) adoptNewBundles(entry, taken);
}

/** Doc bundles taken in per look; the rest come with the next. */
const MAX_NEW_DOCS = 50;

/**
 * Layout v2: a bundle in `.yard/docs/` that no doc has (`<slug>.ydoc/index.md`, written by an agent or by hand, or moved
 * back from the Trash) becomes a doc of its own and keeps its folder. Its id is the one its `.meta/meta.json` says,
 * when no doc has that; else a new one. Its name is its `# Title`, or the folder's. A bundle the index still lists is
 * one that is just being deleted. A document still to be replaced by the API's copy (`fresh`) takes no id from a file:
 * that copy may hold the same doc.
 */
function adoptNewBundles(entry: CanvasDoc, taken: ReadonlySet<string>): void {
	const { doc, dir } = entry;
	const index = parseDocIndex(entry.metas.get(DOCS_INDEX) ?? null) ?? [];
	const listed = new Set(index.map((e) => e.file));
	const added: DocIndexEntry[] = [];
	for (const name of safeList(dir, DOC_BUNDLES_DIR).sort()) {
		const file = `${DOC_BUNDLES_DIR}/${name}/${DOC_PAGE}`;
		if (!bundleOfDocFile(file) || taken.has(file) || listed.has(file)) continue;
		const text = safeReadText(dir, file);
		if (!text?.trim()) continue;
		const said = readDocMeta(safeReadText(dir, docMetaFile(file)!));
		if (said && entry.fresh) continue;
		const { title, page } = readDocFile(text);
		const stem = name.replace(/\.ydoc$/, "").replace(/[-_]+/g, " ").trim();
		doc.transact(() => {
			const known = said && !getDoc(doc, said.id) ? said : null;
			const meta = addDoc(doc, { ...(known ? { id: known.id } : { by: "Agent", byId: "agent:" }), title: (title ?? (stem.charAt(0).toUpperCase() + stem.slice(1))).slice(0, 200) }, "file");
			if (known?.archived) docsMap(doc).set(meta.id, { ...meta, archived: true, ...(known.movedTo ? { movedTo: known.movedTo } : {}) });
			applyMarkdownToFragment(pageFragment(doc, meta.id), page, "file");
			added.push({ ...meta, file });
			log.info("doc_bundle_adopted", { doc: entry.id, docId: meta.id, path: file });
		}, "file");
		entry.files.set(file, hash(text));
		entry.texts.set(file, text);
		if (added.length >= MAX_NEW_DOCS) break;
	}
	// The next write-out names docs' folders by the index: these keep theirs. (Not as it is on disk, so it is written.)
	if (added.length) entry.metas.set(DOCS_INDEX, JSON.stringify([...index, ...added]));
}

/**
 * A path a doc's file had before a rename, written to since: its page is merged into the doc's, as an edit of the
 * doc's own file is, and the file goes (the doc's file now is where the text is). Its heading is the old title and is
 * not taken.
 */
function adoptFormerFile(entry: CanvasDoc, docId: string, rel: string): void {
	const { doc, dir } = entry;
	const text = safeReadText(dir, rel);
	if (text === null || entry.files.get(rel) === hash(text)) return;
	const base = entry.texts.get(rel);
	const ours = labelEmbeds(fragmentToMarkdown(pageFragment(doc, docId)), embedTitles(doc));
	const theirs = readDocFile(text).page;
	const baseText = base === undefined ? undefined : readDocFile(base).page;
	const merged = baseText !== undefined && baseText !== ours && ours !== theirs ? merge3(baseText, theirs, ours) : null;
	const addedOnly = !!merged && merged.hunks.every((hunk) => hunk.kind !== "conflict" || hunk.base.length === 0);
	log.info("doc_former_file_adopted", { doc: entry.id, docId, path: rel, conflict: !!merged && !addedOnly });
	applyMarkdownToFragment(pageFragment(doc, docId), merged && addedOnly ? resolveHunks(merged.hunks, () => "both") : theirs, "file");
	safeRemove(dir, rel);
	entry.files.delete(rel);
	entry.texts.set(rel, text);
}
