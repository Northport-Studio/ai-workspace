/**
 * A tree block's nodes from a Markdown outline or from JSON (`yard-canvas tree <file>`). Markdown: the first `# `
 * heading is the title; `##`…`######` headings and list items (`-`, `*`, `1.`) are nodes, a list nested by its
 * indentation and under the heading before it. In an item, `[[block:<id>]](label)` links the node to that block,
 * `[[sheet:<id>]](label)` to a sheet, and a Markdown link to a relative path (`[spec](spec.md)`) or a path in
 * backticks (`` `apps/api/src/x.ts` ``) to that file. JSON: `{ "title", "nodes": [...] }` or a list of nodes, each
 * `{ "title", "children"?, "link"?, "color"?, "collapsed"? }`, a link being `{ "block" | "sheet" | "path": … }` or a
 * string in the Markdown forms above. Node ids follow their place (`n1-2`), so making the tree again from an edited
 * outline keeps what was folded.
 */
import { BlockId, BlockPath, SheetId, TREE_COLORS, TreeNode, type TreeLink } from "./model.ts";

export interface Outline {
	title: string | null;
	nodes: TreeNode[];
}

/** At most this many nodes are read; the rest of a larger outline is left out. */
export const OUTLINE_MAX_NODES = 1000;

interface Draft {
	title: string;
	link?: TreeLink;
	color?: TreeNode["color"];
	collapsed?: boolean;
	children: Draft[];
}

const REF = /\[\[(block|sheet):([^\]\s]+)\]\](?:\(([^)]*)\))?/;
const MD_LINK = /\[([^\]]+)\]\(([^)\s]+)\)/;
const CODE_PATH = /`([^`\s]+\/[^`\s]+|[^`\s]+\.[A-Za-z0-9]{1,8})`/;

/** A node's title and link from one line of an outline. */
export function parseItem(text: string): { title: string; link?: TreeLink } {
	let title = text.trim();
	let link: TreeLink | undefined;
	const ref = REF.exec(title);
	if (ref) {
		const [whole, kind, target, label] = ref;
		const parsed = kind === "block" ? BlockId.safeParse(target) : SheetId.safeParse(target);
		if (parsed.success) link = kind === "block" ? { block: parsed.data } : { sheet: parsed.data };
		title = title.replace(whole, label?.trim() || target!).trim();
	}
	if (!link) {
		const md = MD_LINK.exec(title);
		if (md && !/^[a-z][a-z0-9+.-]*:/i.test(md[2]!)) {
			const path = BlockPath.safeParse(md[2]!.replace(/^\.\//, ""));
			if (path.success && path.data) {
				link = { path: path.data };
				title = title.replace(md[0], md[1]!).trim();
			}
		}
	}
	if (!link) {
		const code = CODE_PATH.exec(title);
		const path = code ? BlockPath.safeParse(code[1]!.replace(/^\.\//, "")) : null;
		if (code && path?.success && path.data) {
			link = { path: path.data };
			title = title.replace(code[0], code[1]!).trim();
		}
	}
	// Emphasis and a trailing colon say nothing a tree needs.
	title = title.replace(/^(\*\*|__)(.*)\1$/, "$2").replace(/[:：]\s*$/, "").trim();
	return { title: title.slice(0, 300) || "Untitled", ...(link ? { link } : {}) };
}

/** Nodes from a Markdown outline. */
export function parseMarkdownOutline(markdown: string): Outline {
	let title: string | null = null;
	const roots: Draft[] = [];
	/** The open nodes, by level. */
	const stack: { level: number; node: Draft }[] = [];
	/** Level of the last heading (list items hang below it), -1 before any. */
	let headingLevel = -1;
	let count = 0;
	let fenced = false;
	const add = (level: number, item: Draft) => {
		while (stack.length && stack.at(-1)!.level >= level) stack.pop();
		const parent = stack.at(-1)?.node;
		(parent ? parent.children : roots).push(item);
		stack.push({ level, node: item });
		count++;
	};
	for (const raw of markdown.replace(/\r\n?/g, "\n").split("\n")) {
		if (count >= OUTLINE_MAX_NODES) break;
		if (/^\s*```/.test(raw)) fenced = !fenced;
		if (fenced) continue;
		const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(raw);
		if (heading) {
			const depth = heading[1]!.length;
			if (depth === 1 && title === null && roots.length === 0) {
				title = parseItem(heading[2]!).title;
				continue;
			}
			headingLevel = Math.max(0, depth - 2);
			add(headingLevel, { ...parseItem(heading[2]!), children: [] });
			continue;
		}
		const item = /^(\s*)(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/.exec(raw);
		if (item && item[2]!.trim()) {
			const indent = item[1]!.replace(/\t/g, "  ").length;
			add(headingLevel + 1 + Math.floor(indent / 2), { ...parseItem(item[2]!), children: [] });
		}
	}
	return { title, nodes: finish(roots) };
}

