/**
 * Putting files on canvas documents that are not open in this tab: each joins the document (a board tab, a
 * project's canvas, a prototype's) for as long as it takes to add the block, then leaves. `WorkspaceFiles`
 * (`files.svelte.ts`) checks the person may change things, keeps the busy state and calls these; the small
 * helpers (names, the block a file already has, error sentences) are shared with it.
 */
import * as Y from "yjs";
import { addBlock, codeHeightFor, connectBlocks, DEFAULT_WIDTH, docIds, emptySpot, noteFilePath, placeNew, readBlocks, readEdges, readSettings, spotBeside, type Block } from "@yard/shared/canvas";
import { DocProvider } from "@yard/shared/realtime";
import { api, unwrap } from "#lib/api.ts";
import { isImagePath, rootQuery, type CodeRoot } from "#lib/code/roots.ts";
import { hub } from "#lib/realtime/hub.ts";
import { tabName } from "#lib/state/sheets.svelte.ts";
import type { ProjectContext } from "#lib/project/project-context.svelte.ts";

/** A read-only block of a repository file, made by "Add to canvas" on the Files page. */
export interface AddedExcerpt {
	blockId: string;
	/** The board tab it is on; null is the workspace canvas, the first tab of the first board. */
	sheetId: string | null;
	/** Nothing was added: the file already had a block there. */
	existing: boolean;
}

export const nameOf = (path: string) => path.replace(/\/+$/, "").split("/").pop() || path;
export const firstName = (name: string): string => name.trim().split(/\s+/)[0] || "You";

/** The directory a canvas lives in: the workspace home, or a project's own directory. */
export const canvasRoot = (canvas: string | null): CodeRoot => (canvas ? { scope: "container", container: canvas } : { scope: "workspace" });

/** The block that already shows this file: an image or file block that points at it, or the note whose text the file is. */
export const blockFor = (blocks: readonly Block[], path: string): Block | null =>
	blocks.find((block) => ((block.type === "image" || block.type === "file") && block.file === path) || (block.type === "note" && noteFilePath(block) === path)) ?? null;

/** What went wrong with a file action, as a sentence that starts with `fallback`. */
export function fileErrorText(err: unknown, fallback: string): string {
	const code = (err as { code?: string }).code;
	if (code === "runner_offline") return "The computer is offline. Try again when it is back.";
	if (code === "read_only") return "Reference clones are read-only: files can be copied out of them, not moved.";
	if (code === "not_found") return "That file is not there any more.";
	const message = (err as Error)?.message;
	return message ? `${fallback} ${message}` : fallback;
}

/** A file's size in bytes, or undefined when it cannot be read. */
export async function fileSize(ws: string, root: CodeRoot, path: string): Promise<number | undefined> {
	try {
		return (await unwrap(api.GET("/v1/workspaces/{ws}/fs/file", { params: { path: { ws }, query: { ...rootQuery(root), path } } }))).size;
	} catch {
		return undefined;
	}
}

/**
 * Adds an image or file block for `file` to a canvas that is not open here (or finds the one it has). Resolves to
 * the block and the blocks of the document after it, or null when the document could not be changed.
 */
export async function placeOffscreen(
	ws: string,
	canvas: string | null,
	file: { path: string; image: boolean; size?: number },
	by: string,
): Promise<{ id: string; existing: boolean; blocks: readonly Block[] } | null> {
	const doc = new Y.Doc();
	const provider = new DocProvider(hub, canvas ? docIds.container(ws, canvas) : docIds.workspace(ws), doc);
	try {
		await provider.whenSynced();
		const blocks = readBlocks(doc);
		const existing = blockFor(blocks, file.path);
		if (existing) return { id: existing.id, existing: true, blocks };
		const type = file.image ? "image" : "file";
		const spot = emptySpot(blocks, DEFAULT_WIDTH[type], file.image ? 165 : 84);
		const title = nameOf(file.path);
		const block: Block = addBlock(doc, file.image ? { type: "image", x: spot.x, y: spot.y, title, file: file.path, by } : { type: "file", x: spot.x, y: spot.y, title, file: file.path, size: file.size, by }, "files");
		return { id: block.id, existing: false, blocks: readBlocks(doc) };
	} catch {
		return null;
	} finally {
		// The update went out as it was made; leaving the room does not take it back.
		provider.destroy();
		doc.destroy();
	}
}

/**
 * The read-only code block of a repository file, on the board tab that has the repository's block (see
 * `WorkspaceFiles.extractToCanvas`). `show` goes to a tab, for the toast's "Show on canvas".
 */
