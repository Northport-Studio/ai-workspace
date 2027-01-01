import { Extension, getSchema, Mark, mergeAttributes, Node, type Extensions } from "@tiptap/core";
import { Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import StarterKit from "@tiptap/starter-kit";
import { BlockId, BlockPath, DocId } from "../canvas/model.ts";
import { MathBlock, MathInline } from "./math.ts";

/**
 * Attachments: a note is an ordered list of blocks, and besides text some of
 * them are things. Each is a leaf node that only exists at the top level of
 * a document (never inside a list or a quote), and each has exactly one
 * markdown form, alone on its own line:
 *
 *   noteImage   ![title](uploads/sketch.png)
 *               An image whose address is a path inside the workspace.
 *   noteFile    [report.pdf](uploads/report.pdf)
 *               [report.pdf](uploads/report.pdf "20480 bytes")
 *               A link, with nothing else on the line, to a path inside the
 *               workspace. The size is optional.
 *               Notes live in canvas/, so an image or file may also be
 *               written "../uploads/sketch.png"; it reads as the workspace
 *               path and is written back that way.
 *   noteLink    [Design doc](https://example.com/design "card")
 *               A link to a web address with the title `card`.
 *
 * Reading is strict, so the forms cannot be confused with text: an image
 * with a web address or inside a sentence stays literal text, and a link to
 * a web address without the `card` title stays an ordinary paragraph. A
 * paragraph that is nothing but one link to a workspace path always reads
 * as a file; the parser never produces the paragraph form, so text →
 * document → text is the identity.
 *
 * Paths come from other browsers and from files agents wrote: they are
 * untrusted. `isWorkspacePath` applies the rules of `BlockPath` (relative,
 * no `.`, `..` or empty segments) and also refuses anything that
 * reads as a URL. Characters outside `A–Z a–z 0–9 . _ ~ / @ + , = -` are
 * percent-encoded in the markdown form.
 *
 * References: a spec does not hold the things it talks about, it points at
 * them. A reference names something that lives on the canvas beside the
 * document (or in the directory the document is in) and leaves it where it
 * is. There is ONE markdown form for all of them:
 *
 *   reference := "[[" kind ":" target "]](" label ")"
 *   kind      := "image" | "file" | "link" | "block" | "repo" | "code" | "doc"
 *   target    := one or more characters, none of them "]" or white space
 *   label     := text on the same line. "\\", "\(" and "\)" stand for a
 *                backslash and the two brackets; brackets that are not
 *                escaped must pair up. May be empty.
 *
 *   [[image:uploads/sketch.png]](Sketch of the grid)
 *       A picture, by its path in the directory the document is in.
 *   [[file:uploads/brief.pdf]](brief.pdf)
 *       Any other file, by its path.
 *   [[link:https://example.com/design]](Design doc)
 *       A web address (`http` or `https`).
 *   [[block:blk_8fK2]](Open questions)
 *       A block on the canvas (a note, a context, a code excerpt), by its
 *       id. Its text is `canvas/<id>.md`, its metadata `.yard/canvas/<id>.json`.
 *   [[repo:atlas]](northport/atlas)
 *       A repository, by the name of its directory.
 *   [[code:atlas/src/app.css#L10-40]](app.css)
 *       A file of a repository (optionally some of its lines), by the
 *       repository's directory name and the path inside it. It opens the
 *       project's own worktree of that repository when the document is in
 *       a project that has one, else the workspace's read-only clone. The
 *       path is percent-encoded like an attachment's; `#L10` or `#L10-40`
 *       after it is the lines.
 *   [[doc:doc_k2m9xq]](Design 2: Avoid and craft)
 *       Another doc of the board, by its id.
 *
 * The label is what a person reads (and what an agent reading the plain
 * text reads); the target is what is opened. Two nodes hold the form:
 *
 *   reference   The form alone on a line of the document itself: a card.
 *   mention     The form anywhere else (in a sentence, a heading, a list
 *               item, a quote): a chip inside the text.
 *
 * The form cannot be an ordinary link: `[[` never opens one. Reading is as
 * strict as for attachments. The target is checked by its kind: a path by
 * the rules of `BlockPath` (after percent-decoding), a web address by
 * `isWebUrl`, a block id by `BlockId`, a repository by `isRepoSlug`, a
 * repository file by `parseCodeTarget`, a doc by `DocId`. Anything
 * that fails, an unknown kind, or a label that does not close stays literal
 * text. A paragraph that is nothing but one mention reads back as a card;
 * the parser never produces that paragraph, so text → document → text is
 * the identity here too.
 *
 * Pages (the workspace's docs) place blocks of its library by id:
 *
 *   embed       A `reference` card of kind `block`: one block, shown whole.
 *   cards       Several of them as one group that wraps, three to a row,
 *               written as a fenced block whose lines are references:
 *
 *               ```cards
 *               [[block:blk_a]](Pricing notes)
 *               [[block:blk_b]](interviews-sept.docx)
 *               ```
 *
 *               A fence named `cards` with any other line in it stays a
 *               code block.
 *
 * A group of references of any kind (the context box dropped as one, `refgroup`):
 *
 *   refgroup    A header with its title and count, then a row per reference,
 *               written as a fenced block whose lines are references:
 *
 *               ```refs
 *               [[pr:atlas::445]](#445 Right-click context menu)
 *               [[repo:atlas]](northport/atlas)
 *               [[doc:doc_a]](Release notes)
 *               ```
 *
 *               A fence named `refs` with any other line in it stays a code
 *               block. It is a snapshot: nothing keeps it in step with what
 *               it was dropped from.
 *
 * The agent asks in a doc (`question.ts`):
 *
 *   question    A question of the agent's, with its options, written as a
 *               ```question fence. A fence that does not read as one stays
 *               a code block, as for `cards`.
 *   answered    A mark on the paragraph a pick was written as. It keeps the
 *               question, so "Change" can put it back; its Markdown form is
 *               the question fence with an `answer:` line.
 *
 * What is settled, in a table (`decisions.ts`):
 *
 *   decisions   Rows of key, value, state and why, written as a fenced
 *               block, one row per line:
 *
 *               ```decisions
 *               Users, year one | Under 1,000, 50 at once | you |
 *               Messages | About 20,000 a day | assumed | From 40 active people
 *               ```
 *
 *               The state is `you`, `recommended`, `assumed`, `open` or
 *               `limit`; the why may be empty. `\|` and `\\` stand for a bar
 *               and a backslash inside a field. A fence with no rows is an
 *               empty table. The node keeps the fence's lines in its `rows`
 *               attribute. A fence that does not read stays a code block.
 *
 * A data model, in tables (`schema-block.ts`):
 *
 *   schemaBlock Tables and their fields (name, type, constraints, note),
 *               written as a fenced block, a `## name | note` line per
 *               table and a line per field under it:
 *
 *               ```schema
 *               ## users | Who signs in
 *               email | text | unique, not null | Sign-in address
 *               ```
 *
 *               The node keeps the fence's lines in its `tables` attribute.
 *               A fence that does not read stays a code block.
 *
 * Math (`math.ts`): `$x^2$` in a line is `mathInline`, `$$` lines around TeX
 * are `mathBlock`. A `$` that is money stays text.
 */
export const ATTACHMENT_TYPES = ["noteImage", "noteFile", "noteLink"] as const;
export type AttachmentType = (typeof ATTACHMENT_TYPES)[number];

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/** A non-empty path inside the workspace home, by the rules of `BlockPath`, that cannot be mistaken for a URL. */
export function isWorkspacePath(value: unknown): value is string {
	return typeof value === "string" && value !== "" && !SCHEME.test(value) && !/^[#?]/.test(value) && !/[\u0000-\u001f\u007f]/.test(value) && BlockPath.safeParse(value).success;
}

/** An `http(s)` address, the only kind a link card opens. */
export function isWebUrl(value: unknown): value is string {
	if (typeof value !== "string" || !/^https?:\/\//i.test(value) || /\s/.test(value)) return false;
	try {
		return new URL(value).hostname !== "";
	} catch {
		return false;
	}
}

/**
 * `project`, `prototype`, `canvas` and `research` point at a workspace object by its id; `branch` is `<repo>::<branch>`
 * and `pr` is `<repo>::<number>`: a moving reference, resolved against the repository when it is read.
 */
export const REFERENCE_KINDS = ["image", "file", "link", "block", "repo", "code", "doc", "project", "prototype", "canvas", "research", "branch", "pr", "issue", "task", "cycle", "calendar-entry", "conversation", "conversation-message", "person", "date", "object", "run", "app"] as const;
export type ReferenceKind = (typeof REFERENCE_KINDS)[number];
/** The two nodes a reference can be: a card of its own, or a chip in the text. */
export const REFERENCE_TYPES = ["reference", "mention"] as const;

/** What a reference says: the kind of thing, where it is, and what it is called. */
export interface Reference {
	kind: ReferenceKind;
	/** A path, a web address, a block id, a repository's directory name, `<repo>/<path>[#L<from>[-<to>]]` or a doc id, by `kind`. */
	target: string;
	title: string;
}

const REPO_SLUG = /^[a-z0-9][a-z0-9._-]{0,63}$/;

/** The name of a repository's directory (`repos/<slug>`, `<container>/<slug>`): the pattern the runner accepts. */
export const isRepoSlug = (value: unknown): value is string => typeof value === "string" && REPO_SLUG.test(value) && !value.includes("..");

/** What a `code` reference points at: a repository by its directory name, a path inside it, maybe a ref and some lines. */
export interface CodeTarget {
	repo: string;
	path: string;
	/** A branch, tag or commit the file is read at: `<repo>/<path>::<ref>`. Without it the file is read at the checkout's own branch. */
	ref?: string;
	from?: number;
	to?: number;
}

const LINES = /#L(\d+)(?:-(\d+))?$/;

/** A `code` reference's target, read: null when any part of it is not allowed. */
export function parseCodeTarget(target: unknown): CodeTarget | null {
	if (typeof target !== "string") return null;
	const lines = LINES.exec(target);
	const body = lines ? target.slice(0, lines.index) : target;
	const at = body.lastIndexOf("::");
	const ref = at < 0 ? undefined : body.slice(at + 2);
	if (ref !== undefined && !isGitRef(ref)) return null;
	const rest = at < 0 ? body : body.slice(0, at);
	const slash = rest.indexOf("/");
	if (slash < 1) return null;
	const repo = rest.slice(0, slash);
	const path = rest.slice(slash + 1);
	if (!isRepoSlug(repo) || !isWorkspacePath(path)) return null;
	const base: CodeTarget = ref === undefined ? { repo, path } : { repo, path, ref };
	if (!lines) return base;
	const from = Number(lines[1]);
	const to = lines[2] === undefined ? undefined : Number(lines[2]);
	if (!Number.isSafeInteger(from) || from < 1 || (to !== undefined && (!Number.isSafeInteger(to) || to < from))) return null;
	return to === undefined ? { ...base, from } : { ...base, from, to };
}

/** A branch, tag or commit name by git's own rules, narrowed to what can be written in a reference. */
export function isGitRef(value: unknown): value is string {
	return typeof value === "string" && /^[A-Za-z0-9._\-/+@#]{1,200}$/.test(value) && !value.includes("..") && !value.startsWith("/") && !value.endsWith("/") && !value.endsWith(".lock") && !value.includes("//");
}

/** `<repo>::<branch>` or `<repo>::<number>`, read; null when any part is not allowed. */
export function parseRepoRef(target: unknown): { repo: string; ref: string } | null {
	if (typeof target !== "string") return null;
	const at = target.indexOf("::");
	if (at < 1) return null;
	const repo = target.slice(0, at);
	const ref = target.slice(at + 2);
	return isRepoSlug(repo) && isGitRef(ref) ? { repo, ref } : null;
}

const OBJECT_ID = /^[A-Za-z0-9_-]{1,128}$/;

export const isReferenceKind = (value: unknown): value is ReferenceKind => typeof value === "string" && (REFERENCE_KINDS as readonly string[]).includes(value);

/** Whether `target` is something a reference of this kind may point at. Everything a reference is drawn from or opens goes through this. */
export function isReferenceTarget(kind: unknown, target: unknown): target is string {
	switch (kind) {
		case "image":
		case "file":
			return isWorkspacePath(target);
		case "link":
			return isWebUrl(target);
		case "block":
			return BlockId.safeParse(target).success;
		case "repo":
			return isRepoSlug(target);
		case "code":
			return parseCodeTarget(target) !== null;
		case "doc":
			return DocId.safeParse(target).success;
		case "project":
		case "prototype":
		case "canvas":
		case "research":
			return typeof target === "string" && OBJECT_ID.test(target);
		case "branch":
			return parseRepoRef(target) !== null;
		case "pr":
		case "issue":
			return /^[a-z0-9][a-z0-9._-]{0,63}::[1-9]\d{0,8}$/.test(String(target));
		case "task":
		case "cycle":
		case "calendar-entry":
		case "conversation":
		case "conversation-message":
		case "person":
		// A run and a hosted app by their ids (wave 21): a doc shows each as a live card with its state.
		case "run":
		case "app":
			return typeof target === "string" && OBJECT_ID.test(target);
		case "date":
			return typeof target === "string" && /^\d{4}-\d{2}-\d{2}$/.test(target);
		case "object":
			// Any object of the registry (an item, a run, an agent, a prototype…) by its `obj_…` id.
			return typeof target === "string" && /^obj_[A-Za-z0-9_-]{1,124}$/.test(target);
		default:
			return false;
	}
}

/** The reference a node holds, or null for a node that is not one or whose target is not allowed. */
export function referenceOf(node: { type: { name: string }; attrs: Record<string, unknown> }): Reference | null {
	if (node.type.name !== "reference" && node.type.name !== "mention") return null;
	const { kind, target, title } = node.attrs;
	return isReferenceKind(kind) && isReferenceTarget(kind, target) ? { kind, target, title: typeof title === "string" ? title : "" } : null;
}

/** What a reference is called when it has no label of its own. */
export const referenceLabel = (ref: { kind?: unknown; target?: unknown; title?: unknown }): string => {
	const title = typeof ref.title === "string" ? ref.title.trim() : "";
	const target = typeof ref.target === "string" ? ref.target : "";
	return title || (ref.kind === "image" || ref.kind === "file" ? baseName(target) : ref.kind === "code" ? baseName(parseCodeTarget(target)?.path ?? target) : target) || "Reference";
};

/** Last segment of a path: the name shown for an attachment without a title. */
export const baseName = (path: string): string => path.split("/").pop() || path;

/** What attribute parsers need of an element. The API and the runner compile this file without DOM types. */
type Attributed = { getAttribute(name: string): string | null; hasAttribute(name: string): boolean };

const text = (name: string, attribute: string) => ({
	default: "",
	parseHTML: (element: Attributed) => element.getAttribute(attribute) ?? "",
	renderHTML: (attrs: Record<string, unknown>) => ({ [attribute]: String(attrs[name] ?? "") }),
});

const attachment = (name: AttachmentType | "reference", marker: string, attributes: () => Record<string, object>, label: (attrs: Record<string, unknown>) => string) =>
	Node.create({
		name,
		group: "attachment",
		atom: true,
		selectable: true,
		// Moved by the block handle, with pointer events: the browser's own drag does not work on touch screens.
		draggable: false,
		addAttributes: attributes,
		parseHTML: () => [{ tag: `div[${marker}]` }],
		renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { [marker]: "" })],
		renderText: ({ node }) => label(node.attrs),
	});

const NoteImage = attachment(
	"noteImage",
	"data-note-image",
	() => ({ path: text("path", "data-path"), title: text("title", "data-title") }),
	(attrs) => String(attrs.title || baseName(String(attrs.path ?? ""))),
);

const NoteFile = attachment(
	"noteFile",
	"data-note-file",
	() => ({
		path: text("path", "data-path"),
		title: text("title", "data-title"),
		/** Bytes, when known. */
		size: {
			default: null,
			parseHTML: (element: Attributed) => {
				const size = Number(element.getAttribute("data-size") ?? "");
				return element.hasAttribute("data-size") && Number.isSafeInteger(size) && size >= 0 ? size : null;
			},
			renderHTML: (attrs: Record<string, unknown>) => (typeof attrs.size === "number" ? { "data-size": String(attrs.size) } : {}),
		},
	}),
	(attrs) => String(attrs.title || baseName(String(attrs.path ?? ""))),
);

const NoteLink = attachment(
	"noteLink",
	"data-note-link",
	() => ({ url: text("url", "data-url"), title: text("title", "data-title") }),
	(attrs) => String(attrs.title || attrs.url || ""),
);

/** A card folded to one row (a prototype in a doc). Kept on the node, so it syncs with the doc and survives a reload. */
const collapsed = {
	default: false,
	parseHTML: (element: Attributed) => element.hasAttribute("data-collapsed"),
	renderHTML: (attrs: Record<string, unknown>) => (attrs.collapsed ? { "data-collapsed": "" } : {}),
};

/** A card that starts as one row, unfolded to show what it holds (a canvas in a doc). Kept on the node like `collapsed`. */
const expanded = {
	default: false,
	parseHTML: (element: Attributed) => element.hasAttribute("data-expanded"),
	renderHTML: (attrs: Record<string, unknown>) => (attrs.expanded ? { "data-expanded": "" } : {}),
};

const referenceAttributes = () => ({ kind: text("kind", "data-kind"), target: text("target", "data-target"), title: text("title", "data-title"), collapsed, expanded });

/** A reference alone on its line: a card among the blocks of the document. */
const ReferenceCard = attachment("reference", "data-reference", referenceAttributes, referenceLabel);

/** A reference inside text: a chip. It is one character wide to the caret and cannot be typed in. */
const Mention = Node.create({
	name: "mention",
	group: "inline",
	inline: true,
	atom: true,
	selectable: true,
	draggable: false,
	addAttributes: referenceAttributes,
	parseHTML: () => [{ tag: "span[data-mention]" }],
	renderHTML: ({ node, HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes, { "data-mention": "" }), referenceLabel(node.attrs)],
	renderText: ({ node }) => referenceLabel(node.attrs),
});

/** Blocks of a board placed together on a page (see above): only embeds inside, in their order. */
const Cards = Node.create({
	name: "cards",
	group: "attachment",
	content: "reference*",
	selectable: true,
	draggable: false,
	isolating: true,
	parseHTML: () => [{ tag: "div[data-cards]" }],
	renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-cards": "" }), 0],
});

/** References of any kind as one group (see above): only references inside, in their order. */
const RefGroup = Node.create({
	name: "refgroup",
	group: "attachment",
	content: "reference*",
	selectable: true,
	draggable: false,
	isolating: true,
	addAttributes: () => ({ title: { default: "Context", parseHTML: (element: Attributed) => element.getAttribute("data-title") || "Context", renderHTML: (attrs: Record<string, unknown>) => ({ "data-title": attrs.title }) } }),
	parseHTML: () => [{ tag: "div[data-refgroup]" }],
	renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-refgroup": "" }), 0],
});

const questionAttributes = () => ({ id: text("id", "data-id"), chat: text("chat", "data-chat"), of: text("of", "data-of"), question: text("question", "data-text"), options: text("options", "data-options") });

/** A question of the agent's, with its options (see above). Drawn by the doc's editor; elsewhere it reads as its question. */
const Question = Node.create({
	name: "question",
	group: "attachment",
	atom: true,
	selectable: true,
	draggable: false,
	addAttributes: questionAttributes,
	parseHTML: () => [{ tag: "div[data-agent-question]" }],
	renderHTML: ({ node, HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-agent-question": "" }), String(node.attrs.question ?? "")],
	renderText: ({ node }) => String(node.attrs.question ?? ""),
});

/** A table of decisions (see above). Drawn by the doc's editor; elsewhere it reads as its fence's lines. */
const Decisions = Node.create({
	name: "decisions",
	group: "attachment",
	atom: true,
	selectable: true,
	draggable: false,
	addAttributes: () => ({ rows: text("rows", "data-rows") }),
	parseHTML: () => [{ tag: "div[data-decisions]" }],
	renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-decisions": "" })],
	renderText: ({ node }) => String(node.attrs.rows ?? ""),
});

/** A data model's tables (see above). Drawn by every editor; elsewhere it reads as its fence's lines. */
const SchemaBlock = Node.create({
	name: "schemaBlock",
	group: "attachment",
	atom: true,
	selectable: true,
	draggable: false,
	addAttributes: () => ({ tables: text("tables", "data-tables") }),
	parseHTML: () => [{ tag: "div[data-schema-block]" }],
	renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-schema-block": "" })],
	renderText: ({ node }) => String(node.attrs.tables ?? ""),
});

/** A mod's view or a stored entity drawn in the doc (`view-block.ts`). Editors draw it live; elsewhere it reads as its label. */
const ViewBlockNode = Node.create({
	name: "viewBlock",
	group: "attachment",
	atom: true,
	selectable: true,
	draggable: false,
	addAttributes: () => ({
		view: text("view", "data-view"),
		entity: text("entity", "data-entity"),
		kind: text("kind", "data-kind"),
		label: text("label", "data-label"),
		mode: text("mode", "data-mode"),
		at: text("at", "data-at"),
	}),
	parseHTML: () => [{ tag: "div[data-view-block]" }],
	renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-view-block": "" })],
	renderText: ({ node }) => String(node.attrs.label || node.attrs.view || node.attrs.entity || ""),
});

/** The pick written into a doc in a question's place (see above), with the question and when it was picked. */
const Answered = Mark.create({
	name: "answered",
	addAttributes: () => ({ ...questionAttributes(), at: text("at", "data-at") }),
	parseHTML: () => [{ tag: "span[data-answered]" }],
	renderHTML: ({ HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes, { "data-answered": "" }), 0],
});

/** A callout's tones, GitHub's alert kinds: `> [!NOTE]`, `> [!TIP]`, … */
export const CALLOUT_TONES = ["note", "tip", "important", "warning", "caution"] as const;
export type CalloutTone = (typeof CALLOUT_TONES)[number];
export const isCalloutTone = (value: unknown): value is CalloutTone => typeof value === "string" && (CALLOUT_TONES as readonly string[]).includes(value);

/**
 * A callout: text blocks on a tinted surface (Pane's `.p-doc-callout`, no side edge). Its markdown is a quote
 * whose first line is the tone, `> [!WARNING]`.
 */
const Callout = Node.create({
	name: "callout",
	group: "block",
	content: "block+",
	defining: true,
	addAttributes: () => ({
		tone: {
			default: "note",
			// The element's one read here, typed without the DOM: the API (no DOM library) builds this schema too.
			parseHTML: (element: { getAttribute(name: string): string | null }) => {
				const tone = element.getAttribute("data-tone");
				return isCalloutTone(tone) ? tone : "note";
			},
			renderHTML: (attrs: Record<string, unknown>) => ({ "data-tone": isCalloutTone(attrs.tone) ? attrs.tone : "note" }),
		},
	}),
	parseHTML: () => [{ tag: "div[data-callout]" }],
	renderHTML: ({ node, HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-callout": "", class: `doc-callout p-doc-callout ${isCalloutTone(node.attrs.tone) ? node.attrs.tone : "note"}` }), 0],
});

/** Text blocks anywhere; attachments only as blocks of the document itself. */
const Doc = Node.create({ name: "doc", topNode: true, content: "(block | attachment)+" });

/**
 * A table is what a GFM pipe table can say: rows of cells, each one line of
 * text (a single paragraph), the first row the header, a column alignment.
 * Anything richer (merged cells, lists in a cell) has no markdown form and
 * is flattened when the document is written.
 */
const cellContent = { content: "paragraph" };

/**
 * Markdown has no underline, so nothing makes one any more: no shortcut, no
 * pasted `<u>`. The mark stays in the schema only because documents written
 * before may hold it (an unknown mark would drop their text); it is drawn
 * and saved as plain text.
 */
const Underline = Mark.create({
	name: "underline",
	parseHTML: () => [],
	renderHTML: () => ["span", 0],
	// The browser's own underline would be undone by the next save.
	addKeyboardShortcuts: () => ({ "Mod-u": () => true, "Mod-U": () => true }),
});

/**
 * What the editor links by itself while someone types: only what the markdown reader also takes for a bare link,
 * an address written with its scheme. `spec.md`, `example.com` and `readme.txt` are words, not addresses.
 */
export const isBareLink = (text: string): boolean => /^(?:https?:\/\/|mailto:)\S/i.test(text);

/** Marks a transaction that removed a link on purpose: `{ from, to }` of the text that must stay unlinked. */
export const unlinkedKey = new PluginKey<{ from: number; to: number }[]>("unlinked");

/** Marks the transaction as removing the link over its selection on purpose: that text stays unlinked. */
export const keepUnlinked = (tr: Transaction): Transaction => tr.setMeta(unlinkedKey, { from: tr.selection.from, to: tr.selection.to });

/**
 * A link someone removed stays removed. Autolink looks at the word before every space typed, so without this an
 * address unlinked a moment ago is a link again at the next keystroke. The ranges live for the editing session;
 * in the file the address is written escaped (`https:\//…`), which is what keeps it text after a reload.
 */
const KeepUnlinked = Extension.create({
	name: "keepUnlinked",
	addProseMirrorPlugins() {
		const link = this.editor.schema.marks.link;
		return [
			new Plugin({
				key: unlinkedKey,
				state: {
					init: () => [],
					apply(tr, ranges: { from: number; to: number }[]) {
						const meta = tr.getMeta(unlinkedKey) as { from: number; to: number } | "kept" | undefined;
						// Someone set a link by hand over an unlinked range: that is a decision too.
						const relinked = !meta && tr.getMeta("preventAutolink") && tr.docChanged;
						let next = ranges
							.map(({ from, to }) => {
								// Text typed at the end of the address belongs to it, up to the next space.
								const start = tr.mapping.map(from, 1);
								let end = tr.mapping.map(to, 1);
								if (end <= start) return null;
								const space = tr.doc.textBetween(start, Math.min(end, tr.doc.content.size), "\n", " ").search(/\s/);
								if (space >= 0) end = start + space;
								return end > start ? { from: start, to: end } : null;
							})
							.filter((range): range is { from: number; to: number } => range !== null);
						if (relinked) next = next.filter((range) => range.to <= tr.selection.from || range.from >= tr.selection.to);
						if (meta && meta !== "kept" && meta.to > meta.from) next = [...next, meta];
						return next;
					},
				},
				appendTransaction(transactions, _old, state) {
					if (!link || !transactions.some((tr) => tr.docChanged)) return null;
					// Links another person (or an explicit Link) set are theirs to set.
					if (transactions.some((tr) => tr.getMeta("y-sync$") || (tr.getMeta("preventAutolink") && !tr.getMeta(unlinkedKey)))) return null;
					const ranges = unlinkedKey.getState(state) ?? [];
					const tr = state.tr;
					for (const { from, to } of ranges) if (state.doc.rangeHasMark(from, to, link)) tr.removeMark(from, to, link);
					return tr.steps.length ? tr.setMeta("preventAutolink", true).setMeta(unlinkedKey, "kept") : null;
				},
			}),
		];
	},
});

/**
 * The one rich-text schema for notes and specs. The web editor, and the
 * runner when it turns documents into markdown files, both build it from
 * these extensions, so a document means the same thing everywhere.
 * History is off: undo comes from the collaborative document.
 */
export const docExtensions = (): Extensions => [
	Doc,
	StarterKit.configure({ document: false, undoRedo: false, underline: false, link: { openOnClick: false, autolink: true, shouldAutoLink: isBareLink } }),
	KeepUnlinked,
	Underline,
	TaskList,
	TaskItem.configure({ nested: true }),
	Callout,
	// The wrapper lets a table wider than its note scroll on its own.
	Table.configure({ renderWrapper: true }),
	TableRow,
	TableHeader.extend(cellContent),
	TableCell.extend(cellContent),
	NoteImage,
	NoteFile,
	NoteLink,
	ReferenceCard,
	Mention,
	Cards,
	RefGroup,
	Question,
	Answered,
	Decisions,
	SchemaBlock,
	ViewBlockNode,
	MathInline,
	MathBlock,
];

export const docSchema = getSchema(docExtensions());
