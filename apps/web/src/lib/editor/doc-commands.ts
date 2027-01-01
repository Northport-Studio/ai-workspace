/**
 * The doc editor's commands, by id: what the formatting toolbar, the selection bubble, the keyboard and the `?` sheet
 * all run and show. Each is a plain function of a Tiptap editor (no DOM), so it is tested headless.
 */
import type { Editor } from "@tiptap/core";
import { CALLOUT_TONES, keepUnlinked, type CalloutTone } from "@yard/shared/doc";
import type { IconName } from "@yard/shared/ui";

export type DocCommandId =
	| "bold"
	| "italic"
	| "strike"
	| "code"
	| "link"
	| "paragraph"
	| "heading1"
	| "heading2"
	| "heading3"
	| "bulletList"
	| "orderedList"
	| "taskList"
	| "blockquote"
	| "callout"
	| "codeBlock"
	| "table"
	| "divider"
	| "undo"
	| "redo";

export interface DocCommand {
	id: DocCommandId;
	label: string;
	icon: IconName;
	/** As the `?` sheet and the tooltips write it: `⌘B`. */
	shortcut?: string;
	group: "mark" | "block" | "insert" | "history";
}

export const DOC_COMMANDS: readonly DocCommand[] = [
	{ id: "undo", label: "Undo", icon: "undo-2", shortcut: "⌘Z", group: "history" },
	{ id: "redo", label: "Redo", icon: "redo-2", shortcut: "⇧⌘Z", group: "history" },
	{ id: "bold", label: "Bold", icon: "bold", shortcut: "⌘B", group: "mark" },
	{ id: "italic", label: "Italic", icon: "italic", shortcut: "⌘I", group: "mark" },
	{ id: "strike", label: "Strikethrough", icon: "strikethrough", shortcut: "⇧⌘S", group: "mark" },
	{ id: "code", label: "Code", icon: "code", shortcut: "⌘E", group: "mark" },
	{ id: "link", label: "Link", icon: "link", shortcut: "⌘K", group: "mark" },
	{ id: "paragraph", label: "Text", icon: "type", shortcut: "⌥⌘0", group: "block" },
	{ id: "heading1", label: "Heading 1", icon: "heading-1", shortcut: "⌥⌘1", group: "block" },
	{ id: "heading2", label: "Heading 2", icon: "heading-2", shortcut: "⌥⌘2", group: "block" },
	{ id: "heading3", label: "Heading 3", icon: "heading-3", shortcut: "⌥⌘3", group: "block" },
	{ id: "bulletList", label: "Bulleted list", icon: "list", shortcut: "⇧⌘8", group: "block" },
	{ id: "orderedList", label: "Numbered list", icon: "list-ordered", shortcut: "⇧⌘7", group: "block" },
	{ id: "taskList", label: "To-do list", icon: "list-todo", shortcut: "⇧⌘9", group: "block" },
	{ id: "blockquote", label: "Quote", icon: "quote", shortcut: "⇧⌘B", group: "block" },
	{ id: "callout", label: "Callout", icon: "info", group: "block" },
	{ id: "codeBlock", label: "Code block", icon: "code-xml", shortcut: "⌥⌘C", group: "block" },
	{ id: "table", label: "Table", icon: "table", group: "insert" },
	{ id: "divider", label: "Divider", icon: "minus", group: "insert" },
];

export const docCommand = (id: DocCommandId): DocCommand => DOC_COMMANDS.find((command) => command.id === id)!;

/** What the toolbar's block picker offers, in its order. */
export const BLOCK_COMMANDS = ["paragraph", "heading1", "heading2", "heading3", "bulletList", "orderedList", "taskList", "blockquote", "callout", "codeBlock"] as const satisfies readonly DocCommandId[];
export type BlockCommandId = (typeof BLOCK_COMMANDS)[number];

/** The languages a code block offers (any other a file names is kept as written). */
export const CODE_LANGUAGES = ["", "ts", "js", "svelte", "html", "css", "json", "sh", "python", "go", "rust", "sql", "yaml", "md", "diff"] as const;

export const CALLOUT_LABEL: Record<CalloutTone, string> = { note: "Note", tip: "Tip", important: "Important", warning: "Warning", caution: "Caution" };
export { CALLOUT_TONES };

type Chain = ReturnType<Editor["chain"]>;
const chain = (editor: Editor, focus: boolean): Chain => (focus ? editor.chain().focus() : editor.chain());

/** The history commands come from the collaborative document's undo manager, when the editor has one. */
function history(editor: Editor, which: "undo" | "redo"): boolean {
	const run = (editor.commands as unknown as Record<string, (() => boolean) | undefined>)[which];
	return run ? run() : false;
}

/**
 * Runs a command. `link` takes the address (an empty one, or none on a linked selection, takes the link away);
 * `callout` a tone (the default `note`); `codeBlock` a language. Returns whether anything changed.
 */