export async function extractToBoard(
	session: ProjectContext,
	ws: string,
	repo: { id: string; slug: string; title: string },
	path: string,
	show: (sheetId: string | null, blockId: string) => void,
): Promise<AddedExcerpt | null> {
	const name = nameOf(path);
	// The tabs this person may change (an investigation's tab is its agent's); before the list is read, the workspace canvas.
	const listed = (session.sheets?.items ?? []).filter((sheet) => sheet.role !== "viewer" && sheet.kind === "tab").map((sheet) => ({ id: sheet.id, docId: sheet.docId, name: tabName(sheet) }));
	const tabs = listed.length || session.sheets?.loaded ? listed : [{ id: null, docId: docIds.workspace(ws), name: tabName({ id: null, name: "" }) }];
	const rooms = tabs.map((tab) => {
		const doc = new Y.Doc();
		return { tab, doc, provider: new DocProvider(hub, tab.docId, doc), blocks: null as Block[] | null };
	});
	try {
		await Promise.all(rooms.map((room) => room.provider.whenSynced().then(() => void (room.blocks = readBlocks(room.doc)), () => {})));
		const isRepo = (block: Block) => block.type === "repo" && block.repoId === repo.id;
		const room = rooms.find((candidate) => candidate.blocks?.some(isRepo)) ?? rooms.find((candidate) => candidate.blocks);
		if (!room?.blocks) {
			session.toast(tabs.length ? "The canvas could not be changed. Try again once it has loaded." : "You have view access to every canvas of this workspace. Nothing can be added to the canvas.", "error");
			return null;
		}
		const blocks = room.blocks;
		const anchor = blocks.find(isRepo);
		const same = blocks.find((block) => block.type === "code" && block.path === path && block.from === undefined && (anchor ? block.repoBlockId === anchor.id : !block.repoBlockId && block.repo === repo.slug));
		const where = tabs.length > 1 ? `the ${room.tab.name} tab` : "the canvas";
		const showAction = (blockId: string) => ({ label: "Show on canvas", run: () => show(room.tab.id, blockId) });
		if (same) {
			session.toast(`${name} is already on ${where}`, "default", showAction(same.id));
			return { blockId: same.id, sheetId: room.tab.id, existing: true };
		}
		const w = DEFAULT_WIDTH.code;
		const h = codeHeightFor();
		const layout = readSettings(room.doc).layout;
		const spot = !anchor ? placeNew(blocks, w, h, layout) : layout === "free" ? spotBeside(blocks, anchor, w, h) : placeNew(blocks, w, h, layout, { near: { x: anchor.x + anchor.w + 40, y: anchor.y } });
		const block = addBlock(
			room.doc,
			{ type: "code", x: spot.x, y: spot.y, repoBlockId: anchor?.id ?? "", repoId: repo.id, ...(anchor ? {} : { repo: repo.slug }), path, by: firstName(session.user.name), byId: session.user.id },
			"files",
		);
		session.toast(`Added ${name} to ${where}, read-only`, "default", showAction(block.id));
		return { blockId: block.id, sheetId: room.tab.id, existing: false };
	} catch (err) {
		session.toast(fileErrorText(err, `${name} could not be added to the canvas.`), "error");
		return null;
	} finally {
		// The update went out as it was made; leaving the rooms does not take it back.
		for (const room of rooms) {
			room.provider.destroy();
			room.doc.destroy();
		}
	}
}

/**
 * A file on the document `docId` (a board tab, or a prototype's), connected to `options.linkTo` when given (see
 * `WorkspaceFiles.addToSheet`). `show` goes to where the block is. Resolves to whether it was done.
 */
export async function placeOnSheet(
	session: ProjectContext,
	ws: string,
	docId: string,
	source: { path: string; repo?: { id: string; slug: string } },
	options: { title: string; linkTo?: string },
	show: (blockId: string) => void,
): Promise<boolean> {
	const name = nameOf(source.path);
	const image = isImagePath(source.path);
	const size = source.repo || image ? undefined : await fileSize(ws, { scope: "workspace" }, source.path);
	const doc = new Y.Doc();
	const provider = new DocProvider(hub, docId, doc);
	try {
		await provider.whenSynced();
		const blocks = readBlocks(doc);
		const by = { by: firstName(session.user.name), byId: session.user.id };
		const repo = source.repo;
		let block = repo ? blocks.find((b) => b.type === "code" && b.repoId === repo.id && b.path === source.path && b.from === undefined) : blockFor(blocks, source.path);
		const existing = !!block && (!options.linkTo || readEdges(doc).some((e) => (e.from === block!.id && e.to === options.linkTo) || (e.to === block!.id && e.from === options.linkTo)));
		if (!block) {
			const type = repo ? "code" : image ? "image" : "file";
			const h = repo ? codeHeightFor() : image ? 165 : 84;
			const anchor = options.linkTo ? blocks.find((b) => b.id === options.linkTo) : undefined;
			const spot = anchor ? spotBeside(blocks, anchor, DEFAULT_WIDTH[type], h) : emptySpot(blocks, DEFAULT_WIDTH[type], h);
			block = addBlock(
				doc,
				repo
					? { type: "code", x: spot.x, y: spot.y, repoBlockId: "", repoId: repo.id, repo: repo.slug, path: source.path, ...by }
					: image
						? { type: "image", x: spot.x, y: spot.y, title: name, file: source.path, by: by.by }
						: { type: "file", x: spot.x, y: spot.y, title: name, file: source.path, size, by: by.by },
				"files",
			);
		}
		if (options.linkTo && !connectBlocks(doc, block.id, options.linkTo, by, "files")) {
			session.toast(`${options.title} could not be found.`, "error");
			return false;
		}
		const id = block.id;
		session.toast(existing ? `${name} is already on ${options.title}` : `Added ${name} to ${options.title}`, "default", { label: "Show", run: () => show(id) });
		return true;
	} catch (err) {
		session.toast(fileErrorText(err, `${name} could not be added to ${options.title}.`), "error");
		return false;
	} finally {
		// The update went out as it was made; leaving the room does not take it back.
		provider.destroy();
		doc.destroy();
	}
}