/** Nodes from JSON: `{ title, nodes }` or a list of nodes. Throws on what is not JSON or not a tree. */
export function parseJsonOutline(text: string): Outline {
	const data: unknown = JSON.parse(text);
	const list = Array.isArray(data) ? data : data && typeof data === "object" && Array.isArray((data as { nodes?: unknown }).nodes) ? (data as { nodes: unknown[] }).nodes : null;
	if (!list) throw new Error("expected a list of nodes, or an object with `nodes`");
	const title = !Array.isArray(data) && typeof (data as { title?: unknown }).title === "string" ? ((data as { title: string }).title.trim() || null) : null;
	let count = 0;
	const read = (items: unknown[]): Draft[] =>
		items.flatMap((value) => {
			if (count >= OUTLINE_MAX_NODES || !value || typeof value !== "object") return [];
			const node = value as Record<string, unknown>;
			const name = typeof node.title === "string" ? node.title : typeof node.name === "string" ? node.name : null;
			if (name === null) return [];
			count++;
			const parsed = parseItem(name);
			const link = typeof node.link === "string" ? parseLinkString(node.link) : readLink(node.link);
			const color = TREE_COLORS.find((c) => c === node.color);
			return [{ ...parsed, ...(link ? { link } : {}), ...(color ? { color } : {}), ...(node.collapsed === true ? { collapsed: true } : {}), children: Array.isArray(node.children) ? read(node.children) : [] }];
		});
	return { title, nodes: finish(read(list)) };
}

const readLink = (value: unknown): TreeLink | undefined => {
	if (!value || typeof value !== "object") return undefined;
	const v = value as Record<string, unknown>;
	if (typeof v.block === "string" && BlockId.safeParse(v.block).success) return { block: v.block };
	if (typeof v.sheet === "string" && SheetId.safeParse(v.sheet).success) return { sheet: v.sheet };
	if (typeof v.path === "string") {
		const path = BlockPath.safeParse(v.path.replace(/^\.\//, ""));
		if (path.success && path.data) return { path: path.data };
	}
	return undefined;
};

const parseLinkString = (value: string): TreeLink | undefined => {
	const m = /^(block|sheet):(.+)$/.exec(value.trim());
	if (m) return readLink({ [m[1]!]: m[2] });
	return readLink({ path: value.trim() });
};

/** Ids by place, and the schema's bounds (at most 200 children a node). */
function finish(drafts: Draft[], prefix = "n"): TreeNode[] {
	return drafts.slice(0, 200).map((draft, i) => {
		const id = `${prefix}${i + 1}`;
		return TreeNode.parse({ id, title: draft.title, link: draft.link, color: draft.color, collapsed: draft.collapsed, children: finish(draft.children, `${id}-`) });
	});
}

/** The outline in a file: JSON when it is `.json` (or reads as JSON), Markdown otherwise. */
export function parseOutline(text: string, name = ""): Outline {
	if (name.toLowerCase().endsWith(".json")) return parseJsonOutline(text);
	const trimmed = text.trimStart();
	if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
		try {
			return parseJsonOutline(text);
		} catch {
			// Markdown that happens to start with a bracket.
		}
	}
	return parseMarkdownOutline(text);
}

/** `next` with what was folded in `before` kept, node by node (ids follow places, so an unchanged place keeps its fold). */
export function keepFolds(before: readonly TreeNode[], next: TreeNode[]): TreeNode[] {
	const folded = new Map<string, boolean>();
	const walk = (nodes: readonly TreeNode[]) => nodes.forEach((n) => (n.collapsed !== undefined && folded.set(n.id, n.collapsed), walk(n.children)));
	walk(before);
	const apply = (nodes: TreeNode[]): TreeNode[] => nodes.map((n) => ({ ...n, ...(n.collapsed === undefined && folded.has(n.id) ? { collapsed: folded.get(n.id)! } : {}), children: apply(n.children) }));
	return apply(next);
}
