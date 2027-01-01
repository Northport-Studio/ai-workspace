/** The editor extensions of `RichEditor.svelte` that need nothing of the component but what they are given. */
import { Extension, type Editor } from "@tiptap/core";
import { isChangeOrigin } from "@tiptap/extension-collaboration";
import CollaborationCaret from "@tiptap/extension-collaboration-caret";
import { Slice, type Node as PmNode } from "@tiptap/pm/model";
import { NodeSelection, Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorProps } from "@tiptap/pm/view";
import { markdownToNode, tableFromLine } from "@yard/shared/doc";
import type { DocProvider } from "@yard/shared/realtime";
import { isPersonColor } from "./caret.ts";
import { hasReferenceLine } from "./reference-shown.ts";

export type AppendKind = "text" | "heading" | "list" | "todo";

export const APPEND: Record<AppendKind, Record<string, unknown>> = {
	text: { type: "paragraph" },
	heading: { type: "heading", attrs: { level: 2 } },
	list: { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph" }] }] },
	todo: { type: "taskList", content: [{ type: "taskItem", attrs: { checked: false }, content: [{ type: "paragraph" }] }] },
};

/** `https://` is assumed when no scheme is typed; only web addresses become links. */
export function linkHref(input: string): string | null {
	const text = input.trim();
	if (!text) return null;
	try {
		const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
		return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
	} catch {
		return null;
	}
}

/** Marks a change made through a block handle, a drop or an upload: allowed whenever the person may write, also while the text is not being typed in. */
export const BLOCK_OP = "blockOp";

interface BlockMarked {
	pos: number;
	mode: "menu" | "drag";
}

/** The block whose menu is open, or that is being dragged: drawn picked out, or faded. */
export const blockMark = new PluginKey<BlockMarked | null>("blockMark");
export const BlockMark = Extension.create({
	name: "blockMark",
	addProseMirrorPlugins() {
		return [
			new Plugin<BlockMarked | null>({
				key: blockMark,
				state: {
					init: () => null,
					apply: (tr, value) => {
						const next = tr.getMeta(blockMark) as BlockMarked | null | undefined;
						return next === undefined ? value : next;
					},
				},
				props: {
					decorations(state) {
						const mark = blockMark.getState(state);
						if (!mark || mark.pos < 0 || mark.pos >= state.doc.content.size) return null;
						const node = state.doc.nodeAt(mark.pos);
						return node ? DecorationSet.create(state.doc, [Decoration.node(mark.pos, mark.pos + node.nodeSize, { class: mark.mode === "drag" ? "block-dragging" : "block-active" })]) : null;
					},
				},
			}),
		];
	},
});

/**
 * Whether the last thing the person did was on the keyboard (Tab into the note, Enter on Edit) rather than with the
 * pointer. A text field always matches `:focus-visible`, so this stands in for it.
 */
let keyboardLast = false;
if (typeof document !== "undefined") {
	document.addEventListener("pointerdown", () => (keyboardLast = false), true);
	document.addEventListener(
		"keydown",
		(event) => {
			if (!event.metaKey && !event.ctrlKey && !event.altKey) keyboardLast = true;
		},
		true,
	);
}

/**
 * The block the caret is in, while the editor has the focus from the keyboard: it carries the focus ring, in place
 * of a ring around the whole document. In a list that is the item, anywhere else the block at the top of the
 * document. Clicked into, the editor draws no ring at all (`data-pointer-focus`): the caret shows where the writing goes.
 */
type EditingFocus = { focused: boolean; keyboard: boolean };
const editingBlock = new PluginKey<EditingFocus>("editingBlock");
const LIST_ITEMS = new Set(["listItem", "taskItem"]);
export const EditingBlock = Extension.create({
	name: "editingBlock",
	addProseMirrorPlugins() {
		return [
			new Plugin<EditingFocus>({
				key: editingBlock,
				state: {
					init: () => ({ focused: false, keyboard: false }),
					apply: (tr, value) => (tr.getMeta(editingBlock) as EditingFocus | undefined) ?? value,
				},
				props: {
					handleDOMEvents: {
						focus: (view) => {
							view.dispatch(view.state.tr.setMeta(editingBlock, { focused: true, keyboard: keyboardLast }).setMeta("addToHistory", false));
							return false;
						},
						blur: (view) => {
							view.dispatch(view.state.tr.setMeta(editingBlock, { focused: false, keyboard: false }).setMeta("addToHistory", false));
							return false;
						},
					},
					attributes: (state): Record<string, string> => {
						const focus = editingBlock.getState(state);
						return focus?.focused && !focus.keyboard ? { "data-pointer-focus": "" } : {};
					},
					decorations(state) {
						// A node selected as a whole (an attachment, a divider) draws its own ring.
						const focus = editingBlock.getState(state);
						if (!focus?.focused || !focus.keyboard || state.selection instanceof NodeSelection) return null;
						const from = state.selection.$from;
						if (from.depth < 1) return null;
						let depth = 1;
						for (let d = from.depth; d > 1; d--) {
							if (LIST_ITEMS.has(from.node(d).type.name)) {
								depth = d;
								break;
							}
						}
						return DecorationSet.create(state.doc, [Decoration.node(from.before(depth), from.after(depth), { class: "block-editing" })]);
					},
				},
			}),
		];
	},
});

/** Per-node placeholders: what an empty title and an empty first line under it say. */
export interface NotePlaceholders {
	title: string;
	body: string;
}

/**
 * The placeholder an empty node shows, by its type and place (as Tiptap's Placeholder does it with a function):
 * the first heading is the title, the line under it (or the only line) the body. While the editor is not being
 * written in, they show only as long as nothing is written at all.
 */
function placeholderFor(doc: PmNode, node: PmNode, index: number, words: NotePlaceholders): string | null {
	if (node.content.size > 0 || !node.isTextblock) return null;
	const first = doc.firstChild;
	if (index === 0) return node.type.name === "heading" ? words.title : doc.childCount === 1 && node.type.name === "paragraph" ? words.body : null;
	return index === 1 && doc.childCount === 2 && first?.type.name === "heading" && node.type.name === "paragraph" ? words.body : null;
}

const placeholderKey = new PluginKey("notePlaceholders");
export function notePlaceholders(words: () => NotePlaceholders | null | undefined) {
	return Extension.create({
		name: "notePlaceholders",
		addProseMirrorPlugins() {
			const editor = this.editor;
			return [
				new Plugin({
					key: placeholderKey,
					props: {
						decorations(state) {
							const given = words();
							const { doc } = state;
							if (!given || doc.childCount > 2) return null;
							if (!editor.isEditable && doc.textContent.trim() !== "") return null;
							const found: Decoration[] = [];
							doc.forEach((node, pos, index) => {
								const text = placeholderFor(doc, node, index, given);
								if (text) found.push(Decoration.node(pos, pos + node.nodeSize, { class: "node-placeholder", "data-placeholder": text }));
							});
							// Only an empty title (the line under it was not kept, as a file it is just `#`): the body's placeholder goes under it.
							const first = doc.firstChild;
							if (doc.childCount === 1 && first?.type.name === "heading" && first.content.size === 0) {
								found.push(
									Decoration.widget(
										doc.content.size,
										() => {
											const line = document.createElement("p");
											line.className = "node-placeholder-line";
											line.dataset.placeholder = given.body;
											line.textContent = given.body;
											line.contentEditable = "false";
											return line;
										},
										{ side: 1, key: `body-placeholder:${given.body}`, ignoreSelection: true },
									),
								);
							}
							return found.length ? DecorationSet.create(doc, found) : null;
						},
					},
				}),
			];
		},
	});
}

/** In a doc, the empty line the caret is in says what can go there (the placeholder of the empty doc), until something is typed. */
const caretPlaceholderKey = new PluginKey("caretPlaceholder");
export function caretPlaceholder(text: () => string | null | undefined) {
	return Extension.create({
		name: "caretPlaceholder",
		addProseMirrorPlugins() {
			const editor = this.editor;
			return [
				new Plugin({
					key: caretPlaceholderKey,
					props: {
						decorations(state) {
							const words = text();
							const { selection, doc } = state;
							// The empty doc has its own placeholder.
							if (!words || !editor.isEditable || !editor.isFocused || !selection.empty || (doc.textContent === "" && doc.childCount === 1)) return null;
							const at = selection.$from;
							if (at.depth !== 1 || at.parent.type.name !== "paragraph" || at.parent.content.size > 0) return null;
							return DecorationSet.create(doc, [Decoration.node(at.before(1), at.after(1), { class: "node-placeholder", "data-placeholder": words })]);
						},
					},
				}),
			];
		},
	});
}

export const carriesFiles = (event: DragEvent): boolean => [...(event.dataTransfer?.types ?? [])].includes("Files");

/** An extension that is one plugin with these props: how the editor's own handlers (keys, paste, drop) are put in. */
export function propsExtension(name: string, props: EditorProps, priority?: number) {
	return Extension.create({
		name,
		...(priority === undefined ? {} : { priority }),
		addProseMirrorPlugins() {
			return [new Plugin({ props })];
		},
	});
}

/**
 * A view must never write. While the editor is not editable only changes
 * that arrive from the shared document are let through, so plugins that
 * tidy the document (a trailing paragraph, say) stay quiet for readers.
 */
export function readOnlyGuard(canWrite: () => boolean) {
	return Extension.create({
		name: "readOnlyGuard",
		addProseMirrorPlugins() {
			return [new Plugin({ filterTransaction: (transaction) => this.editor.isEditable || !transaction.docChanged || isChangeOrigin(transaction) || (transaction.getMeta(BLOCK_OP) === true && canWrite()) })];
		},
	});
}

/** The handle's menu and "move" without a pointer: for the block the caret is in. */
export function blockKeys(keys: { menu: (editor: Editor) => boolean; step: (editor: Editor, direction: -1 | 1) => boolean }) {
	return Extension.create({
		name: "blockKeys",
		addKeyboardShortcuts() {
			return {
				"Mod-/": () => keys.menu(this.editor),
				"Mod-Shift-ArrowUp": () => keys.step(this.editor, -1),
				"Mod-Shift-ArrowDown": () => keys.step(this.editor, 1),
			};
		},
	});
}

// ── Tables: typed as a row of pipes, or pasted as Markdown ──────────────

/** A header row with a line of dashes under it: what a Markdown table starts with. */
const PIPE_TABLE = /^[^\n]*\|[^\n]*\r?\n[ \t]*\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/m;

/** Pasted text read as Markdown: it holds a table, or a reference on a line of its own. */
const pastedAsMarkdown = (text: string): boolean => PIPE_TABLE.test(text) || hasReferenceLine(text);

const inside = (at: { depth: number; node: (depth: number) => PmNode }, name: string): boolean => {
	for (let depth = at.depth; depth > 0; depth--) if (at.node(depth).type.name === name) return true;
	return false;
};

export const TableKeys = Extension.create({
	name: "tableKeys",
	// Before the editor's own Enter, which would start a new paragraph.
	priority: 200,
	addKeyboardShortcuts() {
		return {
			// `| Name | Role |` and Enter: the line becomes the header of a table, and the caret waits in the row under it.
			Enter: () => {
				const view = this.editor.view;
				const state = this.editor.state;
				const at = state.selection.$from;
				if (!state.selection.empty || at.depth !== 1 || at.parentOffset !== at.parent.content.size) return false;
				const pos = at.before(1);
				const change = tableFromLine(state.doc, pos);
				if (!change) return false;
				const tr = state.tr;
				for (const step of change.tr.steps) tr.step(step);
				const table = tr.doc.nodeAt(pos);
				if (table) tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1 + table.firstChild!.nodeSize + 1)));
				view.dispatch(tr.scrollIntoView());
				return true;
			},
		};
	},
	addProseMirrorPlugins() {
		return [
			new Plugin({
				props: {
					// Markdown with a table or a reference card in it, pasted as text, is read as Markdown. (A table copied from a page comes as HTML and needs no help.)
					handlePaste: (view, event) => {
						const data = event.clipboardData;
						const text = data?.getData("text/plain") ?? "";
						const at = view.state.selection.$from;
						if (!view.editable || !pastedAsMarkdown(text) || /<table[\s>]/i.test(data?.getData("text/html") ?? "") || at.parent.type.spec.code || inside(at, "table")) return false;
						let parsed: PmNode;
						try {
							// Read with the document's schema, then made nodes of this editor's own.
							parsed = view.state.schema.nodeFromJSON(markdownToNode(text).toJSON());
						} catch {
							return false;
						}
						let block = false;
						parsed.forEach((child) => (block ||= child.type.name === "table" || child.type.name === "reference"));
						if (!block) return false;
						event.preventDefault();
						view.dispatch(view.state.tr.replaceSelection(new Slice(parsed.content, 0, 0)).scrollIntoView());
						return true;
					},
				},
			}),
		];
	},
});

const tintOf = (person: Record<string, unknown>) => (isPersonColor(person.tint) ? person.tint : "var(--accent-text)");

/** Other people's carets and selections, each in their colour. */
export function collabCarets(provider: DocProvider, user: { name: string; color: string }) {
	return CollaborationCaret.configure({
		provider,
		// No `color`: other clients read `tint`, which is one of our own tokens.
		user: { name: user.name, tint: user.color },
		render: (person) => {
			const caret = document.createElement("span");
			caret.className = "collab-caret";
			caret.style.setProperty("--caret", tintOf(person));
			const label = document.createElement("span");
			label.className = "collab-caret-label";
			label.textContent = String(person.name ?? "");
			caret.append(label);
			return caret;
		},
		selectionRender: (person) => ({ class: "collab-selection", style: `--caret:${tintOf(person)}` }),
	});
}
