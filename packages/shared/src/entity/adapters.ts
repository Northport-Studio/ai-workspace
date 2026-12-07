/**
 * The old shapes (a pin, a composer chip, a drag item, a chat context reference, a doc reference) as an
 * `EntityRef` and back. Old stored values keep loading through these.
 */
import type { Reference } from "../doc/schema.ts";
import { registeredEntityKinds } from "./kinds.ts";
import type { ConversationRange } from "./conversation-range.ts";
import { canonicalKind, ENTITY_KINDS, refOfEntityKey, type EntityKind, type EntityRef } from "./ref.ts";

const KINDS = new Set<string>(ENTITY_KINDS);
/** One of the listed kinds, or one registered since: a kind added to the registry loads like the rest. */
export const isEntityKind = (value: unknown): value is EntityKind => typeof value === "string" && (KINDS.has(value) || registeredEntityKinds().includes(value as EntityKind));
/** The kinds whose id is a path, as a `file`'s is. */
const FILE_KINDS = new Set<string>(["file", "file-lines", "upload"]);
/** The kinds that are a repository at a ref. */
const REPO_REF_KINDS = new Set<string>(["repo-branch", "repo-pr", "repo-issue", "repo-commit"]);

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
	ref?: { type: "branch" | "pr" | "commit" | "issue"; name: string; number?: number };
	/** A conversation's messages that are meant. */
	range?: ConversationRange;
}

export function entityOfFlat(flat: FlatRef): EntityRef | null {
	// Anything in the entity store (a task, a chart, a mod's `jira.issue`) by its key: `<kind>:<id>`.
	if (flat.kind === "entity") {
		const stored = refOfEntityKey(flat.id);
		return stored ? { ...stored, ...(flat.label !== undefined ? { label: flat.label } : {}) } : null;
	}
	let given: string = flat.kind;
	// A ref in a repository is its own kind; a repo with a ref is a branch or pull request.
	if (given === "repo" && flat.ref) given = flat.ref.type === "pr" ? "repo-pr" : flat.ref.type === "issue" ? "repo-issue" : flat.ref.type === "commit" ? "repo-commit" : "repo-branch";
	if (!isEntityKind(given)) return null;
	const kind = canonicalKind(given);
	const isFile = FILE_KINDS.has(kind);
	const repoId = flat.repoId ?? (flat.kind === "repo" ? flat.id : undefined);
	const out: EntityRef = { kind, id: isFile && flat.path ? flat.path : flat.id };
	if (flat.label !== undefined) out.label = flat.label;
	if (flat.sheetId !== undefined) out.scope = { sheetId: flat.sheetId };
	if (flat.blockType) out.blockType = flat.blockType;
	if (flat.range && kind === "conversation") out.range = flat.range;
	if (repoId && (flat.ref || flat.path || kind === "repo" || kind.startsWith("repo-") || isFile)) {
		out.repo = { repoId, ...(flat.ref ? { ref: flat.ref } : {}), ...(flat.path && isFile ? { path: flat.path } : {}) };
		// A workspace file has no repository: only a file that came with one is a repo file.
		if (isFile && !flat.repoId) delete out.repo;
	}
	return out;
}

/** The flat shape of an entity: what a pin, a chip and a legacy drag carry. A branch is a `repo` with a `ref`. */
export function flatOfEntity(ref: EntityRef): FlatRef {
	const repoKind = REPO_REF_KINDS.has(canonicalKind(ref.kind));
	const flat: FlatRef = { kind: repoKind ? "repo" : ref.kind, id: repoKind ? (ref.repo?.repoId ?? ref.id) : ref.id };
	if (ref.label !== undefined) flat.label = ref.label;
	if (ref.scope?.sheetId !== undefined) flat.sheetId = ref.scope.sheetId;
	if (ref.blockType) flat.blockType = ref.blockType;
	if (ref.range) flat.range = ref.range;
	if (ref.repo) {
		flat.repoId = ref.repo.repoId;
		if (ref.repo.ref) flat.ref = ref.repo.ref;
		if (ref.repo.path) flat.path = ref.repo.path;
	}
	if (FILE_KINDS.has(ref.kind) && !ref.repo) flat.path = ref.id;
	return flat;
}

/**
 * The doc reference of an entity: what is written into a doc as `[[kind:target]](label)`. `slugOf` turns a
 * repository id into the directory name references use. Null for an entity a doc cannot point at.
 */
export function referenceOfEntity(ref: EntityRef, slugOf: (repoId: string) => string | undefined = (id) => id): Reference | null {
	const title = ref.label ?? ref.id;
	switch (canonicalKind(ref.kind)) {
		case "doc":
		case "project":
		case "prototype":
		case "canvas":
		case "research":
			return { kind: ref.kind as "doc" | "project" | "prototype" | "canvas" | "research", target: ref.id, title };
		case "block":
			return { kind: "block", target: ref.id, title };
		case "file":
		case "file-lines":
		case "upload": {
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
		case "repo-issue": {
			const slug = ref.repo && slugOf(ref.repo.repoId);
			const number = ref.repo?.ref?.number;
			return slug && number ? { kind: "issue", target: `${slug}::${number}`, title } : null;
		}
		case "url":
			return { kind: "link", target: ref.id, title };
		default:
			return null;
	}
}
