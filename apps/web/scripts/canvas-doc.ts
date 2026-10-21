/**
 * Opens a canvas document the way a browser does (the realtime socket and a
 * `DocProvider`), for tests that need a block the UI no longer creates: a
 * placeholder from an older canvas, a block on a project's canvas.
 */
import type { Block, NewBlock } from "@yard/shared/canvas";

export interface OpenCanvasDoc {
	/** Adds a block and returns its id. A note's `markdown` becomes its text. */
	add(input: NewBlock, markdown?: string): string;
	/** Adds a doc to the document's docs (a document of docs) and returns its id. */
	addDoc(title: string): string;
	/** Changes fields of a block. */
	update(id: string, patch: Partial<Block>): void;
	/** The blocks in the document right now. */
	blocks(): { id: string; type: string; parent?: string; x: number; y: number; title?: string }[];
	/** The connectors in the document right now, each between two blocks it has. */
	edges(): { id: string; from: string; to: string }[];
	close(): void;
}

export async function openCanvasDoc(options: { apiUrl: string; origin: string; cookie: string; docId: string }): Promise<OpenCanvasDoc> {
	const { addBlock, addDoc, noteFragmentName, readBlocks, readEdges, updateBlock } = await import("@yard/shared/canvas");
	const { applyMarkdownToFragment } = await import("@yard/shared/doc");
	const { DocProvider, HubSocket } = await import("@yard/shared/realtime");
	const Y = await import("yjs");
	const socket = new HubSocket({ url: `${options.apiUrl.replace(/^http/, "ws")}/ws`, headers: { cookie: options.cookie, origin: options.origin } });
	socket.start();
	const doc = new Y.Doc();
	const provider = new DocProvider(socket, options.docId, doc);
	await provider.whenSynced();
	return {
		add(input, markdown) {
			const block = addBlock(doc, input);
			if (markdown !== undefined) applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(block.id)), markdown, "test");
			return block.id;
		},
		addDoc: (title) => addDoc(doc, { title, by: "test" }).id,
		update: (id, patch) => void updateBlock(doc, id, patch),
		blocks: () => readBlocks(doc) as never,
		edges: () => readEdges(doc),
		close() {
			provider.destroy();
			socket.stop();
			doc.destroy();
		},
	};
}
