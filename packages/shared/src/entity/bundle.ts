/**
 * What an entity is to the agent: a title, a summary, text, the files it brings and the entities it holds. An
 * evaluator returns one `ContextLeaf` (its own part, and the refs it holds); `collect` walks the refs, once each,
 * within a size budget.
 */
import type { EntityRef } from "./ref.ts";
import { entityKey } from "./ref.ts";
import { entityKindOf } from "./kinds.ts";

export interface ContextFile {
	path: string;
	/** Where the path is read from: the workspace home, or a repository's directory name. */
	root: string;
	/** The ref a repository file is read at. */
	ref?: string;
}

export interface ContextLeaf {
	title: string;
	summary: string;
	text: string;
	files: ContextFile[];
	/** The entities this one references or holds, to be followed. */
	refs: EntityRef[];
}

export interface ContextBundle {
	ref: EntityRef;
	title: string;
	summary: string;
	text: string;
	files: ContextFile[];
	children: ContextBundle[];
	/** Left out for size, a cycle, or because it could not be read. */
	truncated?: "budget" | "depth" | "missing";
}

/** What an evaluator can read: the host (the API) supplies it. */
export interface EvaluateContext {
	/** Reads one more thing the evaluator needs (a doc's markdown, a repo's PR list), by the host's own names. */
	readonly host: unknown;
}

export interface CollectOptions {
	/** Characters of text over the whole bundle. */
	budget?: number;
	depth?: number;
}

export const DEFAULT_BUDGET = 60_000;
export const DEFAULT_DEPTH = 3;

/**
 * The bundle of `root`: its own leaf, then what it references, each entity once (a cycle is cut where it closes),
 * as far as `depth` and `budget` allow. A kind without an evaluator, or one that throws, is `missing`.
 */
export async function collect(root: EntityRef, context: EvaluateContext, options: CollectOptions = {}): Promise<ContextBundle> {
	let left = options.budget ?? DEFAULT_BUDGET;
	const maxDepth = options.depth ?? DEFAULT_DEPTH;
	const seen = new Set<string>();
	const visit = async (ref: EntityRef, depth: number): Promise<ContextBundle> => {
		const key = entityKey(ref);
		const empty = (truncated: ContextBundle["truncated"]): ContextBundle => ({ ref, title: ref.label ?? ref.id, summary: "", text: "", files: [], children: [], truncated });
		seen.add(key);
		const kind = entityKindOf(ref.kind);
		if (!kind?.evaluate) return empty("missing");
		let leaf: ContextLeaf;
		try {
			leaf = await kind.evaluate(ref, context);
		} catch {
			return empty("missing");
		}
		let text = leaf.text;
		let truncated: ContextBundle["truncated"];
		if (text.length > left) {
			text = text.slice(0, Math.max(0, left));
			truncated = "budget";
		}
		left -= text.length;
		const bundle: ContextBundle = { ref, title: leaf.title, summary: leaf.summary, text, files: leaf.files, children: [], ...(truncated ? { truncated } : {}) };
		for (const child of leaf.refs) {
			const childKey = entityKey(child);
			if (seen.has(childKey)) continue;
			if (depth >= maxDepth) {
				seen.add(childKey);
				bundle.children.push({ ref: child, title: child.label ?? child.id, summary: "", text: "", files: [], children: [], truncated: "depth" });
				continue;
			}
			if (left <= 0) {
				seen.add(childKey);
				bundle.children.push({ ref: child, title: child.label ?? child.id, summary: "", text: "", files: [], children: [], truncated: "budget" });
				continue;
			}
			bundle.children.push(await visit(child, depth + 1));
		}
		return bundle;
	};
	return visit(root, 0);
}

/** Every file of a bundle and its children, once each. */
export function bundleFiles(bundle: ContextBundle): ContextFile[] {
	const out = new Map<string, ContextFile>();
	const walk = (b: ContextBundle) => {
		for (const file of b.files) out.set(`${file.root}:${file.ref ?? ""}:${file.path}`, file);
		for (const child of b.children) walk(child);
	};
	walk(bundle);
	return [...out.values()];
}

/** The bundle as the text the agent reads: one heading per entity, children indented one level deeper. */
export function bundleText(bundle: ContextBundle, level = 2): string {
	const kind = entityKindOf(bundle.ref.kind)?.label ?? bundle.ref.kind;
	const head = `${"#".repeat(Math.min(level, 6))} ${kind}: ${bundle.title}`;
	const parts = [head, bundle.summary, bundle.text, bundle.truncated ? `(${bundle.truncated === "missing" ? "could not be read" : "shortened"})` : ""].filter(Boolean);
	return [parts.join("\n"), ...bundle.children.map((child) => bundleText(child, level + 1))].join("\n\n");
}