export function runDocCommand(editor: Editor, id: DocCommandId, arg?: string, focus = true): boolean {
	if (!editor.isEditable) return false;
	const c = chain(editor, focus);
	switch (id) {
		case "bold":
			return c.toggleBold().run();
		case "italic":
			return c.toggleItalic().run();
		case "strike":
			return c.toggleStrike().run();
		case "code":
			return c.toggleCode().run();
		case "link": {
			const href = arg?.trim();
			if (!href) {
				// The range is remembered, so the next space does not link the address again.
				return c
					.extendMarkRange("link")
					.command(({ tr }) => {
						keepUnlinked(tr);
						return true;
					})
					.unsetLink()
					.run();
			}
			return c.extendMarkRange("link").setLink({ href }).run();
		}
		case "paragraph":
			return c.setParagraph().run();
		case "heading1":
		case "heading2":
		case "heading3":
			return c.toggleHeading({ level: Number(id.slice(-1)) as 1 | 2 | 3 }).run();
		case "bulletList":
			return c.toggleBulletList().run();
		case "orderedList":
			return c.toggleOrderedList().run();
		case "taskList":
			return c.toggleTaskList().run();
		case "blockquote":
			return c.toggleBlockquote().run();
		case "callout": {
			const tone = (CALLOUT_TONES as readonly string[]).includes(arg ?? "") ? (arg as CalloutTone) : null;
			// In a callout, a tone changes it; without one it is taken away.
			if (editor.isActive("callout")) return tone ? c.updateAttributes("callout", { tone }).run() : c.lift("callout").run();
			return c.wrapIn("callout", { tone: tone ?? "note" }).run();
		}
		case "codeBlock": {
			const language = arg === undefined ? null : arg.trim() || null;
			if (editor.isActive("codeBlock") && arg !== undefined) return c.updateAttributes("codeBlock", { language }).run();
			return c.toggleCodeBlock(language ? { language } : undefined).run();
		}
		case "table":
			return editor.isActive("table") ? false : c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
		case "divider":
			return c.setHorizontalRule().run();
		case "undo":
		case "redo":
			return history(editor, id);
	}
}

/** Whether a command is on at the selection (bold text, a heading, a list). */
export function isDocCommandActive(editor: Editor, id: DocCommandId): boolean {
	switch (id) {
		case "heading1":
		case "heading2":
		case "heading3":
			return editor.isActive("heading", { level: Number(id.slice(-1)) });
		case "paragraph":
			return editor.isActive("paragraph") && !editor.isActive("bulletList") && !editor.isActive("orderedList") && !editor.isActive("taskList") && !editor.isActive("blockquote") && !editor.isActive("callout");
		case "divider":
		case "table":
			return id === "table" && editor.isActive("table");
		case "undo":
		case "redo":
			return false;
		default:
			return editor.isActive(id);
	}
}

/** The block the selection is in, as the toolbar's picker names it: the innermost wrapper wins (a list in a callout is a list). */
export function blockCommandAt(editor: Editor): BlockCommandId {
	for (const id of ["codeBlock", "heading1", "heading2", "heading3", "taskList", "orderedList", "bulletList", "blockquote", "callout"] as const) {
		if (isDocCommandActive(editor, id)) return id;
	}
	return "paragraph";
}

/** The editor's state as the toolbar draws it. */
export interface DocEditorState {
	active: ReadonlySet<DocCommandId>;
	block: BlockCommandId;
	/** The code block's language, when the selection is in one. */
	language: string | null;
	/** The callout's tone, when the selection is in one. */
	tone: CalloutTone | null;
	/** Text is selected. */
	selection: boolean;
}

export function docEditorState(editor: Editor): DocEditorState {
	const active = new Set<DocCommandId>(DOC_COMMANDS.filter((command) => isDocCommandActive(editor, command.id)).map((command) => command.id));
	const code = editor.isActive("codeBlock") ? (editor.getAttributes("codeBlock").language as string | null) : null;
	const tone = editor.isActive("callout") ? (editor.getAttributes("callout").tone as CalloutTone) : null;
	return { active, block: blockCommandAt(editor), language: editor.isActive("codeBlock") ? (code ?? "") : null, tone, selection: !editor.state.selection.empty };
}

/** What the `?` sheet lists, by group. */
export interface ShortcutRow {
	keys: string;
	label: string;
}

export const DOC_SHORTCUTS: readonly { group: string; rows: readonly ShortcutRow[] }[] = [
	{
		group: "Text",
		rows: DOC_COMMANDS.filter((command) => command.group === "mark" && command.shortcut).map((command) => ({ keys: command.shortcut!, label: command.label })),
	},
	{
		group: "Blocks",
		rows: [
			...DOC_COMMANDS.filter((command) => command.group === "block" && command.shortcut).map((command) => ({ keys: command.shortcut!, label: command.label })),
			{ keys: "/", label: "Block menu: every kind of block, embeds and uploads" },
			{ keys: "@", label: "Mention a person, an agent or an object" },
			{ keys: "⇧⌘↑ ⇧⌘↓", label: "Move the block up or down" },
		],
	},
	{
		group: "Doc",
		rows: [
			{ keys: "⌘Z", label: "Undo" },
			{ keys: "⇧⌘Z", label: "Redo" },
			{ keys: "⌥R", label: "View raw" },
			{ keys: "⌘J", label: "Ask about this doc" },
			{ keys: "?", label: "This list of shortcuts" },
		],
	},
];
