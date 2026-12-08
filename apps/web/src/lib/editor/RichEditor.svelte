<script lang="ts" module>
	export type AppendKind = "text" | "heading" | "list" | "todo";

	const APPEND: Record<AppendKind, Record<string, unknown>> = {
		text: { type: "paragraph" },
		heading: { type: "heading", attrs: { level: 2 } },
		list: { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph" }] }] },
		todo: { type: "taskList", content: [{ type: "taskItem", attrs: { checked: false }, content: [{ type: "paragraph" }] }] },
	};

	/** `https://` is assumed when no scheme is typed; only web addresses become links. */
	function linkHref(input: string): string | null {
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
	const BLOCK_OP = "blockOp";

	interface BlockMarked {
		pos: number;
		mode: "menu" | "drag";
	}

	/** The block whose menu is open, or that is being dragged: drawn picked out, or faded. */
	const blockMark = new PluginKey<BlockMarked | null>("blockMark");
	const BlockMark = Extension.create({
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
	const EditingBlock = Extension.create({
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
	function notePlaceholders(words: () => NotePlaceholders | null | undefined) {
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
	function caretPlaceholder(text: () => string | null | undefined) {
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

	const carriesFiles = (event: DragEvent): boolean => [...(event.dataTransfer?.types ?? [])].includes("Files");
</script>

<script lang="ts">
	import { tick, untrack } from "svelte";
	import { Editor, Extension } from "@tiptap/core";
	import Collaboration, { isChangeOrigin } from "@tiptap/extension-collaboration";
	import CollaborationCaret from "@tiptap/extension-collaboration-caret";
	import { yUndoPluginKey } from "@tiptap/y-tiptap";
	import { Slice, type Node as PmNode, type Schema } from "@tiptap/pm/model";
	import { NodeSelection, Plugin, PluginKey, Selection, TextSelection } from "@tiptap/pm/state";
	import { Transform } from "@tiptap/pm/transform";
	import { Decoration, DecorationSet } from "@tiptap/pm/view";
	import type * as Y from "yjs";
	import {
		blockAround,
		blockAt,
		blockLabel,
		deleteBlock,
		docExtensions,
		duplicateBlock,
		editTable,
		gapAfter,
		gapBelow,
		insertBlocks,
		KIND_GLYPH,
		KIND_LABEL,
		kindOf,
		markdownToNode,
		moveBlock,
		decisionsAttrs,
		moveIntoCards,
		schemaAttrs,
		referenceNode,
		referenceOf,
		relocate,
		soleLink,
		soleMention,
		stepBlock,
		tableFromLine,
		tableSize,
		TEXT_KINDS,
		toggleLinkCard,
		toggleReferenceCard,
		turnInto,
		type BlockChange,
		type Reference,
		type TextKind,
		unlinkedKey,
		viewBlockAttrs,
		viewBlockOf,
	} from "@yard/shared/doc";
	import type { DocProvider } from "@yard/shared/realtime";
	import { cx, Icon, Popover, portal, Picker, referenceRows } from "@yard/shared/ui";
	import { attachmentFor, attachmentViews, linkClicks, openAttachment, type EditorFiles } from "./attachments.svelte.ts";
	import { schemaViews } from "./schema-views.svelte.ts";
	import { viewBlockViews } from "./view-blocks.svelte.ts";
	import { viewRegistry } from "#lib/views/registry.svelte.ts";
	import { BlockDnd, type BlockZone, type ScreenPoint } from "./block-dnd.svelte.ts";
	import { CriteriaNotes, setCriteriaNotes, type NoteCriterion } from "./criteria-notes.ts";
	import { cardPlace, quoteOf, type SelectionActions } from "./selection-actions.ts";
	import { ProposedEdits, setProposedEdits, type ProposedEdit } from "./proposed-edits.ts";
	import { DiscussedPassages, setDiscussedPassages, type DiscussedPassage } from "./discussed-passages.ts";
	import { blockAtPoint, firstLineHeight, nearestGap, type BlockBox } from "./block-view.ts";
	import BlockMenu, { type BlockMenuTarget } from "./BlockMenu.svelte";
	import { isPersonColor } from "./caret.ts";
	import { githubLinkViews } from "./github-links.svelte.ts";
	import { blockIdChips } from "./block-ids.ts";
	import { fileDrop } from "./file-drop.ts";
	import { referenceViews, type EditorReferences, type ReferenceOption, type ReferenceScope } from "./references.svelte.ts";
	import { dayLabel, readDay } from "#lib/calendar/days.ts";
	import { cardsAround, cardsPosOf, pageNodes, pageViews, placedKeys, type EditorPage, type PageNodeInfo } from "./page-views.svelte.ts";
	import { baseType, carriesItems, CONTEXT_ITEM, docNodeOf, dragKinds, itemOfWorkRef, readDrop, refsOfContext, type DocNodeDraft, type DragItem } from "@yard/shared/ui";

	interface Props {
		/** The collaborative text this editor shows and edits. */
		fragment: Y.XmlFragment;
		/** Live connection of the document; its awareness carries other people's carets. Null for a read-only copy. */
		provider: DocProvider | null;
		/** `color` is a CSS value (see `personColor`). */
		user: { name: string; color: string };
		editable: boolean;
		/** Smaller type, for notes on the canvas. */
		compact?: boolean;
		/** Said by the whole text while it is empty. */
		placeholder?: string;
		/** Said by an empty title and the empty line under it instead (a note): see `placeholderFor`. */
		placeholders?: NotePlaceholders | null;
		/** The caret goes into the first line once the editor is made (a note just added, into its title). */
		autofocus?: boolean;
		/** The text field's accessible name: "Note", "Spec". */
		label?: string;
		/**
		 * The person may change the document, even while `editable` is off (a
		 * note on the canvas that is not being typed in): blocks can then still
		 * be moved by their handle and files dropped in. Defaults to `editable`.
		 */
		writable?: boolean;
		/** A handle beside each block: drag to move it, click for its options. On unless turned off. */
		blocks?: boolean;
		/** A "+" beside the handle that adds a block below. Needs a wider margin, so only where there is room. */
		plus?: boolean;
		/** Showing and uploading workspace files. Without it attachments show as cards and none can be added. */
		files?: EditorFiles | null;
		/**
		 * Looking up, opening and picking the things a reference points at (a
		 * spec beside its canvas). With it, blocks and repositories can be
		 * referenced, and a file that is added becomes a reference to it, not an
		 * attachment. Without it references show as their label.
		 */
		references?: EditorReferences | null;
		/** Shared by the editors a block can be dragged between (see `block-dnd.svelte.ts`). */
		dnd?: BlockDnd | null;
		/**
		 * A doc of a board: blocks placed in it are drawn as the blocks themselves, each top-level block has a tick box
		 * in the margin, "/" offers Blocks, and files and side-nav rows dropped in are placed by the board.
		 */
		page?: EditorPage | null;
		/** Edits an agent proposes to this doc, shown where they would land (`proposed-edits.ts`). */
		proposedEdits?: readonly ProposedEdit[];
		/** A spec's open acceptance criteria: each unticked one shows its `Open:` reason, or its base-branch block, beside it (`criteria-notes.ts`). */
		criteria?: readonly NoteCriterion[] | null;
		/** Comment, Task and Start a project in the selection menu (a doc). A thing made is put as a card under the selection. */
		selectionActions?: SelectionActions | null;
		/** Passages a conversation quoted: marked, with a pill that opens it there (`discussed-passages.ts`). */
		discussed?: readonly DiscussedPassage[] | null;
		/** A block was changed through its handle while `editable` was off: the host should start editing here. */
		onactivate?: () => void;
		/** Files are being dragged over this editor, which will take them. */
		onfilesover?: () => void;
		onfocus?: () => void;
		onblur?: () => void;
	}

	let { fragment, provider, user, editable, compact = false, placeholder, placeholders = null, autofocus = false, label = "Text", writable, blocks = true, plus = false, files = null, references = null, page = null, dnd = null, proposedEdits, criteria = null, selectionActions = null, discussed = null, onactivate, onfilesover, onfocus, onblur }: Props = $props();

	const canWrite = $derived(writable ?? editable);
	const showBlocks = $derived(blocks && canWrite);
	const canAttach = $derived(canWrite && !!files);
	const canReference = $derived(canWrite && !!references);
	/** Room left of the text for the handle (and the "+"): the editor reaches that far into its container's padding. */
	const gutter = $derived(compact ? 14 : page ? 50 : plus ? 42 : 22);
	/** A doc's tick box sits between the handle and the text. */
	const TICK = 24;
	const gripSize = $derived(compact ? { w: 14, h: 20, icon: 12 } : { w: 18, h: 24, icon: 14 });
	const ownDnd = new BlockDnd();
	const drags = $derived(dnd ?? ownDnd);
	/** No hover on this device (a touch screen): the handle follows the caret instead. */
	const touch = typeof matchMedia === "function" && matchMedia("(hover: none)").matches;

	let wrapper = $state<HTMLDivElement>(); // ui-state: the wrapper's element
	let grip = $state<HTMLButtonElement>(); // ui-state: the drag handle's element
	let picker = $state<HTMLInputElement>(); // ui-state: the hidden file input's element
	let mount = $state<HTMLDivElement>(); // ui-state: the element the editor is mounted in
	let menu = $state<HTMLDivElement>(); // ui-state: the block menu's element
	let editor = $state.raw<Editor | null>(null); // ui-state: the editor widget mounted here
	let empty = $state(true); // ui-state: the editor shows its placeholder
	/** Where the bubble menu goes (viewport px), while text is selected. */
	let bubble = $state.raw<{ left: number; top: number } | null>(null); // ui-state: where the selection bubble shows
	let marks = $state.raw({ bold: false, italic: false, code: false, link: false }); // ui-state: the marks of the selection, for the bubble's buttons
	let linkOpen = $state(false); // ui-state: the link field is open
	/** A selection action is making its thing: its buttons wait. */
	let selectionBusy = $state(false); // ui-state: a selection action is under way

	/**
	 * A selection action: Comment is handed the quote; Task and Start a project make their thing, and its card goes on its
	 * own line under the block the selection ended in, in one transaction, so one Undo takes the card away but not the thing.
	 */
	async function selectionAction(kind: "comment" | "quote" | "task" | "project"): Promise<void> {
		const instance = editor;
		const actions = selectionActions;
		if (!instance || !actions || selectionBusy) return;
		const { from, to } = instance.state.selection;
		const quote = quoteOf(instance.state.doc.textBetween(from, to, "\n", " "));
		if (!quote) return;
		if (kind === "comment") return actions.comment?.(quote);
		if (kind === "quote") {
			bubble = null;
			return actions.quote?.(quote);
		}
		const make = actions[kind];
		if (!make) return;
		selectionBusy = true;
		bubble = null;
		let ref: Awaited<ReturnType<typeof make>>;
		try {
			ref = await make(quote);
		} finally {
			selectionBusy = false;
		}
		if (!ref || instance.isDestroyed || !instance.isEditable) return;
		const card = referenceNode(instance.schema, ref);
		if (!card) return;
		// Under the block the selection ended in (`cardPlace` keeps it inside a doc that shrank while a dialog was open).
		const at = cardPlace(instance.state.doc, to);
		// Its own Undo step: typing just before must not be merged into it, so one Undo takes only the card away.
		yUndoPluginKey.getState(instance.state)?.undoManager?.stopCapturing();
		const tr = instance.state.tr.insert(at, card);
		instance.view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(at + card.nodeSize, tr.doc.content.size)))).scrollIntoView());
		instance.view.focus();
	}
	let linkValue = $state(""); // ui-state: the link field's draft

	/**
	 * A view must never write. While the editor is not editable only changes
	 * that arrive from the shared document are let through, so plugins that
	 * tidy the document (a trailing paragraph, say) stay quiet for readers.
	 */
	const ReadOnlyGuard = Extension.create({
		name: "readOnlyGuard",
		addProseMirrorPlugins() {
			return [new Plugin({ filterTransaction: (transaction) => this.editor.isEditable || !transaction.docChanged || isChangeOrigin(transaction) || (transaction.getMeta(BLOCK_OP) === true && canWrite) })];
		},
	});

	// ── "/" at the start of an empty line: pick what the block becomes; after a word: a mention ──────

	interface SlashOption {
		id: TextKind | "divider" | "schema" | "attach" | "ref-block" | "ref-repo" | `blocks:${BlockItem}` | `view:${string}`;
		label: string;
		glyph: string;
		/** A doc's Blocks: a line saying what it is. */
		description?: string;
		section?: "Blocks";
		/** A word after it, for a block that is new: "New". */
		badge?: string;
	}

	/** What "/" offers in a doc, under Blocks. */
	type BlockItem = "decisions" | "schema" | "cards" | "image" | "file" | "code" | "link" | "project" | "canvas" | "table";
	const BLOCK_ITEMS: { id: BlockItem; label: string; glyph: string; description: string; badge?: string }[] = [
		{ id: "decisions", label: "Decisions", glyph: "K:V", description: "Key, value, state and why, one row each", badge: "New" },
		{ id: "schema", label: "Schema", glyph: "⊟", description: "Tables and their fields: type, constraints and a note", badge: "New" },
		{ id: "cards", label: "Cards", glyph: "▦", description: "A group of files and notes that wraps, three to a row" },
		{ id: "image", label: "Image or video", glyph: "▣", description: "From Images, or upload" },
		{ id: "file", label: "File", glyph: "▤", description: "A PDF, doc or sheet, with a preview" },
		{ id: "code", label: "Code from a repository", glyph: "</>", description: "A file or some lines of it" },
		{ id: "link", label: "Link", glyph: "↗", description: "A web page as a card" },
		{ id: "project", label: "Project", glyph: "◫", description: "Its progress, from Projects" },
		{ id: "canvas", label: "Canvas", glyph: "⊡", description: "A canvas of this workspace, or a new one, to quick view in place" },
		{ id: "table", label: "Table", glyph: "⊞", description: "Rows and columns" },
	];

	/**
	 * The open slash menu: the "/…" typed (`from`..`to`), what follows the "/", and where the caret is on screen. `pos` is
	 * the paragraph's when the "/…" is all it holds: only then can the line become a block.
	 */
	let slash = $state.raw<{ pos: number | null; from: number; to: number; query: string; left: number; top: number } | null>(null); // ui-state: the slash menu that is open
	let slashIndex = $state(0); // ui-state: the slash menu row highlighted
	let slashPanel = $state<HTMLDivElement>(); // ui-state: the slash menu's element
	/** A "/…" whose menu was closed with Escape stays closed until it changes. */
	let slashClosed: string | null = null;

	const slashOptions = $derived.by((): SlashOption[] => {
		const query = slash?.query.trim().toLowerCase() ?? "";
		const all: SlashOption[] = [
			...(page && canReference ? BLOCK_ITEMS.map((item) => ({ id: `blocks:${item.id}` as const, label: item.label, glyph: item.glyph, description: item.description, section: "Blocks" as const, ...(item.badge ? { badge: item.badge } : {}) })) : []),
			// Mods' views for docs (the `doc.block` slot): each a block drawn live in the doc.
			...(page && canReference ? viewRegistry.forSlot("doc.block").map((entry) => ({ id: `view:${entry.key}` as const, label: entry.view.title, glyph: "◧", description: `From the ${entry.mod} mod`, section: "Blocks" as const })) : []),
			...TEXT_KINDS.map((kind) => ({ id: kind, label: KIND_LABEL[kind], glyph: KIND_GLYPH[kind] })),
			{ id: "divider", label: "Divider", glyph: "—" },
			// A doc offers it under Blocks; a spec or a note, where plans write their tables, offers it here.
			...(page && canReference ? [] : [{ id: "schema" as const, label: "Schema", glyph: "⊟" }]),
			...(canAttach ? [{ id: "attach" as const, label: "Image or file", glyph: "+" }] : []),
			...(canReference
				? [
						{ id: "ref-block" as const, label: "Reference a block…", glyph: "↗" },
						{ id: "ref-repo" as const, label: "Mention a repository…", glyph: "@" },
					]
				: []),
		];
		// A doc's own picker covers images and files: "Image or file" would only upload around the library.
		const inDoc = page ? all.filter((option) => option.id !== "attach" && option.id !== "ref-block") : all;
		// After other text on the line only a mention fits: the rest would turn the whole line into something else.
		const shown = slash?.pos === null ? inDoc.filter((option) => option.id === "ref-repo") : inDoc;
		return query ? shown.filter((option) => option.label.toLowerCase().includes(query)) : shown;
	});

	// The arrows can walk past what fits: the chosen row stays in view.
	$effect(() => {
		const index = slashIndex;
		slashPanel?.querySelectorAll("[role='option']")[index]?.scrollIntoView({ block: "nearest" });
	});

	/**
	 * "/" and a few letters up to the caret, at the start of a line or after a space, in text that is not code. The menu
	 * offers blocks only when they are all a paragraph of the document itself holds; elsewhere it offers mentions.
	 */
	function slashAt(instance: Editor): typeof slash {
		if (!showBlocks || !instance.isEditable || !instance.isFocused) return null;
		const selection = instance.state.selection;
		const at = selection.$from;
		const paragraph = at.parent;
		const typed = selection.empty && paragraph.isTextblock && !paragraph.type.spec.code && !at.marks().some((mark) => mark.type.name === "code") ? /(?:^|\s)\/([\w -]{0,20})$/.exec(paragraph.textBetween(0, at.parentOffset, undefined, "\ufffc")) : null;
		if (!typed) {
			slashClosed = null;
			return null;
		}
		const query = typed[1] ?? "";
		const from = at.pos - query.length - 1;
		const key = `${from}/${query}`;
		if (slashClosed === key) return null;
		slashClosed = null;
		const alone = at.depth === 1 && paragraph.type.name === "paragraph" && paragraph.childCount === 1 && paragraph.textContent === `/${query}` && at.parentOffset === paragraph.content.size;
		const caret = instance.view.coordsAtPos(at.pos);
		if (slash?.query !== query) slashIndex = 0;
		return { pos: alone ? at.before(1) : null, from, to: at.pos, query, left: caret.left, top: caret.bottom };
	}

	/** A schema to start from: one unnamed table with one empty field. */
	const newSchema = (schema: Schema) => schema.nodes.schemaBlock!.create(schemaAttrs([{ name: "", note: "", fields: [{ name: "", type: "", constraints: "", note: "" }] }]));

	function chooseSlash(option: SlashOption | undefined): void {
		const instance = editor;
		const open = slash;
		if (!instance || !open || !option) return;
		slash = null;
		const doc = instance.state.doc;
		if (open.pos === null) {
			// After other text: only the "/…" goes, and the mention is put where it was.
			if (option.id !== "ref-repo") return;
			const tr = new Transform(doc);
			tr.delete(open.from, open.to);
			if (!apply({ tr, pos: open.from }, false)) return;
			openPicker("repo", { kind: "range", from: open.from, to: open.from, inline: true }, { left: open.left, top: open.top });
			return;
		}
		const paragraph = doc.nodeAt(open.pos);
		if (!paragraph || paragraph.type.name !== "paragraph") return;
		// The "/…" goes, then the now empty paragraph becomes what was chosen: one step.
		const tr = new Transform(doc);
		tr.delete(open.pos + 1, open.pos + 1 + paragraph.content.size);
		let pos = open.pos;
		if (option.id.startsWith("view:")) {
			const block = viewBlockOf({ view: option.id.slice(5), label: option.label });
			if (!block) return;
			const made = instance.schema.nodes.viewBlock!.create(viewBlockAttrs(block));
			tr.replaceWith(open.pos, open.pos + 2, [made, instance.schema.nodes.paragraph!.create()]);
			apply({ tr, pos: open.pos + made.nodeSize });
			return;
		}
		if (option.id === "schema") {
			const made = newSchema(instance.schema);
			tr.replaceWith(open.pos, open.pos + 2, [made, instance.schema.nodes.paragraph!.create()]);
			apply({ tr, pos: open.pos + made.nodeSize });
			return;
		} else if (option.id === "divider") {
			tr.replaceWith(open.pos, open.pos + 2, [instance.schema.nodes.horizontalRule!.create(), instance.schema.nodes.paragraph!.create()]);
			pos = open.pos + 1;
		} else if (option.id.startsWith("blocks:")) {
			const item = option.id.slice(7) as BlockItem;
			const schema = instance.schema;
			if (item === "schema") {
				const made = newSchema(schema);
				tr.replaceWith(open.pos, open.pos + 2, [made, schema.nodes.paragraph!.create()]);
				apply({ tr, pos: open.pos + made.nodeSize });
				return;
			}
			if (item === "decisions") {
				// One empty row to start from, open until someone settles it.
				const made = schema.nodes.decisions!.create(decisionsAttrs([{ key: "", value: "", state: "open", why: "" }]));
				tr.replaceWith(open.pos, open.pos + 2, [made, schema.nodes.paragraph!.create()]);
				apply({ tr, pos: open.pos + made.nodeSize });
				return;
			}
			if (item === "cards" || item === "table") {
				const made =
					item === "cards"
						? schema.nodes.cards!.create()
						: schema.nodes.table!.create(null, [
								schema.nodes.tableRow!.create(null, [schema.nodes.tableHeader!.create(null, schema.nodes.paragraph!.create()), schema.nodes.tableHeader!.create(null, schema.nodes.paragraph!.create())]),
								schema.nodes.tableRow!.create(null, [schema.nodes.tableCell!.create(null, schema.nodes.paragraph!.create()), schema.nodes.tableCell!.create(null, schema.nodes.paragraph!.create())]),
							]);
				tr.replaceWith(open.pos, open.pos + 2, [made, schema.nodes.paragraph!.create()]);
				apply({ tr, pos: item === "table" ? open.pos + 3 : open.pos + made.nodeSize });
				return;
			}
			if (!apply({ tr, pos }, false)) return;
			const line = instance.state.doc.nodeAt(open.pos);
			if (line) openPicker(`kind:${item}`, { kind: "replace", pos: open.pos, node: line, inline: false }, { left: open.left, top: open.top });
			return;
		} else if (option.id === "ref-block" || option.id === "ref-repo") {
			// The line is emptied now; what is picked takes its place.
			if (!apply({ tr, pos }, false)) return;
			const line = instance.state.doc.nodeAt(open.pos);
			if (line) openPicker(option.id === "ref-block" ? "block" : "repo", { kind: "replace", pos: open.pos, node: line, inline: option.id === "ref-repo" }, { left: open.left, top: open.top });
			return;
		} else if (option.id !== "attach" && option.id !== "paragraph") {
			const turned = turnInto(tr.doc, open.pos, option.id as TextKind);
			if (turned) {
				for (const step of turned.tr.steps) tr.step(step);
				pos = turned.pos;
			}
		}
		apply({ tr, pos });
		if (option.id === "attach") {
			// The picture takes the empty line's place: it goes right above it.
			pickerGap = open.pos;
			picker?.click();
		}
	}

	const SlashKeys = Extension.create({
		name: "slashKeys",
		// Before the editor's own keys: while the menu is open, Enter chooses and the arrows move in it.
		priority: 1000,
		addProseMirrorPlugins() {
			return [
				new Plugin({
					props: {
						handleKeyDown: (_view, event) => {
							if (!slash || slashOptions.length === 0) return false;
							const count = slashOptions.length;
							if (event.key === "ArrowDown") slashIndex = (slashIndex + 1) % count;
							else if (event.key === "ArrowUp") slashIndex = (slashIndex - 1 + count) % count;
							else if (event.key === "Enter" || event.key === "Tab") chooseSlash(slashOptions[Math.min(slashIndex, count - 1)]);
							else if (event.key === "Escape") {
								// Only the menu closes: whatever the editor sits in (the canvas) does not also take the key.
								event.stopPropagation();
								slashClosed = `${slash.from}/${slash.query}`;
								slash = null;
							} else return false;
							return true;
						},
					},
				}),
			];
		},
	});

	/** The handle's menu and "move" without a pointer: for the block the caret is in. */
	const BlockKeys = Extension.create({
		name: "blockKeys",
		addKeyboardShortcuts() {
			const step = (direction: -1 | 1) => () => {
				const state = this.editor.state;
				const block = showBlocks ? blockAround(state.doc, state.selection.head) : null;
				return !!block && apply(stepBlock(state.doc, block.pos, direction));
			};
			return {
				"Mod-/": () => {
					const instance = this.editor;
					const block = showBlocks ? blockAround(instance.state.doc, instance.state.selection.head) : null;
					const dom = block ? instance.view.nodeDOM(block.pos) : null;
					if (!block || !(dom instanceof HTMLElement)) return false;
					pointer = null;
					place(instance, { ...block, rect: dom.getBoundingClientRect() });
					held = { pos: block.pos, node: block.node };
					menuOpen = true;
					mark("menu");
					return true;
				},
				"Mod-Shift-ArrowUp": step(-1),
				"Mod-Shift-ArrowDown": step(1),
			};
		},
	});

	/**
	 * Files dropped from the computer are uploaded by the drop handler on the wrapper (`filesDropped`): the editor must
	 * not also type the `file://` addresses the drag carries. A drag that brings only such addresses has no bytes to upload.
	 */
	const FileDrop = Extension.create({
		name: "fileDrop",
		addProseMirrorPlugins() {
			return [
				new Plugin({
					props: {
						handleDrop: (_view, event) => {
							const kind = fileDrop((event as DragEvent).dataTransfer);
							if (kind === "refuse") {
								const why = "This file could not be read from your computer, only its address. Drag it in from your file manager instead.";
								if (page?.notice) page.notice(why);
								else files?.failed?.("file", new Error(why));
							}
							return kind !== "text";
						},
					},
				}),
			];
		},
	});

	/** Files pasted into the text become attachments below the block the caret is in. */
	const FilePaste = Extension.create({
		name: "filePaste",
		addProseMirrorPlugins() {
			return [
				new Plugin({
					props: {
						handlePaste: (view, event) => {
							const data = event.clipboardData;
							// A thing copied in the app (a row, a tab, a block) lands after the caret's block as its drop would.
							if (data && page && canWrite && carriesItems(data)) {
								const block = blockAround(view.state.doc, view.state.selection.from);
								const gap = block ? gapAfter(view.state.doc, block.pos) : view.state.doc.content.size;
								const ids = blockIdsOf(data);
								if (ids.length) page.place?.(ids, indexAt(gap));
								if (takeReferences(data, gap) || ids.length) {
									event.preventDefault();
									return true;
								}
							}
							const list = [...(data?.files ?? [])];
							// Text copied from an office document comes with a picture of itself; the text is what was meant.
							if (!data || list.length === 0 || !(canAttach || page?.files) || data.getData("text/plain") || data.getData("text/html")) return false;
							event.preventDefault();
							// A Cards block, or a card of one, is selected: the files go in among its cards.
							const into = page?.filesIntoCards ? cardsAround(view.state) : null;
							if (into) {
								page!.filesIntoCards!(list, into.index, into.at);
								return true;
							}
							const block = blockAround(view.state.doc, view.state.selection.from);
							if (page?.files) {
								page.files(list, indexAt(block ? gapAfter(view.state.doc, block.pos) : view.state.doc.content.size));
								return true;
							}
							void addFiles(list, block ? gapAfter(view.state.doc, block.pos) : view.state.doc.content.size);
							return true;
						},
					},
				}),
			];
		},
	});

	// ── Tables: typed as a row of pipes, or pasted as Markdown ──────────────

	/** A header row with a line of dashes under it: what a Markdown table starts with. */
	const PIPE_TABLE = /^[^\n]*\|[^\n]*\r?\n[ \t]*\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/m;

	const inside = (at: { depth: number; node: (depth: number) => PmNode }, name: string): boolean => {
		for (let depth = at.depth; depth > 0; depth--) if (at.node(depth).type.name === name) return true;
		return false;
	};

	const TableKeys = Extension.create({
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
						// Markdown with a table in it, pasted as text, is read as Markdown. (A table copied from a page comes as HTML and needs no help.)
						handlePaste: (view, event) => {
							const data = event.clipboardData;
							const text = data?.getData("text/plain") ?? "";
							const at = view.state.selection.$from;
							if (!view.editable || !PIPE_TABLE.test(text) || /<table[\s>]/i.test(data?.getData("text/html") ?? "") || at.parent.type.spec.code || inside(at, "table")) return false;
							let parsed: PmNode;
							try {
								// Read with the document's schema, then made nodes of this editor's own.
								parsed = view.state.schema.nodeFromJSON(markdownToNode(text).toJSON());
							} catch {
								return false;
							}
							let table = false;
							parsed.forEach((child) => (table ||= child.type.name === "table"));
							if (!table) return false;
							event.preventDefault();
							view.dispatch(view.state.tr.replaceSelection(new Slice(parsed.content, 0, 0)).scrollIntoView());
							return true;
						},
					},
				}),
			];
		},
	});

	// ── "@" where a word could start: mention a block or a repository without leaving the text ──

	/** The open mention list: where the "@…" is in the document, what was typed after the "@", and where it is on screen. */
	let at = $state.raw<{ from: number; to: number; query: string; left: number; top: number } | null>(null); // ui-state: the mention list that is open
	let atIndex = $state(0); // ui-state: the mention row highlighted
	let atBusy = $state<string | null>(null); // ui-state: a mention is being inserted
	let atPanel = $state<HTMLDivElement>(); // ui-state: the mention list's element
	/** An "@" whose list was closed with Escape stays closed while the caret is still in it. */
	let atClosed: number | null = null;

	const atOptions = $derived.by((): ReferenceOption[] => {
		const open = at;
		if (!open || !references) return [];
		const query = open.query.trim().toLowerCase();
		const all = references.options("any");
		const matches = query ? all.filter((option) => option.title.toLowerCase().includes(query)) : all;
		// "@16 Dec", "@tomorrow", "@2026-12-16": the day first, linking to the calendar (`[[date:…]]`).
		const day = query ? readDay(open.query) : null;
		const date: ReferenceOption[] = day ? [{ id: `date:${day}`, kind: "date", title: dayLabel(day), meta: day, group: "Date", ref: { kind: "date", target: day, title: dayLabel(day) } }] : [];
		return [...date, ...matches];
	});

	// Escape with the "/" menu or the "@" list open closes only that. A window the editor sits in (an expanded note) listens
	// for Escape on the document before the editor sees the key, so this listens on the window, earlier still.
	$effect(() => {
		if (!(slash && slashOptions.length) && !(at && atOptions.length)) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || !editor?.isFocused) return;
			event.stopPropagation();
			event.preventDefault();
			if (slash) {
				slashClosed = `${slash.from}/${slash.query}`;
				slash = null;
			} else if (at) {
				atClosed = at.from;
				at = null;
			}
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	});

	/**
	 * "@" and what follows it, up to the caret, where a mention could be meant:
	 * at the start of a word, in text that is not code. Anything that matches
	 * nothing (an address, a handle, "@@") is simply text: the list only shows
	 * while something matches.
	 */
	function atAt(instance: Editor): typeof at {
		if (!canReference || !instance.isEditable || !instance.isFocused) return null;
		const selection = instance.state.selection;
		const caret = selection.$from;
		const typed = selection.empty && caret.parent.isTextblock && !caret.parent.type.spec.code && !caret.marks().some((mark) => mark.type.name === "code") ? /(?:^|[\s(\[{"'“‘])@([^\s@][^@]{0,39})?$/.exec(caret.parent.textBetween(0, caret.parentOffset, undefined, "\ufffc")) : null;
		if (!typed) {
			atClosed = null;
			return null;
		}
		const query = typed[1] ?? "";
		const from = caret.pos - query.length - 1;
		if (atClosed === from) return null;
		atClosed = null;
		if (at?.query !== query) atIndex = 0;
		const place = instance.view.coordsAtPos(from);
		return { from, to: caret.pos, query, left: place.left, top: place.bottom };
	}

	/** Puts the mention where the "@…" is. A block that is not in this container yet is linked first. */
	async function chooseAt(option: ReferenceOption | undefined): Promise<void> {
		const open = at;
		const host = references;
		const instance = editor;
		if (!open || !host || !instance || !option || atBusy) return;
		atBusy = option.id;
		let ref: Reference;
		try {
			ref = option.kind === "date" ? option.ref : await host.pick(option);
		} catch (err) {
			host.failed?.(err);
			return;
		} finally {
			atBusy = null;
		}
		const chip = instance.isDestroyed || !instance.isEditable ? null : referenceNode(instance.schema, ref, true);
		if (!chip) return;
		const doc = instance.state.doc;
		// When the "@…" is no longer where it was typed (someone else wrote above it), the mention goes where the caret is.
		const still = open.to <= doc.content.size && doc.textBetween(open.from, open.to, undefined, "\ufffc") === `@${open.query}`;
		const { from, to } = still ? open : instance.state.selection;
		const tr = instance.state.tr.replaceWith(from, to, [chip, instance.schema.text(" ")]);
		instance.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, from + chip.nodeSize + 1)).scrollIntoView());
		instance.view.focus();
	}

	const AtKeys = Extension.create({
		name: "atKeys",
		// Before the editor's own keys: while the list is open, Enter chooses and the arrows move in it.
		priority: 1000,
		addProseMirrorPlugins() {
			return [
				new Plugin({
					props: {
						handleKeyDown: (_view, event) => {
							const count = atOptions.length;
							if (!at || count === 0) return false;
							if (event.key === "ArrowDown") atIndex = (atIndex + 1) % count;
							else if (event.key === "ArrowUp") atIndex = (atIndex - 1 + count) % count;
							else if (event.key === "Enter" || event.key === "Tab") void chooseAt(atOptions[Math.min(atIndex, count - 1)]);
							else if (event.key === "Escape") {
								// Only the list closes: whatever the editor sits in does not also take the key.
								event.stopPropagation();
								atClosed = at.from;
								at = null;
							} else return false;
							return true;
						},
					},
				}),
			];
		},
	});

	// The arrows can walk past what fits: the chosen row stays in view.
	$effect(() => {
		const index = atIndex;
		atPanel?.querySelectorAll("[role='option']")[index]?.scrollIntoView({ block: "nearest" });
	});

	const tintOf = (person: Record<string, unknown>) => (isPersonColor(person.tint) ? person.tint : "var(--accent-text)");

	/** Runs `fn` once the current update is over, unless the editor is gone by then. */
	function later(fn: () => void) {
		queueMicrotask(() => {
			if (editor && !editor.isDestroyed) fn();
		});
	}

	function refresh(instance: Editor) {
		empty = instance.isEmpty;
		follow(instance);
		measureTicks(instance);
		slash = slashAt(instance);
		at = atAt(instance);
		if (!instance.isEditable) {
			bubble = null;
			linkOpen = false;
			return;
		}
		marks = { bold: instance.isActive("bold"), italic: instance.isActive("italic"), code: instance.isActive("code"), link: instance.isActive("link") };
		if (linkOpen) return;
		const { from, to, empty: collapsed } = instance.state.selection;
		// Bold, italic, code and link are for text: a selected card or picture (a reference, an image) has none to format,
		// and the menu would lie over the line above it.
		if (collapsed || !instance.isFocused || instance.state.selection instanceof NodeSelection) {
			bubble = null;
			return;
		}
		const a = instance.view.coordsAtPos(from);
		const b = instance.view.coordsAtPos(to);
		bubble = { left: (Math.min(a.left, b.left) + Math.max(a.right, b.right)) / 2, top: Math.min(a.top, b.top) };
	}

	$effect(() => {
		const target = mount;
		const text = fragment;
		const live = provider;
		if (!target) return;
		const instance = untrack(
			() =>
				new Editor({
					element: { mount: target },
					editable,
					editorProps: { attributes: { "aria-label": untrack(() => label) } },
					extensions: [
						...docExtensions(),
						Collaboration.configure({ fragment: text }),
						ReadOnlyGuard,
						BlockMark,
						EditingBlock,
						BlockKeys,
						SlashKeys,
						FilePaste,
						FileDrop,
						TableKeys,
						attachmentViews(() => files, compact),
						schemaViews(),
						viewBlockViews(),
						linkClicks(() => files),
						githubLinkViews(() => files),
						blockIdChips(() => references),
						...(untrack(() => page)
							? [
									pageViews(
										() => page,
										() => references,
										() => files,
									),
									placedKeys(),
								]
							: []),
						referenceViews(
							() => references,
							() => files,
							compact,
						),
						AtKeys,
						notePlaceholders(() => placeholders),
						caretPlaceholder(() => (page ? placeholder : null)),
						...(untrack(() => criteria) ? [CriteriaNotes] : []),
						...(untrack(() => proposedEdits) ? [ProposedEdits] : []),
						...(untrack(() => discussed) ? [DiscussedPassages] : []),
						...(live
							? [
									CollaborationCaret.configure({
										provider: live,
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
									}),
								]
							: []),
					],
					// Focus and blur can fire while Svelte updates the page (the focused editor's node is taken out), when state
					// must not be written: what they change waits for the update to finish.
					onTransaction: ({ editor: e, transaction }) => (transaction.getMeta("focus") || transaction.getMeta("blur") ? later(() => refresh(e)) : refresh(e)),
					onFocus: ({ editor: e }) =>
						later(() => {
							refresh(e);
							onfocus?.();
						}),
					onBlur: ({ editor: e, event }) => {
						// Focus moving into the bubble menu (its link field) is not leaving the editor.
						if (event.relatedTarget instanceof Node && menu?.contains(event.relatedTarget)) return;
						later(() => {
							refresh(e);
							onblur?.();
						});
					},
				}),
		);
		editor = instance;
		empty = instance.isEmpty;
		// After the page has settled (a menu that was chosen from gives its focus back first).
		const focusing = untrack(() => autofocus && editable) ? requestAnimationFrame(() => instance.isDestroyed || instance.commands.focus("start")) : 0;
		return () => {
			cancelAnimationFrame(focusing);
			instance.destroy();
			editor = null;
			bubble = null;
			linkOpen = false;
			handle = null;
			line = null;
			slash = null;
			at = null;
			closePicker(false);
			release();
		};
	});

	$effect(() => {
		const instance = editor;
		const edits = proposedEdits;
		if (instance && edits && !instance.isDestroyed) untrack(() => setProposedEdits(instance.view, edits));
	});

	// The passages conversations discuss, as their links change.
	$effect(() => {
		const instance = editor;
		const passages = discussed;
		if (instance && passages && !instance.isDestroyed) untrack(() => setDiscussedPassages(instance.view, passages));
	});

	// The project's open criteria, as they change: drawn beside their checkboxes.
	$effect(() => {
		const instance = editor;
		const open = criteria;
		if (instance && open && !instance.isDestroyed) untrack(() => setCriteriaNotes(instance.view, open));
	});

	// The right to write can go while a block is held (the runner went offline): the block is let go.
	$effect(() => {
		if (!showBlocks) untrack(release);
	});

	$effect(() => {
		const instance = editor;
		const on = editable;
		if (!instance || instance.isEditable === on) return;
		instance.setEditable(on, false);
		untrack(() => refresh(instance));
	});

	// The selection moves on screen when something scrolls or zooms under it.
	$effect(() => {
		const instance = editor;
		if (!(bubble || slash || at) || !instance) return;
		let frame = 0;
		const follow = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(() => refresh(instance));
		};
		window.addEventListener("scroll", follow, true);
		window.addEventListener("wheel", follow, true);
		window.addEventListener("resize", follow);
		return () => {
			cancelAnimationFrame(frame);
			window.removeEventListener("scroll", follow, true);
			window.removeEventListener("wheel", follow, true);
			window.removeEventListener("resize", follow);
		};
	});

	/** Puts the caret in the text: at a point on screen (client px) when given, else at the end. */
	/** Folds (or unfolds) every embedded prototype of the page: one change, so it is one undo. */
	export function collapseEmbeds(collapse: boolean): void {
		const instance = editor;
		if (!instance || !canWrite) return;
		const tr = instance.state.tr;
		instance.state.doc.forEach((node, offset) => {
			if (node.type.name === "reference" && node.attrs.kind === "block" && !!node.attrs.collapsed !== collapse && instance.view.nodeDOM(offset) instanceof HTMLElement && (instance.view.nodeDOM(offset) as HTMLElement).querySelector('[data-doc-embed="prototype"]')) {
				tr.setNodeMarkup(offset, undefined, { ...node.attrs, collapsed: collapse });
			}
		});
		if (tr.steps.length) instance.view.dispatch(tr);
	}

	/**
	 * The × of a doc's Context chip: every card, embed and inline mention of the page that points at one of `refs`
	 * (`kind` and `target` as the nodes keep them) goes, in one change, so one undo brings them all back. Returns how
	 * many went.
	 */
	export function removeReferences(refs: readonly { kind: string; target: string }[]): number {
		const instance = editor;
		if (!instance || !canWrite || !refs.length) return 0;
		const hits: { from: number; to: number }[] = [];
		instance.state.doc.descendants((node, pos) => {
			if (node.type.name !== "reference" && node.type.name !== "mention") return true;
			if (refs.some((ref) => ref.kind === node.attrs.kind && ref.target === node.attrs.target)) hits.push({ from: pos, to: pos + node.nodeSize });
			return false;
		});
		if (!hits.length) return 0;
		const tr = instance.state.tr;
		for (const hit of hits.reverse()) tr.delete(hit.from, hit.to);
		instance.view.dispatch(tr);
		return hits.length;
	}

	export function focus(at?: { x: number; y: number } | null): void {
		const instance = editor;
		if (!instance) return;
		if (editable && !instance.isEditable) instance.setEditable(true, false);
		const pos = at ? instance.view.posAtCoords({ left: at.x, top: at.y })?.pos : undefined;
		instance.commands.focus(pos ?? "end");
	}

	/** Adds an empty paragraph, heading, list or to-do at the end and puts the caret in it. */
	export function append(kind: AppendKind): void {
		const instance = editor;
		if (!instance || !instance.isEditable) return;
		const doc = instance.state.doc;
		const last = doc.lastChild;
		const end = doc.content.size;
		const blank = last?.type.name === "paragraph" && last.content.size === 0;
		if (blank && kind === "text") {
			instance.commands.focus("end");
			return;
		}
		instance
			.chain()
			.insertContentAt(blank && last ? { from: end - last.nodeSize, to: end } : end, APPEND[kind])
			.focus("end")
			.run();
	}

	/**
	 * A click in the empty space under the text: the caret goes into the last line when it is an empty one, or into a
	 * new empty line added at the end, where the person can write or type "/".
	 */
	export function writeBelow(): void {
		const instance = editor;
		if (!instance) return;
		if (editable && !instance.isEditable) instance.setEditable(true, false);
		if (!instance.isEditable) return;
		const last = instance.state.doc.lastChild;
		if (last?.isTextblock && last.content.size === 0) {
			instance.commands.focus("end");
			return;
		}
		instance.chain().insertContentAt(instance.state.doc.content.size, { type: "paragraph" }).focus("end").scrollIntoView().run();
	}

	/** "Add reference" in a doc's header: a new line at the end with "/" typed in it, so the menu of what to add opens there. */
	export function slashAtEnd(): void {
		writeBelow();
		const instance = editor;
		if (instance?.isEditable) instance.chain().insertContent("/").scrollIntoView().run();
	}

	/** "Add repo" in a doc's header: the repository picker, on a new line at the end, where the mention goes. */
	export function pickRepoAtEnd(): void {
		writeBelow();
		const instance = editor;
		if (!instance?.isEditable) return;
		// After the editor has taken focus for the new line (it does so a frame later), so the picker's search keeps it.
		requestAnimationFrame(() => {
			if (instance.isDestroyed) return;
			const { from } = instance.state.selection;
			const caret = instance.view.coordsAtPos(from);
			openPicker("repo", { kind: "range", from, to: from, inline: true }, { left: caret.left, top: caret.bottom });
		});
	}

	// ── Blocks: the handle, its menu, drag and drop ─────────────────────────

	interface Held {
		pos: number;
		node: PmNode;
	}

	/** Where the handle is (px inside the wrapper) and which block it is beside. */
	let handle = $state.raw<(Held & { top: number; left: number }) | null>(null); // ui-state: where the drag handle shows
	/** The block whose menu is open or that is being dragged; the handle stays with it. */
	let held = $state.raw<Held | null>(null); // ui-state: the block whose menu is open or that is dragged
	let menuOpen = $state(false); // ui-state: the block menu is open
	/** The dragged block's label, following the pointer (viewport px). */
	let ghost = $state.raw<{ x: number; y: number; label: string } | null>(null); // ui-state: the drag ghost's position
	/** The drop line (px from the wrapper's top). */
	let line = $state.raw<{ top: number } | null>(null); // ui-state: the drop line's position
	/** Files on their way into this document. */
	let uploads = $state.raw<{ id: number; name: string; progress: number }[]>([]); // ui-state: upload progress of files dropped here
	let uploadSeq = 0;

	/** The last place the pointer was over the editor, while it is hovering (typing ends that). */
	let pointer: ScreenPoint | null = null;
	let hoverFrame = 0;
	let scrollFrame = 0;
	let press: { id: number; x: number; y: number; dragging: boolean } | null = null;
	/** Where files chosen in the picker go. */
	let pickerGap: number | null = null;

	/** The wrapper's place on screen. The canvas may be zoomed, so screen px are not CSS px: `scale` converts. */
	function frameOf(): { left: number; top: number; scale: number } | null {
		if (!wrapper) return null;
		const frame = wrapper.getBoundingClientRect();
		return { left: frame.left, top: frame.top, scale: frame.width / wrapper.offsetWidth || 1 };
	}

	function place(instance: Editor, box: BlockBox): void {
		const frame = frameOf();
		if (!frame) return;
		const first = firstLineHeight(instance.view, box);
		// Blocks of the document and the items of its lists share the margin; a nested item's handle sits beside the item.
		const left = box.depth > 1 ? Math.max(0, (box.rect.left - frame.left) / frame.scale - gripSize.w - (compact ? 0 : 18)) : gutter - gripSize.w - (page ? TICK : 0);
		handle = { pos: box.pos, node: box.node, top: (box.rect.top - frame.top + first / 2) / frame.scale - gripSize.h / 2, left };
	}

	/** Puts the handle beside the block under the pointer; on a touch screen, beside the block the caret is in. */
	function follow(instance: Editor): void {
		if (!showBlocks) {
			handle = null;
			return;
		}
		if (held) {
			syncHeld(instance);
			return;
		}
		if (drags.active) return;
		cancelAnimationFrame(hoverFrame);
		hoverFrame = requestAnimationFrame(() => {
			if (held || editor !== instance || instance.isDestroyed) return;
			if (pointer) {
				const box = blockAtPoint(instance.view, pointer.y);
				if (box) place(instance, box);
				else handle = null;
			} else if (touch && instance.isEditable && instance.isFocused) {
				const block = blockAround(instance.state.doc, instance.state.selection.head);
				const dom = block ? instance.view.nodeDOM(block.pos) : null;
				if (block && dom instanceof HTMLElement) place(instance, { ...block, rect: dom.getBoundingClientRect() });
			} else handle = null;
		});
	}

	/** The held block after the document changed: found again, or let go when it is gone. */
	function syncHeld(instance: Editor): void {
		const was = held;
		if (!was) return;
		const doc = instance.state.doc;
		const at = was.pos < doc.content.size && doc.nodeAt(was.pos) === was.node ? was : relocate(doc, was);
		if (!at) {
			queueMicrotask(release);
			return;
		}
		if (at.pos === was.pos && at.node === was.node) return;
		held = { pos: at.pos, node: at.node };
		const mode = blockMark.getState(instance.state)?.mode ?? "menu";
		// Not inside the dispatch that brought the change.
		queueMicrotask(() => {
			if (held && !instance.isDestroyed) instance.view.dispatch(instance.state.tr.setMeta(blockMark, { pos: held.pos, mode }));
		});
	}

	function mark(mode: "menu" | "drag" | null): void {
		const instance = editor;
		if (!instance || instance.isDestroyed) return;
		instance.view.dispatch(instance.state.tr.setMeta(blockMark, mode && held ? { pos: held.pos, mode } : null));
	}

	/** Lets go of the held block: the menu closes, a drag ends without a drop. */
	function release(): void {
		const dragging = press?.dragging || ghost !== null;
		const marked = held !== null;
		press = null;
		menuOpen = false;
		held = null;
		ghost = null;
		if (dragging) {
			// Only what this editor started: another one may be in the middle of a drag of its own.
			drags.active = false;
			drags.clear();
		}
		cancelAnimationFrame(scrollFrame);
		window.removeEventListener("keydown", dragKey, true);
		if (marked) mark(null);
		if (editor && !editor.isDestroyed) follow(editor);
	}

	/**
	 * Makes a change that came from a block handle, a drop or an upload: one
	 * transaction, so it reaches everyone as one step and undoes as one.
	 * With `select` the caret goes to the block afterwards and, where the text
	 * was not being edited, editing starts (that is where its undo lives).
	 */
	function apply(change: BlockChange | null, select = true, caret: "start" | "end" = "start"): boolean {
		const instance = editor;
		if (!instance || !change || !canWrite) return false;
		const tr = instance.state.tr;
		try {
			for (const step of change.tr.steps) tr.step(step);
		} catch {
			// The document changed between working the change out and making it.
			return false;
		}
		instance.view.dispatch(tr.setMeta(BLOCK_OP, true));
		if (!select) return true;
		if (!editable) onactivate?.();
		void tick().then(() => {
			if (instance.isDestroyed || !instance.isEditable) return;
			const doc = instance.state.doc;
			if (change.pos >= 0 && change.pos < doc.content.size) {
				const node = doc.nodeAt(change.pos);
				const selection =
					node && node.isAtom && NodeSelection.isSelectable(node)
						? NodeSelection.create(doc, change.pos)
						: node && caret === "end" && node.isTextblock
							? Selection.near(doc.resolve(change.pos + node.nodeSize - 1), -1)
							: Selection.near(doc.resolve(change.pos + 1), 1);
				instance.view.dispatch(instance.state.tr.setSelection(selection));
			}
			instance.view.focus();
		});
		return true;
	}

	function hover(event: PointerEvent): void {
		if (event.pointerType === "touch" || !editor) return;
		pointer = { x: event.clientX, y: event.clientY };
		follow(editor);
	}

	function unhover(): void {
		pointer = null;
		if (!held && !touch) handle = null;
	}

	// ── A doc: a tick box beside each top-level block, and what is dragged in from the side ──

	let tickRows = $state.raw<{ index: number; pos: number; top: number; info: PageNodeInfo; section: string }[]>([]); // ui-state: measured rows of the ticks column
	let tickFrame = 0;
	function measureTicks(instance: Editor): void {
		if (!page) return;
		cancelAnimationFrame(tickFrame);
		tickFrame = requestAnimationFrame(() => {
			const frame = frameOf();
			if (instance.isDestroyed || !frame) return;
			const rows: typeof tickRows = [];
			for (const entry of pageNodes(instance.state.doc)) {
				const dom = instance.view.nodeDOM(entry.pos);
				const node = instance.state.doc.nodeAt(entry.pos);
				if (!(dom instanceof HTMLElement) || !node) continue;
				const rect = dom.getBoundingClientRect();
				if (!rect.height) continue;
				const first = node.isAtom || node.type.name === "cards" ? 28 : firstLineHeight(instance.view, { pos: entry.pos, node, depth: 0, rect });
				rows.push({ ...entry, top: (rect.top - frame.top + first / 2) / frame.scale - 9 });
			}
			tickRows = rows;
		});
	}
	$effect(() => {
		const el = wrapper;
		if (!el || !page) return;
		const observer = new ResizeObserver(() => editor && measureTicks(editor));
		observer.observe(el);
		return () => observer.disconnect();
	});

	/** The top-level index a gap (a document position between blocks) is at. */
	function indexAt(gap: number): number {
		let index = 0;
		editor?.state.doc.forEach((_node, offset, i) => {
			if (offset < gap) index = i + 1;
		});
		return index;
	}

	/** What a dropped item becomes in this page (`becomes.docNode`): a block of this page's document is placed, one of another is a link card. */
	const docNodeHere = (item: DragItem) => (item.file ? null : docNodeOf(item, { sheetId: page?.sheetId?.(), slugOf: (repoId) => page?.repoSlug?.(repoId) }));
	const placed = (node: DocNodeDraft | null): boolean => node?.node === "reference" && node.attrs.kind === "block";
	/** Block ids a drop carries that are placed as themselves (a block, or a prototype, of this page's document). */
	const blockIdsOf = (data: DataTransfer | null): string[] => readDrop(data).flatMap((item) => (placed(docNodeHere(item)) ? [item.id] : []));
	const carriesBlocks = (event: DragEvent): boolean => dragKinds(event.dataTransfer?.types).items;
	/** Where a card dragged over a Cards block goes: before which card, and the line drawn there (px in the wrapper). */
	let cardLine = $state.raw<{ left: number; top: number; height: number } | null>(null); // ui-state: where a dragged card would go
	/** A Cards block held over with no card to draw the line by (it has none yet): drawn as taking it. */
	let cardsLit: HTMLElement | null = null;
	function lightCards(cards: HTMLElement | null): void {
		if (cardsLit === cards) return;
		cardsLit?.classList.remove("doc-cards-drop");
		cardsLit = cards;
		cardsLit?.classList.add("doc-cards-drop");
	}
	function clearCards(): void {
		cardLine = null;
		lightCards(null);
	}
	/** The Cards block of this page `under` is in, which card a drop at `point` goes before, and the line that shows it. */
	function cardsTarget(point: ScreenPoint, under: Element | null): { cards: HTMLElement; index: number; at: number } | null {
		const cards = under?.closest<HTMLElement>(".doc-cards") ?? null;
		const instance = editor;
		if (!cards || !instance || !wrapper?.contains(cards)) {
			clearCards();
			return null;
		}
		const frame = frameOf();
		const items = [...cards.querySelectorAll<HTMLElement>(":scope > .doc-cards-grid > .doc-card")];
		let at = items.length;
		for (const [i, item] of items.entries()) {
			const r = item.getBoundingClientRect();
			if (point.y < r.bottom && point.x < r.left + r.width / 2) {
				at = i;
				break;
			}
			if (point.y < r.top) {
				at = i;
				break;
			}
		}
		const before = items[at] ?? items.at(-1);
		if (frame && before) {
			const r = before.getBoundingClientRect();
			const x = items[at] ? r.left - 5 : r.right + 4;
			cardLine = { left: (x - frame.left) / frame.scale, top: (r.top - frame.top) / frame.scale, height: r.height / frame.scale };
		} else cardLine = null;
		lightCards(before ? null : cards);
		let index = -1;
		instance.state.doc.forEach((node, offset, i) => {
			if (node.type.name === "cards" && instance.view.nodeDOM(offset) === cards) index = i;
		});
		if (index < 0) clearCards();
		return index < 0 ? null : { cards, index, at };
	}
	const dropPoint = (event: DragEvent) => ({ x: event.clientX, y: event.clientY });

	const zone: BlockZone = {
		get element() {
			return wrapper!;
		},
		get fragment() {
			return fragment;
		},
		// Without handles (a note shown read-only on the canvas) blocks can still be dropped in, by whoever may write.
		accepts: () => canWrite && !!editor,
		aim(point) {
			const frame = frameOf();
			const gap = editor && frame ? nearestGap(editor.view, point.y) : null;
			if (!gap || !frame) return null;
			line = { top: (gap.y - frame.top) / frame.scale };
			return gap.pos;
		},
		clear() {
			line = null;
		},
		get references() {
			return canReference;
		},
		put(gap, nodes) {
			const instance = editor;
			if (!instance) return false;
			try {
				// The nodes were made with the shared schema; this editor has its own copy of it.
				return apply(insertBlocks(instance.state.doc, gap, nodes.map((node) => instance.schema.nodeFromJSON(node.toJSON()))));
			} catch {
				return false;
			}
		},
	};

	$effect(() => {
		const target = wrapper;
		const shared = drags;
		if (!target) return;
		return untrack(() => shared.register(zone));
	});

	function gripDown(event: PointerEvent): void {
		if (event.button !== 0 || !handle || !editor) return;
		// The editor keeps its focus and its selection.
		event.preventDefault();
		press = { id: event.pointerId, x: event.clientX, y: event.clientY, dragging: false };
		if (!held || held.pos !== handle.pos) {
			menuOpen = false;
			held = { pos: handle.pos, node: handle.node };
		}
		try {
			grip?.setPointerCapture(event.pointerId);
		} catch {
			// The pointer is already gone.
		}
	}

	/** What scrolls the editor (the expanded note's page, a note with a fixed height), if anything does. */
	function scroller(): HTMLElement | null {
		for (let el = wrapper?.parentElement ?? null; el && el !== document.body; el = el.parentElement) {
			if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
		}
		return null;
	}

	/** While a block is held near the top or bottom edge of a long note, the note scrolls under it. */
	function edgeScroll(): void {
		cancelAnimationFrame(scrollFrame);
		const at = ghost;
		const box = at && press?.dragging ? scroller() : null;
		if (!at || !box) return;
		const frame = box.getBoundingClientRect();
		const reach = 40;
		const speed = at.y < frame.top + reach ? -Math.ceil((frame.top + reach - at.y) / 4) : at.y > frame.bottom - reach ? Math.ceil((at.y - (frame.bottom - reach)) / 4) : 0;
		if (speed !== 0 && at.x >= frame.left && at.x <= frame.right) {
			const before = box.scrollTop;
			box.scrollTop += Math.max(-14, Math.min(14, speed));
			if (box.scrollTop !== before) aimAt(at);
		}
		scrollFrame = requestAnimationFrame(edgeScroll);
	}

	/** The Cards block of this page a held block on its own (an embed) would go into at `point`, if any. */
	function cardsForHeld(point: ScreenPoint): { cards: HTMLElement; index: number; at: number } | null {
		const instance = editor;
		const block = held;
		const embed = !!block && block.node.type.name === "reference" && block.node.attrs.kind === "block" && !!instance && instance.state.doc.resolve(block.pos).depth === 0;
		if (!page || !embed) return null;
		// The ghost by the pointer lets the pointer through: what is under it is the page.
		return cardsTarget(point, document.elementFromPoint(point.x, point.y));
	}

	function aimAt(point: ScreenPoint): void {
		if (cardsForHeld(point)) {
			drags.clear();
			return;
		}
		clearCards();
		const target = drags.aim(point);
		// No line where letting go would leave the block in its place.
		if (held && target?.zone === zone && target.gap >= held.pos && target.gap <= held.pos + held.node.nodeSize) zone.clear();
	}

	function dragKey(event: KeyboardEvent): void {
		if (event.key !== "Escape") return;
		event.preventDefault();
		event.stopPropagation();
		release();
	}

	function gripMove(event: PointerEvent): void {
		if (!press || event.pointerId !== press.id || !held || !editor) return;
		const point = { x: event.clientX, y: event.clientY };
		if (!press.dragging) {
			if (Math.hypot(point.x - press.x, point.y - press.y) < 4) return;
			press.dragging = true;
			menuOpen = false;
			drags.active = true;
			mark("drag");
			window.addEventListener("keydown", dragKey, true);
			scrollFrame = requestAnimationFrame(edgeScroll);
		}
		ghost = { ...point, label: blockLabel(held.node) };
		aimAt(point);
	}

	function gripUp(event: PointerEvent): void {
		const pressed = press;
		if (!pressed || event.pointerId !== pressed.id) return;
		press = null;
		const block = held;
		if (!pressed.dragging) {
			// A press that did not travel opens (or closes) the block's options.
			if (!block) return;
			if (menuOpen) release();
			else {
				menuOpen = true;
				mark("menu");
			}
			return;
		}
		const point = { x: event.clientX, y: event.clientY };
		const into = cardsForHeld(point);
		clearCards();
		const target = into ? null : drags.aim(point);
		const instance = editor;
		release();
		if (!block || !instance) return;
		if (into) {
			const cardsPos = cardsPosOf(instance.view, into.cards);
			if (cardsPos !== null) apply(moveIntoCards(instance.state.doc, block.pos, cardsPos, into.at));
			return;
		}
		if (target?.zone === zone) apply(moveBlock(instance.state.doc, block.pos, target.gap));
		else if (target) drags.hooks.transfer?.({ element: wrapper!, fragment, pos: block.pos }, { fragment: target.zone.fragment, gap: target.gap });
		else if (wrapper) drags.hooks.outside?.({ element: wrapper, fragment, pos: block.pos }, point);
	}

	/** Enter or Space on the handle: the same as a click. */
	function gripClick(event: MouseEvent): void {
		if (event.detail !== 0 || !handle) return;
		held = { pos: handle.pos, node: handle.node };
		menuOpen = true;
		mark("menu");
	}

	const menuTarget = $derived.by((): BlockMenuTarget | null => {
		const instance = editor;
		const block = held;
		if (!menuOpen || !instance || !block) return null;
		const doc = instance.state.doc;
		if (!blockAt(doc, block.pos)) return null;
		const type = block.node.type.name;
		return {
			kind: kindOf(doc, block.pos),
			table: tableSize(doc, block.pos),
			attachment: type === "noteImage" ? "image" : type === "noteFile" ? "file" : type === "noteLink" ? "link" : type === "reference" && references && referenceOf(block.node) ? "reference" : null,
			reference: doc.resolve(block.pos).depth !== 0 ? null : type === "reference" && referenceOf(block.node) ? "card" : soleMention(block.node) ? "inline" : null,
			linkOnly: soleLink(block.node) !== null && doc.resolve(block.pos).depth === 0,
			canMoveUp: stepBlock(doc, block.pos, -1) !== null,
			canMoveDown: stepBlock(doc, block.pos, 1) !== null,
			canAttach,
			canReference,
		};
	});

	/** Runs one of the menu's choices on the block it was opened for. */
	function act(change: (doc: PmNode, pos: number) => BlockChange | null): void {
		const instance = editor;
		const block = held;
		release();
		if (instance && block && blockAt(instance.state.doc, block.pos)) apply(change(instance.state.doc, block.pos));
	}

	function addBelow(): void {
		const instance = editor;
		const block = handle;
		if (!instance || !block) return;
		release();
		apply(insertBlocks(instance.state.doc, gapAfter(instance.state.doc, block.pos), [instance.schema.nodes.paragraph!.create()]));
	}

	/** Opens the file picker; what is chosen goes below the block the caret is in, or at the end. */
	export function attach(): void {
		const instance = editor;
		if (!instance || !canAttach) return;
		const block = instance.isFocused ? blockAround(instance.state.doc, instance.state.selection.from) : null;
		pickerGap = block ? gapAfter(instance.state.doc, block.pos) : instance.state.doc.content.size;
		picker?.click();
	}

	function attachBelow(): void {
		const instance = editor;
		const block = held;
		release();
		if (!instance || !block) return;
		pickerGap = gapAfter(instance.state.doc, block.pos);
		picker?.click();
	}

	function picked(event: Event & { currentTarget: HTMLInputElement }): void {
		const list = [...(event.currentTarget.files ?? [])];
		// Cleared so choosing the same file again fires `change`.
		event.currentTarget.value = "";
		const instance = editor;
		if (list.length && instance) void addFiles(list, pickerGap ?? instance.state.doc.content.size);
		pickerGap = null;
	}

	/**
	 * Uploads files and puts each into the document as a block, in order,
	 * starting at `gap`. The place is remembered as "below this block", so it
	 * holds while the bytes travel and other people keep writing.
	 */
	async function addFiles(list: File[], gap: number): Promise<void> {
		const instance = editor;
		const host = files;
		if (!instance || !host || !canAttach) return;
		const doc = instance.state.doc;
		let above: PmNode | null = doc.resolve(Math.min(Math.max(0, gap), doc.content.size)).nodeBefore;
		for (const file of list) {
			const id = ++uploadSeq;
			const name = file.name || "file";
			uploads = [...uploads, { id, name, progress: 0 }];
			try {
				const uploaded = await host.upload(file, (fraction) => (uploads = uploads.map((upload) => (upload.id === id ? { ...upload, progress: fraction } : upload))));
				if (instance.isDestroyed) return;
				// Beside a canvas the document points at the file; a note holds it.
				const node = references ? referenceNode(instance.schema, { kind: file.type.startsWith("image/") ? "image" : "file", target: uploaded.path, title: name }) : attachmentFor(instance.schema, file, uploaded);
				if (!node) throw new Error("The file did not arrive in the workspace.");
				references?.uploaded?.(uploaded.path, uploaded.size);
				if (!apply(insertBlocks(instance.state.doc, gapBelow(instance.state.doc, above), [node]), false)) throw new Error("The note can no longer be changed.");
				above = node;
			} catch (err) {
				host.failed?.(name, err);
			} finally {
				uploads = uploads.filter((upload) => upload.id !== id);
			}
		}
	}

	function filesOver(event: DragEvent): void {
		if (page && canWrite && editor && carriesBlocks(event)) {
			event.preventDefault();
			event.stopPropagation();
			if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
			if (cardsTarget(dropPoint(event), event.target as Element | null)) line = null;
			else zone.aim(dropPoint(event));
			return;
		}
		if (!carriesFiles(event) || !(canAttach || (page?.files && canWrite)) || !editor) return;
		// Taken here: whatever is around the editor (the canvas) does not also take them.
		event.preventDefault();
		event.stopPropagation();
		if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
		onfilesover?.();
		// Over a Cards block of a page, files go in among its cards.
		if (page?.filesIntoCards && cardsTarget(dropPoint(event), event.target as Element | null)) line = null;
		else zone.aim(dropPoint(event));
	}

	function filesLeft(event: DragEvent): void {
		if (event.relatedTarget instanceof Node && wrapper?.contains(event.relatedTarget)) return;
		line = null;
		clearCards();
	}

	/** The other objects a drop carries (a project, a doc, a canvas, a file, a branch): written in as reference cards, each refused with a reason when it cannot be. */
	function referencesOf(data: DataTransfer | null): { nodes: PmNode[]; refused: string[] } {
		const instance = editor;
		const nodes: PmNode[] = [];
		const refused: string[] = [];
		if (!instance) return { nodes, refused };
		for (const item of readDrop(data)) {
			if (item.file) continue;
			// The context box dropped as one: a group of its references, as they are now (a snapshot).
			if (baseType(item.type) === CONTEXT_ITEM) {
				const rows = refsOfContext(item).flatMap((ref) => {
					const draft = docNodeHere({ ...itemOfWorkRef(ref), data: { ...(itemOfWorkRef(ref).data ?? {}), ...(ref.ref ? { ref: ref.ref } : {}) } });
					const node = draft?.node === "reference" ? referenceNode(instance.schema, draft.attrs as unknown as Reference) : null;
					if (!node) refused.push(`${ref.label || "This"} cannot be referenced in a doc.`);
					return node ? [node] : [];
				});
				if (rows.length) nodes.push(instance.schema.nodes.refgroup!.create({ title: "Context" }, rows));
				continue;
			}
			// A store entity (a chart, a task, a mod's kind): drawn live in the doc, which becomes a place it is used.
			if (baseType(item.type) === "entity") {
				const kind = item.id.includes(":") ? item.id.slice(0, item.id.indexOf(":")) : "";
				const block = viewBlockOf({ entity: item.id, kind, label: item.label });
				if (block) {
					nodes.push(instance.schema.nodes.viewBlock!.create(viewBlockAttrs(block)));
					page?.entityPlaced?.(item.id, item.label);
				} else refused.push(`${item.label || "This"} cannot be shown in a doc.`);
				continue;
			}
			const draft = docNodeHere(item);
			if (placed(draft)) continue;
			const why = page?.refuse?.(item) ?? null;
			if (why) {
				refused.push(why);
				continue;
			}
			const node = draft?.node === "reference" ? referenceNode(instance.schema, draft.attrs as unknown as Reference) : null;
			if (node) nodes.push(node);
			else refused.push(`${item.label || "This"} cannot be referenced in a doc.`);
		}
		return { nodes, refused };
	}

	/** Puts a drop's reference cards at `gap` and tells why the others were not. Whether anything was taken. */
	function takeReferences(data: DataTransfer | null, gap: number): boolean {
		const instance = editor;
		const { nodes, refused } = referencesOf(data);
		for (const why of refused) page?.notice?.(why);
		if (!instance || !nodes.length) return false;
		return apply(insertBlocks(instance.state.doc, gap, nodes));
	}

	/** A drop that landed below the page (the empty space under the content): appended at the end. */
	export function dropAtEnd(event: DragEvent): boolean {
		if (!page || !canWrite || !editor || !carriesBlocks(event)) return false;
		event.preventDefault();
		event.stopPropagation();
		const end = editor.state.doc.content.size;
		const ids = blockIdsOf(event.dataTransfer);
		if (ids.length) page.place?.(ids, editor.state.doc.childCount);
		return takeReferences(event.dataTransfer, end) || ids.length > 0;
	}

	function filesDropped(event: DragEvent): void {
		const ids = page && canWrite && editor && carriesBlocks(event) ? blockIdsOf(event.dataTransfer) : [];
		if (page && canWrite && editor && carriesBlocks(event) && !ids.length) {
			const gap = zone.aim(dropPoint(event));
			line = null;
			if (referencesOf(event.dataTransfer).nodes.length || readDrop(event.dataTransfer).length) {
				event.preventDefault();
				event.stopPropagation();
				takeReferences(event.dataTransfer, gap ?? editor.state.doc.content.size);
				return;
			}
		}
		if (page && editor && ids.length) {
			event.preventDefault();
			event.stopPropagation();
			const into = cardsTarget(dropPoint(event), event.target as Element | null);
			clearCards();
			if (into && page.placeInCards) page.placeInCards(ids, into.index, into.at);
			else {
				const gap = zone.aim(dropPoint(event));
				line = null;
				page.place?.(ids, indexAt(gap ?? editor.state.doc.content.size));
				// What else came with the blocks is written in beside them.
				takeReferences(event.dataTransfer, gap ?? editor.state.doc.content.size);
			}
			return;
		}
		if (!carriesFiles(event) || !(canAttach || (page?.files && canWrite)) || !editor) return;
		event.preventDefault();
		event.stopPropagation();
		const list = [...(event.dataTransfer?.files ?? [])];
		const into = page?.filesIntoCards ? cardsTarget(dropPoint(event), event.target as Element | null) : null;
		clearCards();
		if (into && page?.filesIntoCards) {
			line = null;
			if (list.length) page.filesIntoCards(list, into.index, into.at);
			return;
		}
		const gap = zone.aim(dropPoint(event));
		line = null;
		if (page?.files) {
			if (list.length) page.files(list, indexAt(gap ?? editor.state.doc.content.size));
			return;
		}
		if (list.length) void addFiles(list, gap ?? editor.state.doc.content.size);
	}

	// ── References: the picker that "Reference a block…", "Mention a repository…" and "@" open ──

	/** Where what is picked goes. */
	type PickerPlace =
		/** In place of an (emptied) line; `inline`: as a mention in a line of text, else as a card. */
		| { kind: "replace"; pos: number; node: PmNode; inline: boolean }
		/** As a block below this one. */
		| { kind: "below"; above: PmNode; inline: boolean }
		/** In a line of text, in place of what is between `from` and `to` (as the "@" list does). */
		| { kind: "range"; from: number; to: number; inline: true };

	/** The open picker; `trail` holds the scopes it went through to get to `scope` (a repository, before its files). */
	let refPicker = $state.raw<{ scope: ReferenceScope; trail: ReferenceScope[]; into: PickerPlace; left: number; top: number } | null>(null); // ui-state: the reference picker that is open
	let refQuery = $state(""); // ui-state: the reference picker's search text
	let refActive = $state<string | null>(null); // ui-state: the reference row highlighted
	let refBusy = $state<string | null>(null); // ui-state: a reference is being inserted
	let refAnchor = $state<HTMLSpanElement>(); // ui-state: the reference picker's anchor element

	const refOptions = $derived.by((): ReferenceOption[] => {
		const open = refPicker;
		if (!open || !references) return [];
		const searched = references.search?.(open.scope, refQuery);
		if (searched) return searched;
		const query = refQuery.trim().toLowerCase();
		const all = references.options(open.scope);
		return query ? all.filter((option) => `${option.title} ${option.meta ?? ""}`.toLowerCase().includes(query)) : all;
	});
	const refShown = $derived(refOptions.some((option) => option.id === refActive) ? refActive : (refOptions[0]?.id ?? null));

	function openPicker(scope: ReferenceScope, into: PickerPlace, where: { left: number; top: number }): void {
		if (!canReference) return;
		refQuery = "";
		refActive = null;
		refBusy = null;
		refPicker = { scope, trail: [], into, ...where };
	}

	/** An option that leads on (a repository) was picked: the picker lists what is in it. */
	function pickerInto(scope: ReferenceScope): void {
		const open = refPicker;
		if (!open) return;
		refQuery = "";
		refActive = null;
		refPicker = { ...open, scope, trail: [...open.trail, open.scope] };
	}

	/** Back to the scope the picker came from. */
	function pickerBack(): void {
		const open = refPicker;
		if (!open?.trail.length) return;
		refQuery = "";
		refActive = null;
		refPicker = { ...open, scope: open.trail.at(-1)!, trail: open.trail.slice(0, -1) };
	}

	/** Closes the picker; with `refocus` the caret goes back into the text. */
	function closePicker(refocus = true): void {
		if (!refPicker) return;
		refPicker = null;
		refBusy = null;
		if (refocus && editor && !editor.isDestroyed && editor.isEditable) editor.view.focus();
	}

	async function pickReference(id: string): Promise<void> {
		const open = refPicker;
		const host = references;
		const instance = editor;
		const option = refOptions.find((candidate) => candidate.id === id);
		if (!open || !host || !instance || !option || refBusy) return;
		if (option.next) {
			pickerInto(option.next);
			return;
		}
		refBusy = id;
		let ref: Reference;
		try {
			// A block that is not in this container yet is linked first.
			ref = await host.pick(option);
		} catch (err) {
			if (refPicker === open) refBusy = null;
			host.failed?.(err);
			return;
		}
		if (refPicker !== open) return;
		closePicker(false);
		if (!instance.isDestroyed) insertReference(instance, ref, open.into);
	}

	function insertReference(instance: Editor, ref: Reference, into: PickerPlace): void {
		const schema = instance.schema;
		const doc = instance.state.doc;
		const node = referenceNode(schema, ref, into.inline);
		if (!node) return;
		if (into.kind === "range") {
			// When the text moved meanwhile (someone else wrote above it), the mention goes where the caret is.
			const { from, to } = into.to <= doc.content.size && doc.resolve(into.from).parent.isTextblock ? into : instance.state.selection;
			// A space after the mention, unless the text after it starts with one.
			const spaced = !/^\s/.test(doc.textBetween(to, Math.min(to + 1, doc.resolve(to).end()), undefined, "\ufffc"));
			const tr = instance.state.tr.replaceWith(from, to, spaced ? [node, schema.text(" ")] : [node]);
			instance.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, from + node.nodeSize + (spaced ? 1 : 0))).scrollIntoView());
			instance.view.focus();
			return;
		}
		// A mention stands in a line of text, with room to go on writing after it.
		const block = into.inline ? schema.nodes.paragraph!.create(null, [node, schema.text(" ")]) : node;
		let gap: number;
		if (into.kind === "replace") {
			const spot = relocate(doc, into);
			if (spot && spot.depth === 0 && spot.node.type.name === "paragraph" && spot.node.content.size === 0) {
				const tr = new Transform(doc);
				// After a card there is a line to go on writing in.
				tr.replaceWith(spot.pos, spot.pos + spot.node.nodeSize, into.inline ? [block] : [block, schema.nodes.paragraph!.create()]);
				if (apply({ tr, pos: into.inline ? spot.pos : spot.pos + block.nodeSize }, true, "end")) reveal(instance);
				return;
			}
			gap = spot ? gapAfter(doc, spot.pos) : doc.content.size;
		} else gap = gapBelow(doc, into.above);
		if (apply(insertBlocks(doc, gap, [block]), true, "end")) reveal(instance);
	}

	/** Brings what was just put in into view, once the caret is there: in a long spec it may be below the fold. */
	function reveal(instance: Editor): void {
		void tick()
			.then(tick)
			.then(() => {
				if (!instance.isDestroyed && instance.isEditable) instance.view.dispatch(instance.state.tr.scrollIntoView());
			});
	}

	/** "Reference a block below…" / "Mention a repository below…" in the block's menu. */
	function pickBelow(scope: "block" | "repo"): void {
		const block = held;
		const rect = grip?.getBoundingClientRect();
		if (!block || !rect) return;
		// The menu closes itself (and lets go of the block) right after this.
		openPicker(scope, { kind: "below", above: block.node, inline: scope === "repo" }, { left: rect.left, top: rect.bottom });
	}

	// While either list is open the host may fetch what it offers (the blocks of the workspace canvas).
	const picking = $derived(refPicker !== null || at !== null);
	$effect(() => {
		const host = references;
		if (!host || !picking) return;
		untrack(() => host.picking?.(true));
		return () => host.picking?.(false);
	});

	// The right to write can go while the picker is open.
	$effect(() => {
		if (!canReference) untrack(() => closePicker(false));
	});

	$effect(() => () => {
		cancelAnimationFrame(hoverFrame);
		cancelAnimationFrame(scrollFrame);
		window.removeEventListener("keydown", dragKey, true);
	});

	function toggle(mark: "bold" | "italic" | "code") {
		const chain = editor?.chain().focus();
		if (!chain) return;
		if (mark === "bold") chain.toggleBold().run();
		else if (mark === "italic") chain.toggleItalic().run();
		else chain.toggleCode().run();
	}

	function linkPressed() {
		if (!editor) return;
		if (marks.link) {
			// The range is remembered, so the next space does not link the address again.
			editor
				.chain()
				.focus()
				.extendMarkRange("link")
				.command(({ tr }) => {
					tr.setMeta(unlinkedKey, { from: tr.selection.from, to: tr.selection.to });
					return true;
				})
				.unsetLink()
				.run();
			return;
		}
		linkValue = "";
		linkOpen = true;
	}

	function applyLink() {
		const href = linkHref(linkValue);
		linkOpen = false;
		if (!editor) return;
		if (href) editor.chain().focus().setLink({ href }).run();
		else editor.commands.focus();
	}

	function linkKey(event: KeyboardEvent) {
		// Keys typed here belong to this field, not to whatever the editor sits in.
		event.stopPropagation();
		if (event.key === "Enter") {
			event.preventDefault();
			applyLink();
		} else if (event.key === "Escape") {
			event.preventDefault();
			linkOpen = false;
			editor?.commands.focus();
		}
	}

	const BUTTON = "h-8 rounded-control border-none px-[8px] text-small text-fg hover:bg-surface-hover";
