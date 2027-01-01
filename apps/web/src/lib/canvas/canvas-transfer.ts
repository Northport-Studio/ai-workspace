/**
 * What crosses into and out of a canvas: Copy, Cut and Paste of blocks (and of things and text), and what is
 * dropped on it (files from the system, things of the app, web addresses). `canvasTransfer` wires it to the
 * canvas root and returns what unwires it; `canvasGestures` calls it.
 */
import { carriesItems as pasteCarriesItems, dragKinds, ITEM_DRAG_TYPE, itemOfWorkRef, readDrop } from "@yard/shared/ui";
import { normalizeUrl, type CanvasState } from "./canvas.svelte.ts";
import { isTyping } from "#lib/hotkey-match.ts";
import type { Point } from "./geometry.ts";
import { canvasHasFocus, EXPAND_PANE } from "./canvas-keys.ts";

/** Blocks on the clipboard: what one canvas copies and another (or the same) pastes. */
export const BLOCKS_TYPE = "application/x-yard-blocks";

const modalOpen = () => document.querySelector("[aria-modal='true']") !== null;

/**
 * Listens for copy, cut and paste on the window and for drops on `root`. `local` turns a pointer position into
 * one relative to the canvas area `surface`, in screen px.
 */
export function canvasTransfer(root: HTMLElement, surface: HTMLElement, canvas: CanvasState, local: (event: { clientX: number; clientY: number }) => Point): () => void {
	const hasFocus = () => canvasHasFocus(root);

	/** Ctrl/Cmd+C and X on the canvas: the selected blocks go on the clipboard as blocks and as text. */
	function onCopy(event: ClipboardEvent, cut = false) {
		if (modalOpen() || isTyping(document.activeElement) || !hasFocus() || !event.clipboardData) return;
		// Text selected on the page (a note's preview, a title) is copied as the browser does it.
		if (!document.getSelection()?.isCollapsed) return;
		const payload = canvas.copyPayload();
		if (!payload) return;
		event.preventDefault();
		event.clipboardData.setData(BLOCKS_TYPE, payload.json);
		event.clipboardData.setData("text/plain", payload.text);
		// The blocks as things too: pasted into a chat, a doc or a task they are what dragging them there makes.
		const things = canvas.selectedBlocks
			.filter((block) => !block.parent)
			.map((block) => itemOfWorkRef({ kind: "block", id: block.id, label: canvas.titleOf(block) || block.type, sheetId: canvas.blockChats.sheetId ?? null, blockType: block.type }));
		if (things.length) event.clipboardData.setData(ITEM_DRAG_TYPE, JSON.stringify(things));
		if (cut) {
			if (canvas.readOnly) return canvas.refused();
			canvas.deleteSelection();
		}
	}
	const onCut = (event: ClipboardEvent) => onCopy(event, true);

	function onPaste(event: ClipboardEvent) {
		if (modalOpen() || isTyping(document.activeElement) || !hasFocus()) return;
		if (canvas.readOnly) return canvas.refused();
		const data = event.clipboardData;
		if (!data) return;
		const blocks = data.getData(BLOCKS_TYPE);
		if (blocks && canvas.pasteBlocks(blocks)) return event.preventDefault();
		// A thing copied elsewhere in the app (a sidebar row, a tab): what dropping it in the middle makes.
		if (pasteCarriesItems(data)) {
			const items = readDrop(data).filter((item) => !item.file);
			const rect = surface.getBoundingClientRect();
			if (items.length && canvas.addDropped(items, canvas.toCanvas({ x: rect.width / 2, y: rect.height / 2 }))) return event.preventDefault();
		}
		const files = [...data.files];
		const text = data.getData("text/plain");
		if (files.length === 0 && !text.trim()) return;
		event.preventDefault();
		if (files.length) void canvas.addFiles(files);
		else canvas.pasteText(text);
	}

	const carriesFiles = (event: DragEvent) => [...(event.dataTransfer?.types ?? [])].includes("Files");

	/** Something of the app dragged in: a sidebar row, a Files row, a chat tab (`setItemDrag`). */
	const carriesItems = (event: DragEvent) => dragKinds([...(event.dataTransfer?.types ?? [])]).items;

	/**
	 * A web address dragged in from somewhere else (a browser's address bar, a link on another page). A drag that
	 * began on this page is not one: its links are the app's own.
	 */
	let ownDrag = false;
	const onOwnDragStart = () => {
		ownDrag = true;
	};
	const onOwnDragEnd = () => {
		ownDrag = false;
	};
	const carriesUrl = (event: DragEvent) => !ownDrag && !carriesFiles(event) && !carriesItems(event) && [...(event.dataTransfer?.types ?? [])].includes("text/uri-list");
	/** Text fields and note editors take what is dropped on them themselves. */
	const overEditable = (event: DragEvent) => event.target instanceof Element && !!event.target.closest("input, textarea, [contenteditable='true']");
	/** The expanded block's pane: its editors take what they take; nothing dropped there lands on the canvas. */
	const overPane = (event: DragEvent) => event.target instanceof Element && !!event.target.closest(EXPAND_PANE);

	function onDragOver(event: DragEvent) {
		if (overPane(event)) {
			canvas.filesOver = false;
			// Not the browser's either (it would open a dropped file in place of the app).
			if (!overEditable(event) && !event.defaultPrevented) {
				event.preventDefault();
				if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
			}
			return;
		}
		if (carriesUrl(event)) {
			if (overEditable(event)) return;
			event.preventDefault();
			if (event.dataTransfer) event.dataTransfer.dropEffect = canvas.readOnly ? "none" : "link";
			return;
		}
		if (carriesItems(event)) {
			if (overEditable(event)) return;
			event.preventDefault();
			if (event.dataTransfer) event.dataTransfer.dropEffect = canvas.readOnly ? "none" : "copy";
			return;
		}
		if (!carriesFiles(event)) return;
		event.preventDefault();
		if (event.dataTransfer) event.dataTransfer.dropEffect = canvas.readOnly ? "none" : "copy";
		canvas.filesOver = !canvas.readOnly;
	}

	function onDragLeave(event: DragEvent) {
		if (event.relatedTarget instanceof Node && root.contains(event.relatedTarget)) return;
		canvas.filesOver = false;
	}

	function onDrop(event: DragEvent) {
		if (overPane(event)) {
			canvas.filesOver = false;
			if (!overEditable(event)) event.preventDefault();
			return;
		}
		if (carriesItems(event)) {
			if (event.defaultPrevented || overEditable(event)) return;
			event.preventDefault();
			canvas.filesOver = false;
			// Uploads of the OS travel with the drag too: those are files, added below as any file is.
			const items = readDrop(event.dataTransfer).filter((item) => !item.file);
			if (items.length) canvas.addDropped(items, canvas.toCanvas(local(event)));
			return;
		}
		if (carriesUrl(event)) {
			if (event.defaultPrevented || overEditable(event)) return;
			event.preventDefault();
			if (canvas.readOnly) return canvas.refused();
			// A list of addresses, one per line, with `#` comments: the first is the one that was dragged.
			const dropped = (event.dataTransfer?.getData("text/uri-list") ?? "").split(/\r?\n/).find((line) => line.trim() && !line.startsWith("#"));
			// Not a web address (a `file:` or `mailto:` link): nothing is made of it.
			if (dropped && normalizeUrl(dropped)) canvas.addLink(dropped, undefined, canvas.toCanvas(local(event)));
			return;
		}
		if (!carriesFiles(event)) return;
		event.preventDefault();
		canvas.filesOver = false;
		const files = [...(event.dataTransfer?.files ?? [])];
		if (files.length) void canvas.addFiles(files, canvas.toCanvas(local(event)));
	}

	root.addEventListener("dragenter", onDragOver);
	root.addEventListener("dragover", onDragOver);
	root.addEventListener("dragleave", onDragLeave);
	root.addEventListener("drop", onDrop);
	window.addEventListener("dragstart", onOwnDragStart, true);
	window.addEventListener("dragend", onOwnDragEnd, true);
	window.addEventListener("paste", onPaste);
	window.addEventListener("copy", onCopy);
	window.addEventListener("cut", onCut);

	return () => {
		root.removeEventListener("dragenter", onDragOver);
		root.removeEventListener("dragover", onDragOver);
		root.removeEventListener("dragleave", onDragLeave);
		root.removeEventListener("drop", onDrop);
		window.removeEventListener("dragstart", onOwnDragStart, true);
		window.removeEventListener("dragend", onOwnDragEnd, true);
		window.removeEventListener("paste", onPaste);
		window.removeEventListener("copy", onCopy);
		window.removeEventListener("cut", onCut);
	};
}
