/**
 * What a note's or a doc's Markdown depends on: every reference in it (`[[kind:target]](label)`, as a card, a chip
 * or a block of a Cards group) and every attachment line (`![…](uploads/…)`, `[…](uploads/…)`), as things. A
 * doc's dependencies are what its text points at, of any kind, read the way the editor reads it.
 */
import type { Node as PmNode } from "@tiptap/pm/model";
import { markdownToNode } from "../doc/markdown.ts";
import { parseCodeTarget, type Reference } from "../doc/schema.ts";
import { entityKey, type EntityRef } from "./ref.ts";

export interface ReferenceScope {
	/** The document the text is kept in: a block or doc it names is of the same one (null: the workspace's own). */
	sheetId?: string | null;
	/** A repository's id from its directory name, which references write. */
	repoIdOfSlug?: (slug: string) => string | undefined;
}

/** The thing a reference points at. A repository is named by the directory name the reference holds. */
export function entityOfReference(ref: Reference, scope: ReferenceScope = {}): EntityRef | null {
	const label = ref.title || undefined;
	const withLabel = <T extends EntityRef>(entity: T): T => (label ? { ...entity, label } : entity);
	const here = scope.sheetId !== undefined ? { scope: { sheetId: scope.sheetId } } : {};
	const repoOf = (slug: string) => scope.repoIdOfSlug?.(slug) ?? slug;
	switch (ref.kind) {
		case "doc":
			return withLabel({ kind: "doc", id: ref.target, ...here });
		case "project":
		case "canvas":
		case "research":
		case "task":
		case "cycle":
		case "calendar-entry":
		case "conversation":
		case "conversation-message":
		case "person":
		case "date":
			return withLabel({ kind: ref.kind, id: ref.target });
		case "prototype":
		case "block":
			return withLabel({ kind: "block", id: ref.target, ...(ref.kind === "prototype" ? { blockType: "prototype" } : {}), ...here });
		case "image":
		case "file":
			return withLabel({ kind: "file", id: ref.target });
		case "link":
			return withLabel({ kind: "url", id: ref.target });
		case "repo": {
			const repoId = repoOf(ref.target);
			return withLabel({ kind: "repo", id: repoId, repo: { repoId } });
		}
		case "code": {
			const code = parseCodeTarget(ref.target);
			if (!code) return null;
			const repoId = repoOf(code.repo);
			return withLabel({ kind: "file", id: `${repoId}:${code.path}`, repo: { repoId, path: code.path, ...(code.ref ? { ref: { type: "branch" as const, name: code.ref } } : {}), ...(code.from ? { lines: { from: code.from, ...(code.to ? { to: code.to } : {}) } } : {}) } });
		}
		case "branch":
		case "issue":
		case "pr": {
			const at = ref.target.indexOf("::");
			const repoId = repoOf(ref.target.slice(0, at));
			const rest = ref.target.slice(at + 2);
			if (ref.kind === "issue") return withLabel({ kind: "repo-issue", id: `${repoId}#${rest}`, repo: { repoId, ref: { type: "issue", name: rest, number: Number(rest) } } });
			return ref.kind === "pr" ? withLabel({ kind: "repo-pr", id: `${repoId}#${rest}`, repo: { repoId, ref: { type: "pr", name: rest, number: Number(rest) } } }) : withLabel({ kind: "repo-branch", id: `${repoId}@${rest}`, repo: { repoId, ref: { type: "branch", name: rest } } });
		}
		default:
			return null;
	}
}

/** Every thing a piece of Markdown references or attaches, each once, in the order written. */
export function referencesOfMarkdown(markdown: string, scope: ReferenceScope = {}): EntityRef[] {
	if (!markdown.includes("[")) return [];
	let root: PmNode;
	try {
		root = markdownToNode(markdown);
	} catch {
		return [];
	}
	const out = new Map<string, EntityRef>();
	root.descendants((node) => {
		const name = node.type.name;
		if (name === "reference" || name === "mention") {
			const entity = entityOfReference(node.attrs as Reference, scope);
			if (entity) out.set(entityKey(entity), entity);
		} else if ((name === "noteImage" || name === "noteFile") && typeof node.attrs.path === "string" && node.attrs.path) {
			const entity: EntityRef = { kind: "file", id: node.attrs.path, ...(node.attrs.title ? { label: String(node.attrs.title) } : {}) };
			out.set(entityKey(entity), entity);
		}
		return true;
	});
	return [...out.values()];
}

/**
 * The passages a message quotes from docs: a `> quote` block followed by a reference to the doc it came from (what
 * "Quote in chat" writes). Each doc's entity key with the quote, folded to one line, so the link can say which passage
 * of the doc is being discussed.
 */
export function quotedPassagesOf(markdown: string): Map<string, string> {
	const out = new Map<string, string>();
	if (!markdown.includes(">")) return out;
	const pattern = /((?:^[ \t]*>.*(?:\n|$))+)\s*(\[\[doc:[^\]\n]+\]\]\([^)\n]*\))/gm;
	for (const match of markdown.matchAll(pattern)) {
		const quote = match[1]!
			.split("\n")
			.map((line) => line.replace(/^[ \t]*>\s?/, ""))
			.join(" ")
			.replace(/\s+/g, " ")
			.trim();
		const ref = referencesOfMarkdown(match[2]!)[0];
		if (quote && ref && !out.has(entityKey(ref))) out.set(entityKey(ref), quote.slice(0, 300));
	}
	return out;
}
