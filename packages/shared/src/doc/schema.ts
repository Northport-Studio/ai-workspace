import { getSchema, mergeAttributes, Node, type Extensions } from "@tiptap/core";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import StarterKit from "@tiptap/starter-kit";
import { BlockPath } from "../canvas/model.ts";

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

/** Last segment of a path: the name shown for an attachment without a title. */
export const baseName = (path: string): string => path.split("/").pop() || path;

/** What attribute parsers need of an element. The API and the runner compile this file without DOM types. */
type Attributed = { getAttribute(name: string): string | null; hasAttribute(name: string): boolean };

const text = (name: string, attribute: string) => ({
	default: "",
	parseHTML: (element: Attributed) => element.getAttribute(attribute) ?? "",
	renderHTML: (attrs: Record<string, unknown>) => ({ [attribute]: String(attrs[name] ?? "") }),
});

const attachment = (name: AttachmentType, marker: string, attributes: () => Record<string, object>, label: (attrs: Record<string, unknown>) => string) =>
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

/** Text blocks anywhere; attachments only as blocks of the document itself. */
const Doc = Node.create({ name: "doc", topNode: true, content: "(block | attachment)+" });

/**
 * The one rich-text schema for notes and specs. The web editor, and the
 * runner when it turns documents into markdown files, both build it from
 * these extensions, so a document means the same thing everywhere.
 * History is off: undo comes from the collaborative document.
 */
export const docExtensions = (): Extensions => [
	Doc,
	StarterKit.configure({ document: false, undoRedo: false, link: { openOnClick: false, autolink: true } }),
	TaskList,
	TaskItem.configure({ nested: true }),
	NoteImage,
	NoteFile,
	NoteLink,
];

export const docSchema = getSchema(docExtensions());