</script>

<!-- The editor writes its own classes onto the mount node, so everything reactive sits on the wrapper. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	bind:this={wrapper}
	data-block-zone
	class={cx("relative", editable ? "cursor-text select-text" : "rich-static select-none")}
	style={showBlocks ? `margin-left:-${gutter}px;padding-left:${gutter}px` : undefined}
	onpointermove={hover}
	onpointerleave={unhover}
	onkeydown={() => {
		// Typing: the handle gets out of the way until the pointer moves again.
		pointer = null;
		if (!held && !touch) handle = null;
	}}
	ondragenter={filesOver}
	ondragover={filesOver}
	ondragleave={filesLeft}
	ondrop={filesDropped}
>
	<div bind:this={mount} class={compact ? "paper-doc compact min-h-[1.55em] break-words outline-none" : "paper-doc min-h-[1.65em] break-words outline-none"}></div>
	{#if placeholder && empty && !placeholders}
		<span class={cx("rich-placeholder pointer-events-none absolute top-0 text-fg-muted", compact ? "text-small" : "text-body")} style="left:{showBlocks ? gutter : 0}px">{placeholder}</span>
	{/if}

	{#if showBlocks && handle}
		{#if plus}
			<button
				type="button"
				tabindex="-1"
				data-nodrag="1"
				data-block-add
				aria-label="Add a block below"
				title="Add a block below"
				class="absolute z-[2] grid cursor-pointer place-items-center rounded-control border-none bg-transparent p-0 text-fg-muted hover:bg-surface-hover hover:text-fg-muted"
				style="left:{handle.left - gripSize.w - 2}px;top:{handle.top}px;width:{gripSize.w}px;height:{gripSize.h}px"
				onpointerdown={(event) => event.preventDefault()}
				onclick={addBelow}
			>
				<Icon name="plus" size={gripSize.icon} />
			</button>
		{/if}
		<!-- Pointer events, not the browser's drag and drop: that does not exist on touch screens. -->
		<button
			bind:this={grip}
			type="button"
			tabindex="-1"
			data-nodrag="1"
			data-block-handle
			aria-label="Drag to move this block, click for its options"
			aria-haspopup="menu"
			aria-expanded={menuOpen}
			title="Drag to move, click for options"
			class={cx(
				"absolute z-[2] grid touch-none place-items-center rounded-control border-none p-0 hover:bg-surface-hover hover:text-fg-muted",
				ghost ? "cursor-grabbing" : "cursor-grab",
				// A finger needs more to land on than a pointer does; the extra reaches away from the text.
				touch && "before:absolute before:-inset-y-[8px] before:-left-[12px] before:right-0 before:content-['']",
				menuOpen || ghost ? "bg-surface-hover text-fg-muted" : "bg-transparent text-fg-muted",
			)}
			style="left:{handle.left}px;top:{handle.top}px;width:{gripSize.w}px;height:{gripSize.h}px"
			onpointerdown={gripDown}
			onpointermove={gripMove}
			onpointerup={gripUp}
			onpointercancel={release}
			onclick={gripClick}
		>
			<Icon name="grip" size={gripSize.icon} />
		</button>
	{/if}

	{#if page}
		{#each tickRows as row (row.pos)}
			{@const on = page.ticked(row.info, row.section)}
			<button
				type="button"
				role="checkbox"
				aria-checked={on}
				aria-label={row.info.heading ? `Tick the section ${row.info.heading}` : row.info.blockIds ? "Tick what is placed here" : "Tick this section"}
				tabindex="-1"
				data-nodrag="1"
				data-page-tick={row.index}
				data-ticked={on ? "" : undefined}
				class={cx(
					"absolute z-[2] grid size-[18px] place-items-center rounded-control border p-0 transition-opacity duration-100",
					on ? "border-accent bg-accent text-accent-contrast" : "border-line-strong bg-bg hover:border-fg-muted",
					on || touch || handle?.pos === row.pos ? "opacity-100" : "opacity-0 hover:opacity-100 focus-visible:opacity-100",
				)}
				style="left:{gutter - TICK + 1}px;top:{row.top}px"
				onpointerdown={(event) => event.preventDefault()}
				onclick={() => page.tick(row.info, row.section)}
			>
				{#if on}<Icon name="check" size={12} />{/if}
			</button>
		{/each}
	{/if}

	{#if cardLine}
		<span data-card-drop-line class="pointer-events-none absolute z-[3] w-[3px] rounded-full bg-accent-text" style="left:{cardLine.left}px;top:{cardLine.top}px;height:{cardLine.height}px" aria-hidden="true"></span>
	{/if}

	{#if line}
		<span data-drop-line class="pointer-events-none absolute right-0 z-[2] h-[2px] rounded-full bg-accent-text" style="left:{showBlocks ? gutter : 0}px;top:{line.top - 1}px" aria-hidden="true"></span>
	{/if}

	{#if uploads.length}
		<div class="mt-[6px] flex flex-col gap-[4px]" data-note-uploads>
			{#each uploads as upload (upload.id)}
				<div class="flex items-center gap-[8px] rounded-control bg-surface-hover px-[8px] py-[5px] text-small text-fg-muted" role="status">
					<span class="min-w-0 flex-1 truncate">Uploading {upload.name}</span>
					<span class="h-[3px] w-[48px] flex-none overflow-hidden rounded-full bg-line-strong"><span class="block h-full rounded-full bg-accent-text" style="width:{Math.round(upload.progress * 100)}%"></span></span>
				</div>
			{/each}
		</div>
	{/if}

	{#if canAttach}
		<input bind:this={picker} type="file" multiple hidden tabindex="-1" aria-label="Attach files to this note" data-note-attach onchange={picked} />
	{/if}
</div>

{#if menuOpen && menuTarget}
	<BlockMenu
		anchor={grip ?? null}
		target={menuTarget}
		onturn={(kind: TextKind) => act((doc, pos) => turnInto(doc, pos, kind))}
		ontable={(edit) => act((doc, pos) => editTable(doc, pos, edit))}
		oncard={() => act(toggleLinkCard)}
		onopen={() => {
			const node = held?.node;
			release();
			const ref = node?.type.name === "reference" ? referenceOf(node) : null;
			if (ref) references?.open(ref);
			else if (node) openAttachment(node, files);
		}}
		onattach={attachBelow}
		onreference={() => act(toggleReferenceCard)}
		onpick={pickBelow}
		onduplicate={() => act(duplicateBlock)}
		onmove={(direction) => act((doc, pos) => stepBlock(doc, pos, direction))}
		ondelete={() => act(deleteBlock)}
		onclose={release}
	/>
{/if}

{#if slash && editable && slashOptions.length}
	<!-- The editor keeps focus: arrows, Enter and Escape are read there. -->
	<div
		use:portal
		role="listbox"
		aria-label={slash.pos === null ? "Mention" : "Turn this line into"}
		tabindex="-1"
		data-nodrag="1"
		data-slash-menu
		bind:this={slashPanel}
		class="fixed z-[60] flex max-h-[min(392px,calc(100dvh-24px))] {page ? 'w-[300px]' : 'w-[208px]'} flex-col overflow-y-auto rounded-panel border border-line-strong bg-surface p-[5px] text-fg shadow-overlay"
		style="left:{Math.max(8, Math.min(slash.left, window.innerWidth - 216))}px;{slash.top + 400 > window.innerHeight && slash.top > 420 ? `bottom:${window.innerHeight - slash.top + 28}px` : `top:${slash.top + 6}px`}"
		onmousedown={(event) => event.preventDefault()}
	>
		{#each slashOptions as option, i (option.id)}
			{#if page && i === 0 && option.section}<span class="px-[7px] pb-[2px] pt-[4px] text-small font-semibold text-fg-muted" role="presentation" data-slash-section="blocks">Blocks</span>{/if}
			{#if page && i > 0 && !option.section && slashOptions[i - 1]?.section}<span class="px-[7px] pb-[2px] pt-[8px] text-small font-semibold text-fg-muted" role="presentation" data-slash-section="text">Text</span>{/if}
			<button
				type="button"
				role="option"
				aria-selected={i === slashIndex}
				tabindex="-1"
				class={cx("flex items-center gap-[9px] rounded-control border-none p-[7px] text-left text-small text-fg hover:bg-surface-hover", i === slashIndex ? "bg-surface-active" : "bg-transparent")}
				data-slash-option={option.id}
				onclick={() => chooseSlash(option)}
			>
				<span class={cx("grid h-[20px] flex-none place-items-center rounded-control", option.badge ? "min-w-[24px] bg-accent-subtle px-[3px] text-accent-text" : "w-[24px] bg-surface-active text-fg-muted", /^[\w.<>/:]+$/.test(option.glyph) ? "font-mono text-small" : "text-small leading-none")} aria-hidden="true">{option.glyph}</span>
				{#if option.description}
					<span class="flex min-w-0 flex-1 flex-col"><span class="truncate font-medium">{option.label}</span><span class="text-small leading-4 text-fg-muted">{option.description}</span></span>
					{#if option.badge}<span class="flex-none self-center text-small font-semibold text-accent-text" data-slash-badge>{option.badge}</span>{/if}
				{:else}
					<span class="min-w-0 flex-1 truncate">{option.label}</span>
				{/if}
			</button>
		{/each}
		{#if page}<span class="mt-[4px] border-t border-line px-[7px] pb-[2px] pt-[6px] text-small text-fg-muted" role="presentation" data-slash-foot>↵ insert · Esc keep it as text</span>{/if}
	</div>
{/if}

{#if refPicker && references}
	{@const scope = refPicker.scope}
	{@const said = references.prompt?.(scope) ?? (scope === "repo" ? { label: "Mention a repository", placeholder: "Search repositories…", empty: "No repository is attached to this project." } : { label: "Reference a block", placeholder: "Search blocks…", empty: "There is nothing on the canvas to reference yet." })}
	{@const back = refPicker.trail.at(-1)}
	<!-- Where the picker hangs: the caret, or the block handle. -->
	<span bind:this={refAnchor} use:portal class="pointer-events-none fixed h-px w-px" style="left:{refPicker.left}px;top:{refPicker.top}px" aria-hidden="true"></span>
	{#if refAnchor}
		<Popover anchor={refAnchor} placement="bottom-start" width={300} padding={0} gap={6} label={said.label} onclose={() => closePicker()}>
			<div data-nodrag="1" data-reference-menu={scope}>
				<Picker
					inline
					search
					focusSearch
					label="Matches"
					items={referenceRows(refOptions)}
					query={refQuery}
					activeId={refShown}
					loading={references.loading}
					busyId={refBusy}
					placeholder={said.placeholder}
					empty={refQuery.trim() ? `Nothing matches “${refQuery.trim()}”.` : said.empty}
					back={back ? (references.prompt?.(back)?.label ?? "Back") : undefined}
					onback={pickerBack}
					onquery={(value) => (refQuery = value)}
					onactive={(id) => (refActive = id)}
					onchange={(id) => void pickReference(id)}
					onclose={() => closePicker()}
					data={{ "data-reference-picker": "" }}
				/>
			</div>
		</Popover>
	{/if}
{/if}

{#if at && editable && references && atOptions.length}
	<!-- The editor keeps focus: what is typed after the "@" is the search; arrows, Enter and Escape are read there. -->
	<div
		use:portal
		bind:this={atPanel}
		data-nodrag="1"
		data-reference-menu="any"
		class="fixed z-[60] w-[300px] max-w-[calc(100vw-16px)] overflow-hidden rounded-panel border border-line-strong bg-surface text-fg shadow-overlay"
		style="left:{Math.max(8, Math.min(at.left, window.innerWidth - 308))}px;{at.top + 300 > window.innerHeight && at.top > 320 ? `bottom:${window.innerHeight - at.top + 28}px` : `top:${at.top + 6}px`}"
		role="presentation"
		onmousedown={(event) => event.preventDefault()}
	>
		<Picker
			inline
			label="Matches"
			items={referenceRows(atOptions)}
			query={at.query}
			activeId={atOptions[Math.min(atIndex, atOptions.length - 1)]?.id ?? null}
			loading={references.loading}
			busyId={atBusy}
			empty={at.query.trim() ? `Nothing matches “${at.query.trim()}”.` : "Nothing to reference yet."}
			onquery={() => {}}
			onactive={(id) => (atIndex = Math.max(0, atOptions.findIndex((option) => option.id === id)))}
			onchange={(id) => void chooseAt(atOptions.find((option) => option.id === id))}
			data={{ "data-reference-picker": "" }}
		/>
	</div>
{/if}

{#if drags.carried?.zone === zone}
	<!-- A canvas block held over this document: what letting go would do with it here. -->
	<div
		use:portal
		data-block-ghost="carried"
		class="pointer-events-none fixed z-[70] flex max-w-[260px] items-center gap-[6px] rounded-panel border border-line-strong bg-surface px-[10px] py-[6px] text-small text-fg shadow-overlay"
		style="left:{drags.carried.x + 12}px;top:{drags.carried.y + 10}px"
	>
		<Icon name={drags.carried.icon} size={16} class="flex-none text-fg-muted" />
		<span class="min-w-0 truncate">{drags.carried.text}</span>
	</div>
{/if}

{#if ghost}
	<div
		use:portal
		data-block-ghost
		class="pointer-events-none fixed z-[70] max-w-[240px] truncate rounded-panel border border-line-strong bg-surface px-[10px] py-[6px] text-small text-fg shadow-overlay"
		style="left:{ghost.x + 12}px;top:{ghost.y + 10}px"
	>
		{ghost.label}
	</div>
{/if}

{#if bubble && editable}
	<!-- The editor keeps focus (and its selection) while the menu is pressed. -->
	<div
		bind:this={menu}
		use:portal
		role="toolbar"
		aria-label="Text formatting"
		tabindex="-1"
		data-nodrag="1"
		class="fixed z-[60] flex -translate-x-1/2 -translate-y-full items-center gap-[2px] whitespace-nowrap rounded-panel border border-line-strong bg-surface p-[3px] shadow-overlay"
		style="left:{bubble.left}px;top:{bubble.top - 8}px"
		onmousedown={(event) => {
			if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
		}}
	>
		{#if linkOpen}
			<!-- svelte-ignore a11y_autofocus -->
			<input
				autofocus
				value={linkValue}
				placeholder="Paste or type a link"
				aria-label="Link address"
				class="w-[220px] rounded-control border border-line-strong bg-bg px-[8px] py-[4px] text-small text-fg outline-none focus:border-accent-text"
				oninput={(event) => (linkValue = event.currentTarget.value)}
				onkeydown={linkKey}
				onblur={() => {
					linkOpen = false;
					if (editor) refresh(editor);
				}}
			/>
			<button type="button" class={cx(BUTTON, "bg-surface-active")} onclick={applyLink}>Add</button>
		{:else}
			<button type="button" aria-pressed={marks.bold} class={cx(BUTTON, "font-semibold", marks.bold ? "bg-surface-active" : "bg-transparent")} onclick={() => toggle("bold")}>Bold</button>
			<button type="button" aria-pressed={marks.italic} class={cx(BUTTON, "italic", marks.italic ? "bg-surface-active" : "bg-transparent")} onclick={() => toggle("italic")}>Italic</button>
			<button type="button" aria-pressed={marks.code} class={cx(BUTTON, "font-mono", marks.code ? "bg-surface-active" : "bg-transparent")} onclick={() => toggle("code")}>Code</button>
			<button type="button" aria-pressed={marks.link} class={cx(BUTTON, marks.link ? "bg-surface-active" : "bg-transparent")} onclick={linkPressed}>{marks.link ? "Unlink" : "Link"}</button>
			{#if selectionActions}
				<span aria-hidden="true" class="mx-[2px] h-5 w-px bg-line"></span>
				{#if selectionActions.comment}
					<button type="button" data-selection-comment class={cx(BUTTON, "bg-transparent")} disabled={selectionBusy} onclick={() => void selectionAction("comment")}>Comment</button>
				{/if}
				{#if selectionActions.quote}
					<button type="button" data-selection-quote class={cx(BUTTON, "bg-transparent")} disabled={selectionBusy} onclick={() => void selectionAction("quote")}>Quote in chat</button>
				{/if}
				{#if selectionActions.task}
					<button type="button" data-selection-task class={cx(BUTTON, "bg-transparent")} disabled={selectionBusy} onclick={() => void selectionAction("task")}>Task</button>
				{/if}
				{#if selectionActions.project}
					<button type="button" data-selection-project class={cx(BUTTON, "bg-transparent")} disabled={selectionBusy} onclick={() => void selectionAction("project")}>Start a project</button>
				{/if}
			{/if}
		{/if}
	</div>
{/if}

<style>
	/* In the spec (18px reading text) the placeholder reads at the same size as the text it stands for. */
	:global([data-spec-editor]) .rich-placeholder {
		font-size: var(--text-reading);
		line-height: var(--text-reading--line-height);
	}

	/* An empty title or line says what goes there (see `placeholderFor`), faint, in the type it stands for. */
	:global(.paper-doc .node-placeholder::before) {
		content: attr(data-placeholder);
		float: left;
		height: 0;
		color: var(--color-fg-muted);
		pointer-events: none;
	}

	:global(.paper-doc .node-placeholder-line) {
		color: var(--color-fg-muted);
		pointer-events: none;
		user-select: none;
	}

	/* Other people's carets and selections, in their colour. The nodes are made by the editor, so the rules are global. */
	:global(.collab-caret) {
		position: relative;
		margin-inline: -1px;
		border-left: 2px solid var(--caret, var(--accent-text));
		pointer-events: none;
		word-break: normal;
	}

	:global(.collab-caret-label) {
		position: absolute;
		left: -2px;
		bottom: 100%;
		padding: 0 4px;
		border-radius: var(--radius-control) 4px 4px 0;
		background: var(--caret, var(--accent-text));
		color: var(--bg);
		font: 600 0.875rem/1.25rem var(--font-sans);
		white-space: nowrap;
		user-select: none;
	}

	/* On the first line there is no room above (a note clips there), so the name hangs below. */
	:global(.paper-doc > :first-child .collab-caret-label) {
		bottom: auto;
		top: 100%;
		border-radius: 0 4px 4px 4px;
	}

	/* A link that leaves Yard says so. Drawn in the link's own colour. */
	:global(.paper-doc a[href^="http://"]::after),
	:global(.paper-doc a[href^="https://"]::after) {
		content: "";
		display: inline-block;
		width: 0.75em;
		height: 0.75em;
		margin-left: 0.2em;
		vertical-align: -0.05em;
		background-color: currentColor;
		opacity: 0.7;
		mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M15 3h6v6'/%3E%3Cpath d='M10 14 21 3'/%3E%3Cpath d='M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6'/%3E%3C/svg%3E") center / contain no-repeat;
	}

	/* The empty paragraph editing leaves after a list or code block is room to type, not content. */
	:global(.rich-static > .paper-doc > p:last-child:not(:first-child):has(> br:only-child)) {
		display: none;
	}

	/* The block whose options are open is picked out; one being dragged fades where it still stands. */
	:global(.paper-doc .block-active) {
		border-radius: var(--radius-control);
		background: var(--accent-subtle);
		box-shadow: 0 0 0 3px var(--accent-subtle);
	}

	/* A passage a conversation discusses: its block has an accent bar on the left, and its pill after the text. */
	:global(.paper-doc .discussed-block) {
		border-left: 3px solid var(--accent);
		padding-left: 12px;
	}
	:global(.paper-doc .discussed-pill) {
		margin-left: 6px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: var(--surface);
		padding: 0 8px;
		font-size: var(--text-xs, 0.75rem);
		line-height: 1.5rem;
		color: var(--fg);
		vertical-align: baseline;
		cursor: pointer;
		white-space: nowrap;
	}
	:global(.paper-doc .discussed-pill:hover) {
		background: var(--surface-hover);
	}

	/* The block being written in has the focus ring, with room between it and the text. */
	:global(.paper-doc .block-editing) {
		border-radius: var(--radius-control);
		outline: 2px solid var(--focus);
		outline-offset: 4px;
	}

	:global(.paper-doc .block-dragging) {
		opacity: 0.35;
	}

	/* An attachment or a divider that is selected as a whole. */
	:global(.paper-doc .ProseMirror-selectednode) {
		border-radius: var(--radius-panel);
		outline: 2px solid var(--accent-text);
		outline-offset: 2px;
	}

	/* A mention is one piece, and its own text is not selected with the line. */
	/* A doc's placed blocks: an embed full width, Cards as a dashed frame of cards that wraps three to a row. */
	:global(.paper-doc > .doc-embed) {
		margin: 8px 0;
	}
	/* A schema stands among the blocks of any editor, not only a doc's. */
	:global(.ProseMirror > .schema-embed) {
		margin: 8px 0;
	}
	:global(.paper-doc > .doc-cards) {
		display: flex;
		flex-direction: column;
		gap: 8px;
		margin: 8px 0;
		padding: 8px;
		border: 1px dashed var(--color-line-strong);
		border-radius: var(--radius-panel);
	}
	:global(.paper-doc .doc-card) {
		position: relative;
		cursor: grab;
	}
	/* A group of references (the context box dropped as one): a framed list, its head over a row per reference. */
	:global(.ProseMirror > .doc-refgroup) {
		margin: 8px 0;
		border: 1px solid var(--color-line-strong);
		border-radius: var(--radius-panel);
		overflow: hidden;
	}
	:global(.doc-refgroup-rows) {
		display: flex;
		flex-direction: column;
	}
	:global(.doc-refgroup-rows > *) {
		margin: 0;
		border-radius: 0;
	}
	:global(.doc-refgroup-rows > * + *) {
		border-top: 1px solid var(--color-line);
	}
	:global(.paper-doc .doc-card.doc-card-dragging),
	:global(.paper-doc .doc-embed.doc-card-dragging) {
		opacity: 0.5;
		cursor: grabbing;
	}
	/* A Cards block something is held over that has no card to aim at (it is empty, or the pointer is between cards): it takes it at the end. */
	:global(.paper-doc > .doc-cards.doc-cards-drop) {
		border-color: var(--color-accent-text);
		background: var(--color-accent-subtle);
	}
	/* Where a dragged card goes: a line before or after the card under the pointer. */
	:global(.paper-doc .doc-card-drop-before)::before,
	:global(.paper-doc .doc-card-drop-after)::after {
		content: "";
		position: absolute;
		top: 0;
		bottom: 0;
		width: 3px;
		border-radius: 9999px;
		background: var(--color-accent-text);
	}
	:global(.paper-doc .doc-card-drop-before)::before {
		left: -6px;
	}
	:global(.paper-doc .doc-card-drop-after)::after {
		right: -6px;
	}
	:global(.paper-doc .doc-cards-grid) {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 8px;
		min-height: 32px;
	}
	@media (max-width: 640px) {
		:global(.paper-doc .doc-cards-grid) {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
	/* A placed block is only drawn as chosen while the doc is being written in. */
	:global(.paper-doc:not(.ProseMirror-focused) .doc-card.ProseMirror-selectednode),
	:global(.paper-doc:not(.ProseMirror-focused) .doc-embed.ProseMirror-selectednode),
	:global(.paper-doc:not(.ProseMirror-focused) .doc-cards.ProseMirror-selectednode) {
		outline: none;
	}
	:global(.ProseMirror-focused.paper-doc .doc-cards.ProseMirror-selectednode),
	:global(.ProseMirror-focused.paper-doc .doc-embed.ProseMirror-selectednode > *),
	:global(.ProseMirror-focused.paper-doc .doc-card.ProseMirror-selectednode > *) {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}
	/* A pick written in place of the agent's question: a bar at its left, and where it came from under it. */
	:global(.paper-doc > p.doc-answered) {
		border-left: 3px solid var(--color-accent-text);
		padding-left: 14px;
	}
	:global(.paper-doc .doc-answered-note) {
		display: block;
	}
	:global(.paper-doc .note-mention) {
		user-select: none;
	}

	:global(.paper-doc .note-mention.ProseMirror-selectednode) {
		border-radius: var(--radius-control);
		outline-offset: 1px;
	}

	:global(.collab-selection) {
		background: color-mix(in srgb, var(--caret, var(--accent)) 28%, transparent);
	}
</style>
