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
</script>

<script lang="ts">
	import { untrack } from "svelte";
	import { Editor, Extension } from "@tiptap/core";
	import Collaboration, { isChangeOrigin } from "@tiptap/extension-collaboration";
	import CollaborationCaret from "@tiptap/extension-collaboration-caret";
	import { Plugin } from "@tiptap/pm/state";
	import type * as Y from "yjs";
	import { docExtensions } from "@horus/shared/doc";
	import type { DocProvider } from "@horus/shared/realtime";
	import { cx, portal } from "@horus/shared/ui";
	import { isPersonColor } from "./caret.ts";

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
		placeholder?: string;
		onfocus?: () => void;
		onblur?: () => void;
	}

	let { fragment, provider, user, editable, compact = false, placeholder, onfocus, onblur }: Props = $props();

	let mount = $state<HTMLDivElement>();
	let menu = $state<HTMLDivElement>();
	let editor = $state.raw<Editor | null>(null);
	let empty = $state(true);
	/** Where the bubble menu goes (viewport px), while text is selected. */
	let bubble = $state.raw<{ left: number; top: number } | null>(null);
	let marks = $state.raw({ bold: false, italic: false, code: false, link: false });
	let linkOpen = $state(false);
	let linkValue = $state("");

	/**
	 * A view must never write. While the editor is not editable only changes
	 * that arrive from the shared document are let through, so plugins that
	 * tidy the document (a trailing paragraph, say) stay quiet for readers.
	 */
	const ReadOnlyGuard = Extension.create({
		name: "readOnlyGuard",
		addProseMirrorPlugins() {
			return [new Plugin({ filterTransaction: (transaction) => this.editor.isEditable || !transaction.docChanged || isChangeOrigin(transaction) })];
		},
	});

	const tintOf = (person: Record<string, unknown>) => (isPersonColor(person.tint) ? person.tint : "var(--color-accent)");

	function refresh(instance: Editor) {
		empty = instance.isEmpty;
		if (!instance.isEditable) {
			bubble = null;
			linkOpen = false;
			return;
		}
		marks = { bold: instance.isActive("bold"), italic: instance.isActive("italic"), code: instance.isActive("code"), link: instance.isActive("link") };
		if (linkOpen) return;
		const { from, to, empty: collapsed } = instance.state.selection;
		if (collapsed || !instance.isFocused) {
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
					extensions: [
						...docExtensions(),
						Collaboration.configure({ fragment: text }),
						ReadOnlyGuard,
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
					onTransaction: ({ editor: e }) => refresh(e),
					onFocus: ({ editor: e }) => {
						refresh(e);
						onfocus?.();
					},
					onBlur: ({ editor: e, event }) => {
						// Focus moving into the bubble menu (its link field) is not leaving the editor.
						if (event.relatedTarget instanceof Node && menu?.contains(event.relatedTarget)) return;
						refresh(e);
						onblur?.();
					},
				}),
		);
		editor = instance;
		empty = instance.isEmpty;
		return () => {
			instance.destroy();
			editor = null;
			bubble = null;
			linkOpen = false;
		};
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
		if (!bubble || !instance) return;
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
			editor.chain().focus().extendMarkRange("link").unsetLink().run();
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

	const BUTTON = "rounded-[6px] border-none px-[8px] py-[4px] text-[12px] leading-[normal] text-fg hover:bg-hover-3";
</script>

<!-- The editor writes its own classes onto the mount node, so everything reactive sits on the wrapper. -->
<div class={cx("relative", editable ? "cursor-text select-text" : "rich-static select-none")}>
	<div bind:this={mount} class={compact ? "paper-doc compact min-h-[1.55em] break-words outline-none" : "paper-doc min-h-[1.65em] break-words outline-none"}></div>
	{#if placeholder && empty}
		<span class={cx("pointer-events-none absolute left-0 top-0 text-ink-5", compact ? "text-[13px] leading-[1.55]" : "text-[14px] leading-[1.65]")}>{placeholder}</span>
	{/if}
</div>

{#if bubble && editable}
	<!-- The editor keeps focus (and its selection) while the menu is pressed. -->
	<div
		bind:this={menu}
		use:portal
		role="toolbar"
		aria-label="Text formatting"
		tabindex="-1"
		data-nodrag="1"
		class="fixed z-[60] flex -translate-x-1/2 -translate-y-full items-center gap-[2px] whitespace-nowrap rounded-[9px] border border-line-3 bg-surface-4 p-[3px] shadow-bar"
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
				class="w-[220px] rounded-[6px] border border-line-2 bg-input px-[8px] py-[4px] text-[12px] text-fg outline-none focus:border-accent/70"
				oninput={(event) => (linkValue = event.currentTarget.value)}
				onkeydown={linkKey}
				onblur={() => {
					linkOpen = false;
					if (editor) refresh(editor);
				}}
			/>
			<button type="button" class={cx(BUTTON, "bg-hover-3")} onclick={applyLink}>Add</button>
		{:else}
			<button type="button" aria-pressed={marks.bold} class={cx(BUTTON, "font-semibold", marks.bold ? "bg-hover-3" : "bg-transparent")} onclick={() => toggle("bold")}>Bold</button>
			<button type="button" aria-pressed={marks.italic} class={cx(BUTTON, "italic", marks.italic ? "bg-hover-3" : "bg-transparent")} onclick={() => toggle("italic")}>Italic</button>
			<button type="button" aria-pressed={marks.code} class={cx(BUTTON, "font-mono", marks.code ? "bg-hover-3" : "bg-transparent")} onclick={() => toggle("code")}>Code</button>
			<button type="button" aria-pressed={marks.link} class={cx(BUTTON, marks.link ? "bg-hover-3" : "bg-transparent")} onclick={linkPressed}>{marks.link ? "Unlink" : "Link"}</button>
		{/if}
	</div>
{/if}

<style>
	/* Other people's carets and selections, in their colour. The nodes are made by the editor, so the rules are global. */
	:global(.collab-caret) {
		position: relative;
		margin-inline: -1px;
		border-left: 2px solid var(--caret, var(--color-accent));
		pointer-events: none;
		word-break: normal;
	}

	:global(.collab-caret-label) {
		position: absolute;
		left: -2px;
		bottom: 100%;
		padding: 0 4px;
		border-radius: 4px 4px 4px 0;
		background: var(--caret, var(--color-accent));
		color: var(--color-on-light);
		font: 600 10px/1.5 var(--font-sans);
		white-space: nowrap;
		user-select: none;
	}

	/* On the first line there is no room above (a note clips there), so the name hangs below. */
	:global(.paper-doc > :first-child .collab-caret-label) {
		bottom: auto;
		top: 100%;
		border-radius: 0 4px 4px 4px;
	}

	/* The empty paragraph editing leaves after a list or code block is room to type, not content. */
	:global(.rich-static > .paper-doc > p:last-child:not(:first-child):has(> br:only-child)) {
		display: none;
	}

	:global(.collab-selection) {
		background: color-mix(in srgb, var(--caret, var(--color-accent)) 28%, transparent);
	}
</style>
