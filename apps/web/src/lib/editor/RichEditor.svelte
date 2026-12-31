<script lang="ts" module>
	export type { AppendKind, NotePlaceholders } from "./rich-editor-extensions.ts";
</script>

<script lang="ts">
	import { untrack } from "svelte";
	import { Editor } from "@tiptap/core";
	import Collaboration from "@tiptap/extension-collaboration";
	import { NodeSelection } from "@tiptap/pm/state";
	import type * as Y from "yjs";
	import { deleteBlock, docExtensions, duplicateBlock, editTable, keepUnlinked, referenceOf, stepBlock, toggleLinkCard, toggleReferenceCard, turnInto, type TextKind } from "@yard/shared/doc";
	import type { DocProvider } from "@yard/shared/realtime";
	import { cx, Icon, portal } from "@yard/shared/ui";
	import { attachmentViews, linkClicks, openAttachment, type EditorFiles } from "./attachments.svelte.ts";
	import { schemaViews } from "./schema-views.svelte.ts";
	import { mathViews } from "./math-views.ts";
	import { viewBlockViews } from "./view-blocks.svelte.ts";
	import { BlockDnd } from "./block-dnd.svelte.ts";
	import { CriteriaNotes, setCriteriaNotes, type NoteCriterion } from "./criteria-notes.ts";
	import { quoteOf, type SelectionActions } from "./selection-actions.ts";
	import { appendBlock, collapseEmbeds as collapseEmbedsIn, insertCardUnder, removeReferences as removeReferencesIn, scrollToPos as scrollToPosIn, setMarkdown as setMarkdownIn, writeAtEnd } from "./rich-editor-commands.ts";
	import { ProposedEdits, setProposedEdits, type ProposedEdit } from "./proposed-edits.ts";
	import { DiscussedPassages, setDiscussedPassages, type DiscussedPassage } from "./discussed-passages.ts";
	import BlockMargin from "./BlockMargin.svelte";
	import BlockMenu from "./BlockMenu.svelte";
	import { githubLinkViews } from "./github-links.svelte.ts";
	import { blockIdChips } from "./block-ids.ts";
	import { fileDrop } from "./file-drop.ts";
	import { referenceViews } from "./references.svelte.ts";
	import type { EditorReferences } from "./reference-shown.ts";
	import { pageViews, placedKeys, type EditorPage } from "./page-views.svelte.ts";
	import { BlockMark, blockKeys, caretPlaceholder, collabCarets, EditingBlock, linkHref, notePlaceholders, propsExtension, readOnlyGuard, TableKeys, type AppendKind, type NotePlaceholders } from "./rich-editor-extensions.ts";
	import { BlockHandles, type EditorHost } from "./block-handles.svelte.ts";
	import { EditorMenus } from "./editor-menus.svelte.ts";
	import SlashMenu from "./SlashMenu.svelte";
	import MentionList from "./MentionList.svelte";
	import ReferencePickerMenu from "./ReferencePickerMenu.svelte";
	import SelectionBubble from "./SelectionBubble.svelte";
	import type { Node as PmNode } from "@tiptap/pm/model";
	import { docEditorState, runDocCommand, type DocCommandId, type DocEditorState } from "./doc-commands.ts";
	import "./rich-editor.css";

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
		/** Comment, Create issue and Start a project in the selection menu (a doc). A thing made is put as a card under the selection. */
		selectionActions?: SelectionActions | null;
		/** Passages a conversation quoted: marked, with a pill that opens it there (`discussed-passages.ts`). */
		discussed?: readonly DiscussedPassage[] | null;
		/** A block was changed through its handle while `editable` was off: the host should start editing here. */
		onactivate?: () => void;
		/** After every change of the text or the selection: what a toolbar, an outline or a word count shows. */
		onstate?: (state: DocEditorState & { doc: PmNode }) => void;
		/** Files are being dragged over this editor, which will take them. */
		onfilesover?: () => void;
		onfocus?: () => void;
		onblur?: () => void;
	}

	let { fragment, provider, user, editable, compact = false, placeholder, placeholders = null, autofocus = false, label = "Text", writable, blocks = true, plus = false, files = null, references = null, page = null, dnd = null, proposedEdits, criteria = null, selectionActions = null, discussed = null, onactivate, onstate, onfilesover, onfocus, onblur }: Props = $props();

	const canWrite = $derived(writable ?? editable);
	const showBlocks = $derived(blocks && canWrite);
	const canAttach = $derived(canWrite && !!files);
	const canReference = $derived(canWrite && !!references);
	/** Room left of the text for the handle (and the "+"): the editor reaches that far into its container's padding. */
	const gutter = $derived(compact ? 14 : page ? 50 : plus ? 42 : 22);
	const gripSize = $derived(compact ? { w: 14, h: 20, icon: 12 } : { w: 18, h: 24, icon: 14 });
	const ownDnd = new BlockDnd();
	const drags = $derived(dnd ?? ownDnd);

	let wrapper = $state<HTMLDivElement>(); // ui-state: the wrapper's element
	let grip = $state<HTMLButtonElement>(); // ui-state: the drag handle's element
	let picker = $state<HTMLInputElement>(); // ui-state: the hidden file input's element
	let mount = $state<HTMLDivElement>(); // ui-state: the element the editor is mounted in
	let menu = $state<HTMLDivElement>(); // ui-state: the block menu's element
	let editor = $state.raw<Editor | null>(null); // ui-state: the editor widget mounted here
	let empty = $state(true); // ui-state: the editor shows its placeholder
	/** Where the bubble menu goes (viewport px), while text is selected. */
	let bubble = $state.raw<{ left: number; top: number } | null>(null); // ui-state: where the selection bubble shows
	let marks = $state.raw({ bold: false, italic: false, strike: false, code: false, link: false }); // ui-state: the marks of the selection, for the bubble's buttons
	let linkOpen = $state(false); // ui-state: the link field is open
	/** A selection action is making its thing: its buttons wait. */
	let selectionBusy = $state(false); // ui-state: a selection action is under way

	const host: EditorHost = {
		get editor() {
			return editor;
		},
		get wrapper() {
			return wrapper;
		},
		get grip() {
			return grip;
		},
		get picker() {
			return picker;
		},
		get fragment() {
			return fragment;
		},
		get editable() {
			return editable;
		},
		get compact() {
			return compact;
		},
		get page() {
			return page;
		},
		get files() {
			return files;
		},
		get references() {
			return references;
		},
		get canWrite() {
			return canWrite;
		},
		get canAttach() {
			return canAttach;
		},
		get canReference() {
			return canReference;
		},
		get showBlocks() {
			return showBlocks;
		},
		get gutter() {
			return gutter;
		},
		get gripSize() {
			return gripSize;
		},
		get drags() {
			return drags;
		},
		onactivate: () => onactivate?.(),
		onfilesover: () => onfilesover?.(),
	};
	const handles = new BlockHandles(host);
	const menus = new EditorMenus(host, handles);

	/**
	 * A selection action: Comment is handed the quote; Create issue and Start a project make their thing, and its card goes on its
	 * own line under the block the selection ended in, in one transaction, so one Undo takes the card away but not the thing.
	 */
	async function selectionAction(kind: "comment" | "quote" | "ask" | "task" | "project"): Promise<void> {
		const instance = editor;
		const actions = selectionActions;
		if (!instance || !actions || selectionBusy) return;
		const { from, to } = instance.state.selection;
		const quote = quoteOf(instance.state.doc.textBetween(from, to, "\n", " "));
		if (!quote) return;
		if (kind === "comment") return actions.comment?.(quote);
		if (kind === "quote" || kind === "ask") {
			bubble = null;
			return actions[kind]?.(quote);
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
		insertCardUnder(instance, ref, to);
	}
	let linkValue = $state(""); // ui-state: the link field's draft

	/** Runs `fn` once the current update is over, unless the editor is gone by then. */
	function later(fn: () => void) {
		queueMicrotask(() => {
			if (editor && !editor.isDestroyed) fn();
		});
	}

	function refresh(instance: Editor) {
		empty = instance.isEmpty;
		handles.follow(instance);
		handles.measureTicks(instance);
		menus.slash = menus.slashAt(instance);
		menus.at = menus.atAt(instance);
		onstate?.({ ...docEditorState(instance), doc: instance.state.doc });
		if (!instance.isEditable) {
			bubble = null;
			linkOpen = false;
			return;
		}
		marks = { bold: instance.isActive("bold"), italic: instance.isActive("italic"), strike: instance.isActive("strike"), code: instance.isActive("code"), link: instance.isActive("link") };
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
						readOnlyGuard(() => canWrite),
						BlockMark,
						EditingBlock,
						blockKeys({ menu: (e) => handles.menuKey(e), step: (e, direction) => handles.stepKey(e, direction) }),
						// Before the editor's own keys: while the menu is open, Enter chooses and the arrows move in it.
						propsExtension("slashKeys", { handleKeyDown: (_view, event) => menus.slashKey(event) }, 1000),
						propsExtension("filePaste", { handlePaste: handles.paste }),
						// ⌘K on selected text opens the link field over it (or takes the link away).
						propsExtension("linkKey", {
							handleKeyDown: (view, event) => {
								if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "k") return false;
								if (view.state.selection.empty || !view.editable) return false;
								event.preventDefault();
								later(linkPressed);
								return true;
							},
						}),
						/**
						 * Files dropped from the computer are uploaded by the drop handler on the wrapper (`filesDropped`): the editor must
						 * not also type the `file://` addresses the drag carries. A drag that brings only such addresses has no bytes to upload.
						 */
						propsExtension("fileDrop", {
							handleDrop: (_view, event) => {
								const kind = fileDrop((event as DragEvent).dataTransfer);
								if (kind === "refuse") {
									const why = "This file could not be read from your computer, only its address. Drag it in from your file manager instead.";
									if (page?.notice) page.notice(why);
									else files?.failed?.("file", new Error(why));
								}
								return kind !== "text";
							},
						}),
						TableKeys,
						attachmentViews(() => files, compact),
						schemaViews(),
						mathViews(),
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
						// Before the editor's own keys: while the list is open, Enter chooses and the arrows move in it.
						propsExtension("atKeys", { handleKeyDown: (_view, event) => menus.atKey(event) }, 1000),
						notePlaceholders(() => placeholders),
						caretPlaceholder(() => (page ? placeholder : null)),
						...(untrack(() => criteria) ? [CriteriaNotes] : []),
						...(untrack(() => proposedEdits) ? [ProposedEdits] : []),
						...(untrack(() => discussed) ? [DiscussedPassages] : []),
						...(live ? [collabCarets(live, user)] : []),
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
			handles.handle = null;
			handles.line = null;
			menus.slash = null;
			menus.at = null;
			menus.closePicker(false);
			handles.release();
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
		if (!showBlocks) untrack(handles.release);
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
		if (!(bubble || menus.slash || menus.at) || !instance) return;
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

	$effect(() => {
		const el = wrapper;
		if (!el || !page) return;
		const observer = new ResizeObserver(() => editor && handles.measureTicks(editor));
		observer.observe(el);
		return () => observer.disconnect();
	});

	$effect(() => {
		const target = wrapper;
		const shared = drags;
		if (!target) return;
		return untrack(() => shared.register(handles.zone));
	});

	$effect(() => () => handles.destroy());

	/** Folds (or unfolds) every embedded prototype of the page: one change, so it is one undo. */
	export function collapseEmbeds(collapse: boolean): void {
		const instance = editor;
		if (!instance || !canWrite) return;
		collapseEmbedsIn(instance, collapse);
	}

	/**
	 * The × of a doc's Context chip: every card, embed and inline mention of the page that points at one of `refs`
	 * (`kind` and `target` as the nodes keep them) goes, in one change, so one undo brings them all back. Returns how
	 * many went.
	 */
	export function removeReferences(refs: readonly { kind: string; target: string }[]): number {
		const instance = editor;
		if (!instance || !canWrite || !refs.length) return 0;
		return removeReferencesIn(instance, refs);
	}

	/** Puts the caret in the text: at a point on screen (client px) when given, else at the end. */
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
		appendBlock(instance, kind);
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
		writeAtEnd(instance);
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
			menus.openPicker("repo", { kind: "range", from, to: from, inline: true }, { left: caret.left, top: caret.bottom });
		});
	}

	/** Opens the file picker; what is chosen goes below the block the caret is in, or at the end. */
	export const attach = handles.attach;
	/** A drop that landed below the page (the empty space under the content): appended at the end. */
	export const dropAtEnd = handles.dropAtEnd;

	function toggle(mark: "bold" | "italic" | "strike" | "code") {
		if (editor) runDocCommand(editor, mark);
	}

	/**
	 * A toolbar's command (`doc-commands.ts`). Link without an address opens the link field over the selection, or
	 * takes the link away. Returns whether anything changed.
	 */
	export function command(id: DocCommandId, arg?: string): boolean {
		const instance = editor;
		if (!instance) return false;
		if (editable && !instance.isEditable) instance.setEditable(true, false);
		if (id === "link" && arg === undefined) {
			if (instance.state.selection.empty && !marks.link) return false;
			instance.commands.focus();
			later(linkPressed);
			return true;
		}
		return runDocCommand(instance, id, arg);
	}

	/** Scrolls a place of the text into view and puts the caret there (an outline's heading). */
	export function scrollToPos(pos: number): void {
		const instance = editor;
		if (instance) scrollToPosIn(instance, pos);
	}

	/** Puts markdown in place of an empty doc (a template): one change, so one undo takes it away. */
	export function setMarkdown(markdown: string): boolean {
		const instance = editor;
		if (!instance || !instance.isEditable) return false;
		setMarkdownIn(instance, markdown);
		return true;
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
					keepUnlinked(tr);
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
</script>

<!-- The editor writes its own classes onto the mount node, so everything reactive sits on the wrapper. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	bind:this={wrapper}
	data-block-zone
	class={cx("relative", editable ? "cursor-text select-text" : "rich-static select-none")}
	style={showBlocks ? `margin-left:-${gutter}px;padding-left:${gutter}px` : undefined}
	onpointermove={handles.hover}
	onpointerleave={handles.unhover}
	onkeydown={handles.typing}
	ondragenter={handles.filesOver}
	ondragover={handles.filesOver}
	ondragleave={handles.filesLeft}
	ondrop={handles.filesDropped}
>
	<div bind:this={mount} class={compact ? "paper-doc compact min-h-[1.55em] break-words outline-none" : "paper-doc min-h-[1.65em] break-words outline-none"}></div>
	{#if placeholder && empty && !placeholders}
		<span class={cx("rich-placeholder pointer-events-none absolute top-0 text-(--text-2)", compact ? "text-(length:--text-sm)/(--lh)" : "text-(length:--text-md)/(--lh)")} style="left:{showBlocks ? gutter : 0}px">{placeholder}</span>
	{/if}

	<BlockMargin {handles} {showBlocks} {plus} {page} {gutter} {gripSize} bind:grip />

	{#if handles.cardLine}
		{@const cardLine = handles.cardLine}
		<span data-card-drop-line class="pointer-events-none absolute z-[3] w-[3px] rounded-full bg-accent-text" style="left:{cardLine.left}px;top:{cardLine.top}px;height:{cardLine.height}px" aria-hidden="true"></span>
	{/if}

	{#if handles.line}
		<span data-drop-line class="pointer-events-none absolute right-0 z-[2] h-[2px] rounded-full bg-accent-text" style="left:{showBlocks ? gutter : 0}px;top:{handles.line.top - 1}px" aria-hidden="true"></span>
	{/if}

	{#if handles.uploads.length}
		<div class="mt-[6px] flex flex-col gap-[4px]" data-note-uploads>
			{#each handles.uploads as upload (upload.id)}
				<div class="flex items-center gap-[8px] rounded-(--r-2) bg-(--hover) px-[8px] py-[5px] text-(length:--text-sm)/(--lh) text-(--text-2)" role="status">
					<span class="min-w-0 flex-1 truncate">Uploading {upload.name}</span>
					<span class="h-[3px] w-[48px] flex-none overflow-hidden rounded-full bg-line-strong"><span class="block h-full rounded-full bg-accent-text" style="width:{Math.round(upload.progress * 100)}%"></span></span>
				</div>
			{/each}
		</div>
	{/if}

	{#if canAttach}
		<input bind:this={picker} type="file" multiple hidden tabindex="-1" aria-label="Attach files to this note" data-note-attach onchange={handles.picked} />
	{/if}
</div>

{#if handles.menuOpen && handles.menuTarget}
	<BlockMenu
		anchor={grip ?? null}
		target={handles.menuTarget}
		onturn={(kind: TextKind) => handles.act((doc, pos) => turnInto(doc, pos, kind))}
		ontable={(edit) => handles.act((doc, pos) => editTable(doc, pos, edit))}
		oncard={() => handles.act(toggleLinkCard)}
		onopen={() => {
			const node = handles.held?.node;
			handles.release();
			const ref = node?.type.name === "reference" ? referenceOf(node) : null;
			if (ref) references?.open(ref);
			else if (node) openAttachment(node, files);
		}}
		onattach={handles.attachBelow}
		onreference={() => handles.act(toggleReferenceCard)}
		onpick={menus.pickBelow}
		onduplicate={() => handles.act(duplicateBlock)}
		onmove={(direction) => handles.act((doc, pos) => stepBlock(doc, pos, direction))}
		ondelete={() => handles.act(deleteBlock)}
		onclose={handles.release}
	/>
{/if}

{#if menus.slash && editable && menus.slashOptions.length}
	<SlashMenu slash={menus.slash} options={menus.slashOptions} index={menus.slashIndex} page={!!page} onchoose={menus.chooseSlash} />
{/if}

{#if menus.refPicker && references}
	<ReferencePickerMenu
		picker={menus.refPicker}
		{references}
		options={menus.refOptions}
		query={menus.refQuery}
		active={menus.refShown}
		busy={menus.refBusy}
		onback={menus.pickerBack}
		onquery={(value) => (menus.refQuery = value)}
		onactive={(id) => (menus.refActive = id)}
		onchoose={(id) => void menus.pickReference(id)}
		onclose={() => menus.closePicker()}
	/>
{/if}

{#if menus.at && editable && references && menus.atOptions.length}
	<MentionList at={menus.at} options={menus.atOptions} index={menus.atIndex} loading={references.loading} busy={menus.atBusy} onindex={(index) => (menus.atIndex = index)} onchoose={(option) => void menus.chooseAt(option)} />
{/if}

{#if drags.carried?.zone === handles.zone}
	<!-- A canvas block held over this document: what letting go would do with it here. -->
	<div
		use:portal
		data-block-ghost="carried"
		class="pointer-events-none fixed z-[70] flex max-w-[260px] items-center gap-[6px] rounded-(--r-3) border border-line-strong bg-(--panel) px-[10px] py-[6px] text-(length:--text-sm)/(--lh) text-fg shadow-overlay"
		style="left:{drags.carried.x + 12}px;top:{drags.carried.y + 10}px"
	>
		<Icon name={drags.carried.icon} size={16} class="flex-none text-(--text-2)" />
		<span class="min-w-0 truncate">{drags.carried.text}</span>
	</div>
{/if}

{#if handles.ghost}
	<div
		use:portal
		data-block-ghost
		class="pointer-events-none fixed z-[70] max-w-[240px] truncate rounded-(--r-3) border border-line-strong bg-(--panel) px-[10px] py-[6px] text-(length:--text-sm)/(--lh) text-fg shadow-overlay"
		style="left:{handles.ghost.x + 12}px;top:{handles.ghost.y + 10}px"
	>
		{handles.ghost.label}
	</div>
{/if}

{#if bubble && editable}
	<SelectionBubble
		bind:menu
		{bubble}
		{marks}
		{linkOpen}
		{linkValue}
		{selectionActions}
		{selectionBusy}
		ontoggle={toggle}
		onlink={linkPressed}
		onlinkinput={(value) => (linkValue = value)}
		onlinkkey={linkKey}
		onlinkblur={() => {
			linkOpen = false;
			if (editor) refresh(editor);
		}}
		onapplylink={applyLink}
		onaction={(kind) => void selectionAction(kind)}
	/>
{/if}

<style>
	/* In the spec (18px reading text) the placeholder reads at the same size as the text it stands for. */
	:global([data-spec-editor]) .rich-placeholder {
		font-size: var(--text-reading);
		line-height: var(--text-reading--line-height);
	}
</style>
