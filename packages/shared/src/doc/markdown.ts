import type { Node as PmNode } from "@tiptap/pm/model";
import { updateYFragment, yXmlFragmentToProseMirrorRootNode } from "@tiptap/y-tiptap";
import MarkdownIt from "markdown-it";
import { MarkdownParser, MarkdownSerializer, type MarkdownSerializerState } from "prosemirror-markdown";
import type * as Y from "yjs";
import { docSchema } from "./schema.ts";

// Images and tables have no node in the schema, so they stay as literal text instead of failing the parse.
const md = new MarkdownIt("commonmark", { html: false, linkify: false }).enable("strikethrough").disable(["image"]);

const parser = new MarkdownParser(docSchema, md, {
	blockquote: { block: "blockquote" },
	paragraph: { block: "paragraph" },
	list_item: { block: "listItem" },
	bullet_list: { block: "bulletList" },
	ordered_list: { block: "orderedList", getAttrs: (tok) => ({ start: Number(tok.attrGet("start") ?? 1) }) },
	heading: { block: "heading", getAttrs: (tok) => ({ level: Number(tok.tag.slice(1)) }) },
	code_block: { block: "codeBlock", noCloseToken: true },
	fence: { block: "codeBlock", getAttrs: (tok) => ({ language: tok.info.trim() || null }), noCloseToken: true },
	hr: { node: "horizontalRule" },
	hardbreak: { node: "hardBreak" },
	em: { mark: "italic" },
	strong: { mark: "bold" },
	s: { mark: "strike" },
	link: { mark: "link", getAttrs: (tok) => ({ href: tok.attrGet("href") }) },
	code_inline: { mark: "code", noCloseToken: true },
});

type Json = { type: string; attrs?: Record<string, unknown>; content?: Json[]; text?: string; marks?: unknown[] };

const TASK = /^\[( |x|X)\] ?/;

/** `- [ ] item` parses as a bullet list; turn lists made only of such items into task lists. */
function liftTaskLists(node: Json): Json {
	const content = node.content?.map(liftTaskLists);
	if (node.type !== "bulletList" || !content?.length) return { ...node, ...(content ? { content } : {}) };
	const firstText = (item: Json) => item.content?.[0]?.type === "paragraph" ? item.content[0].content?.[0] : undefined;
	if (!content.every((item) => item.type === "listItem" && typeof firstText(item)?.text === "string" && TASK.test(firstText(item)!.text!))) return { ...node, content };
	return {
		type: "taskList",
		content: content.map((item) => {
			const text = firstText(item)!;
			const checked = TASK.exec(text.text!)![1] !== " ";
			const rest = text.text!.replace(TASK, "");
			const paragraph = item.content![0]!;
			const inline = rest ? [{ ...text, text: rest }, ...paragraph.content!.slice(1)] : paragraph.content!.slice(1);
			return { type: "taskItem", attrs: { checked }, content: [{ ...paragraph, ...(inline.length ? { content: inline } : { content: undefined }) }, ...item.content!.slice(1)] };
		}),
	};
}

const strip = (node: Json): Json => {
	const out: Json = { ...node };
	if (out.content === undefined) delete out.content;
	else out.content = out.content.map(strip);
	return out;
};

export function markdownToNode(markdown: string): PmNode {
	const parsed = parser.parse(markdown.replace(/\r\n/g, "\n"));
	return docSchema.nodeFromJSON(strip(liftTaskLists(parsed.toJSON() as Json)));
}

const serializer = new MarkdownSerializer(
	{
		blockquote: (state, node) => state.wrapBlock("> ", null, node, () => state.renderContent(node)),
		codeBlock: (state, node) => {
			state.write(`\`\`\`${(node.attrs.language as string | null) ?? ""}\n`);
			state.text(node.textContent, false);
			state.ensureNewLine();
			state.write("```");
			state.closeBlock(node);
		},
		heading: (state, node) => {
			state.write(`${"#".repeat(node.attrs.level as number)} `);
			state.renderInline(node);
			state.closeBlock(node);
		},
		horizontalRule: (state, node) => {
			state.write("---");
			state.closeBlock(node);
		},
		bulletList: (state, node) => state.renderList(node, "  ", () => "- "),
		orderedList: (state, node) => {
			const start = (node.attrs.start as number) || 1;
			state.renderList(node, "   ", (i) => `${start + i}. `);
		},
		listItem: (state, node) => state.renderContent(node),
		taskList: (state, node) => state.renderList(node, "  ", (i) => `- [${node.child(i).attrs.checked ? "x" : " "}] `),
		taskItem: (state, node) => state.renderContent(node),
		paragraph: (state, node) => {
			state.renderInline(node);
			state.closeBlock(node);
		},
		hardBreak: (state: MarkdownSerializerState, node, parent, index) => {
			for (let i = index + 1; i < parent.childCount; i++) {
				if (parent.child(i).type !== node.type) {
					state.write("\\\n");
					return;
				}
			}
		},
		text: (state, node) => state.text(node.text ?? ""),
	},
	{
		italic: { open: "*", close: "*", mixable: true, expelEnclosingWhitespace: true },
		bold: { open: "**", close: "**", mixable: true, expelEnclosingWhitespace: true },
		strike: { open: "~~", close: "~~", mixable: true, expelEnclosingWhitespace: true },
		underline: { open: "", close: "" },
		code: { open: "`", close: "`", escape: false },
		link: {
			open: "[",
			close: (_state, mark) => `](${(mark.attrs.href as string).replace(/[()"]/g, "\\$&")})`,
			mixable: true,
		},
	},
);

export function nodeToMarkdown(node: PmNode): string {
	const out = serializer.serialize(node, { tightLists: true }).trimEnd();
	return out ? `${out}\n` : "";
}

/** The markdown a collaborative fragment (a note or a spec) materialises to. */
export function fragmentToMarkdown(fragment: Y.XmlFragment): string {
	return nodeToMarkdown(yXmlFragmentToProseMirrorRootNode(fragment, docSchema));
}

/**
 * Makes a fragment say what `markdown` says, changing only what differs so
 * open editors keep their cursors. Used when a file was edited on disk (by
 * an agent, or by hand in a terminal).
 */
export function applyMarkdownToFragment(fragment: Y.XmlFragment, markdown: string, origin: unknown = "file"): void {
	const doc = fragment.doc;
	if (!doc) throw new Error("fragment is not attached to a document");
	const node = markdownToNode(markdown);
	doc.transact(() => {
		updateYFragment(doc, fragment, node, { mapping: new Map(), isOMark: new Map() });
	}, origin);
}

/** First heading or line of text, for block titles. */
export function titleFromMarkdown(markdown: string, fallback = "Note"): string {
	for (const line of markdown.split("\n")) {
		const text = line.replace(/^#{1,6}\s+/, "").replace(/^[-*]\s+(\[[ xX]\]\s+)?/, "").trim();
		if (text) return text.slice(0, 80);
	}
	return fallback;
}
