/**
 * The old shapes (a pin, a composer chip, a drag item, a chat context reference, a doc reference) as an
 * `EntityRef` and back. Old stored values keep loading through these.
 */
import type { Reference } from "../doc/schema.ts";
import { ENTITY_KINDS, type EntityKind, type EntityRef } from "./ref.ts";

const KINDS = new Set<string>(ENTITY_KINDS);
export const isEntityKind = (value: unknown): value is EntityKind => typeof value === "string" && KINDS.has(value);

/** What a pin, a `WorkRef` and a legacy drag payload have in common. */
export interface FlatRef {
	kind: string;
	id: string;
	label?: string;
	/** The document a block or prototype is in; null for the workspace's own. */
	sheetId?: string | null;
	/** A block's type: `note`, `repo`, `image`. */
	blockType?: string;
	/** The repository a repo or code block, or a repository, stands for. */
	repoId?: string;
	/** A workspace file's path, or a file's path in `repoId`. */
	path?: string;
	/** A branch, pull request or commit of `repoId`: a moving reference, resolved when it is read. */
	ref?: { type: "branch" | "pr" | "commit"; name: string; number?: number };
}

export function entityOfFlat(flat: FlatRef): EntityRef | null {
	let kind: string = flat.kind;
	// A ref in a repository is its own kind; a repo with a ref is a branch or pull request.
	if (kind === "repo" && flat.ref) kind = flat.ref.type === "pr" ? "repo-pr" : flat.ref.type === "commit" ? "repo-commit" : "repo-branch";
	if (!isEntityKind(kind)) return null;
	const repoId = flat.repoId ?? (flat.kind === "repo" ? flat.id : undefined);
	const out: EntityRef = { kind, id: kind === "file" && flat.path ? flat.path : flat.id };
	if (flat.label !== undefined) out.label = flat.label;
	if (flat.sheetId !== undefined) out.scope = { sheetId: flat.sheetId };
	if (flat.blockType) out.blockType = flat.blockType;
	if (repoId && (flat.ref || flat.path || kind === "repo" || kind.startsWith("repo-") || kind === "file")) {
		out.repo = { repoId, ...(flat.ref ? { ref: flat.ref } : {}), ...(flat.path && kind === "file" ? { path: flat.path } : {}) };
		// A workspace file has no repository: only a file that came with one is a repo file.
		if (kind === "file" && !flat.repoId) delete out.repo;
	}
	return out;
}

/** The flat shape of an entity: what a pin, a chip and a legacy drag carry. A branch is a `repo` with a `ref`. */
export function flatOfEntity(ref: EntityRef): FlatRef {
	const repoKind = ref.kind === "repo-branch" || ref.kind === "repo-pr" || ref.kind === "repo-commit";
	const flat: FlatRef = { kind: repoKind ? "repo" : ref.kind, id: repoKind ? (ref.repo?.repoId ?? ref.id) : ref.id };
	if (ref.label !== undefined) flat.label = ref.label;
	if (ref.scope?.sheetId !== undefined) flat.sheetId = ref.scope.sheetId;
	if (ref.blockType) flat.blockType = ref.blockType;
	if (ref.repo) {
		flat.repoId = ref.repo.repoId;
		if (ref.repo.ref) flat.ref = ref.repo.ref;
		if (ref.repo.path) flat.path = ref.repo.path;
	}
	if (ref.kind === "file" && !ref.repo) flat.path = ref.id;
	return flat;
}

/**
 * The doc reference of an entity: what is written into a doc as `[[kind:target]](label)`. `slugOf` turns a
 * repository id into the directory name references use. Null for an entity a doc cannot point at.
 */
export function referenceOfEntity(ref: EntityRef, slugOf: (repoId: string) => string | undefined = (id) => id): Reference | null {
	const title = ref.label ?? ref.id;
	switch (ref.kind) {
		case "doc":
		case "project":
		case "prototype":
		case "canvas":
		case "research":
			return { kind: ref.kind, target: ref.id, title };
		case "block":
			return { kind: "block", target: ref.id, title };
		case "file": {
			if (ref.repo?.path) {
				const slug = slugOf(ref.repo.repoId);
				if (!slug) return null;
				const refName = ref.repo.ref?.name;
				const lines = ref.repo.lines ? `#L${ref.repo.lines.from}${ref.repo.lines.to ? `-${ref.repo.lines.to}` : ""}` : "";
				return { kind: "code", target: `${slug}/${ref.repo.path}${refName ? `::${refName}` : ""}${lines}`, title };
			}
			return { kind: /\.(png|jpe?g|gif|webp|svg|avif)$/i.test(ref.id) ? "image" : "file", target: ref.id, title };
		}
		case "repo": {
			const slug = slugOf(ref.repo?.repoId ?? ref.id);
			return slug ? { kind: "repo", target: slug, title } : null;
		}
		case "repo-branch": {
			const slug = ref.repo && slugOf(ref.repo.repoId);
			return slug && ref.repo?.ref ? { kind: "branch", target: `${slug}::${ref.repo.ref.name}`, title } : null;
		}
		case "repo-pr": {
			const slug = ref.repo && slugOf(ref.repo.repoId);
			const number = ref.repo?.ref?.number;
			return slug && number ? { kind: "pr", target: `${slug}::${number}`, title } : null;
		}
		case "url":
			return { kind: "link", target: ref.id, title };
		default:
			return null;
	}
}
