/**
 * A JSON file as a tree of nodes for Pane's Tree: objects and arrays are folders (`key {3}`, `key [12]`), values are
 * leaves (`key: "text"`). Pure and capped, so a big file stays quick: at most `JSON_MAX_NODES` nodes and
 * `JSON_MAX_CHILDREN` children a folder; what is left out is said in a last leaf.
 */
import type { TreeNode } from "@yard/shared/ui";

export const JSON_MAX_NODES = 3000;
export const JSON_MAX_CHILDREN = 200;
const VALUE_MAX = 120;

export interface JsonTree {
	nodes: TreeNode[];
	/** The folders open at first: the top level, and one more when the top is a single object or array. */
	expanded: string[];
	/** Nodes left out past the caps. */
	more: number;
}

export type JsonTreeResult = { ok: true; tree: JsonTree } | { ok: false; error: string };

const leafText = (v: unknown): string => {
	if (typeof v === "string") {
		const s = JSON.stringify(v.length > VALUE_MAX ? `${v.slice(0, VALUE_MAX)}…` : v);
		return s;
	}
	return String(v);
};

const leafIcon = (v: unknown): TreeNode["icon"] => (typeof v === "string" ? "quote" : typeof v === "number" ? "hash" : v === null ? "circle-slash" : "type");

export function jsonTree(value: unknown): JsonTree {
	let count = 0;
	let more = 0;
	const walk = (v: unknown, key: string, id: string, depth: number): TreeNode | null => {
		if (count >= JSON_MAX_NODES) {
			more++;
			return null;
		}
		count++;
		if (v !== null && typeof v === "object") {
			const entries: [string, unknown][] = Array.isArray(v) ? v.map((x, i) => [String(i), x]) : Object.entries(v as Record<string, unknown>);
			const label = `${key}${Array.isArray(v) ? ` [${entries.length}]` : ` {${entries.length}}`}`;
			const children: TreeNode[] = [];
			for (const [k, x] of entries.slice(0, JSON_MAX_CHILDREN)) {
				const node = walk(x, k, `${id}/${k.replaceAll("/", "~1")}`, depth + 1);
				if (node) children.push(node);
			}
			const left = Math.max(0, entries.length - JSON_MAX_CHILDREN);
			if (left) {
				more += left;
				children.push({ id: `${id}/…`, label: `… ${left.toLocaleString("en")} more`, icon: "ellipsis" });
			}
			return { id, label, icon: "braces", children };
		}
		return { id, label: `${key}: ${leafText(v)}`, icon: leafIcon(v) };
	};
	const root = walk(value, "root", "$", 0)!;
	const top = root.children ?? [];
	const nodes = root.children ? top : [root];
	const expanded = top.length === 1 && top[0]!.children ? [top[0]!.id] : [];
	return { nodes, expanded, more };
}

export function parseJsonTree(text: string): JsonTreeResult {
	try {
		return { ok: true, tree: jsonTree(JSON.parse(text)) };
	} catch (err) {
		return { ok: false, error: `It is not JSON: ${(err as Error).message}` };
	}
}
