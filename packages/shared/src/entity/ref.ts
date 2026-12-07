/**
 * One reference shape for every object of the workspace. A doc, a prototype, a project, a file, a repository, a
 * branch and a pull request are all an `EntityRef`; pins, composer chips, drag items, chat context and doc
 * references are serialisations of it (`adapters.ts`). A reference is live: it names the object (and, in a
 * repository, the ref it is read at) and is resolved when it is read, never copied.
 */

/** The kinds of the registry (`kinds.ts`). Open for new kinds: a string that is not here is `unknown`. */
export const ENTITY_KINDS = ["doc", "prototype", "project", "research", "canvas", "block", "file", "repo", "repo-branch", "repo-pr", "repo-issue", "repo-commit", "chat", "monitor", "stat", "action", "goal", "url", "file-lines", "upload", "branch", "commit", "message", "task", "cycle", "calendar-entry", "conversation", "conversation-message", "person", "date"] as const;
export type EntityKind = (typeof ENTITY_KINDS)[number];
/** The core's kinds kept only in the entity store (`registerStoreKind`): no table, no descriptor of their own. */
export const CORE_STORE_KINDS = ["chart", "folder"] as const;
/** A mod's kind: `<mod>.<name>`. */
export const MOD_KIND_PATTERN = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/;

/**
 * `branch` and `commit` are the plain names of `repo-branch` and `repo-commit`, which stored pins, drag items and
 * context already carry. Both spellings are one thing: one key, one kind's parts.
 */
const KIND_ALIASES: Partial<Record<EntityKind, EntityKind>> = { branch: "repo-branch", commit: "repo-commit" };
export const canonicalKind = (kind: EntityKind): EntityKind => KIND_ALIASES[kind] ?? kind;

export interface EntityScope {
	sheetId?: string | null;
	containerId?: string | null;
	repoId?: string;
}

import type { ConversationRange } from "./conversation-range.ts";

/** A repository, and what in it: a ref (branch, pull request, commit), a path and lines. */
export interface EntityRepo {
	repoId: string;
	ref?: { type: "branch" | "pr" | "commit" | "issue"; name: string; number?: number };
	path?: string;
	lines?: { from: number; to?: number };
}

export interface EntityRef {
	kind: EntityKind;
	/** The object's id; a file's path (an upload's too; `file-lines` keeps its lines in `repo.lines`); a url's address; a message's `<chatId>#<seq>`. */
	id: string;
	label?: string;
	scope?: EntityScope;
	repo?: EntityRepo;
	/** A content hash, or a branch's sha: only for "changed since" hints, never for resolving. */
	version?: string;
	/** A block's own type (`note`, `image`). */
	blockType?: string;
	/** Where it opens in the app, as an absolute address: what a drop elsewhere keeps as a link. */
	href?: string;
	/** What of it is meant, when not all of it: a doc's section headings, a prototype's screen ids. */
	parts?: string[];
	/** A conversation's messages that are meant (`conversation-range.ts`); left out, its recent ones. */
	range?: ConversationRange;
}

/** One key per thing: two refs with the same key are the same reference. */
export function entityKey(ref: Pick<EntityRef, "kind" | "id" | "repo">): string {
	const repo = ref.repo;
	const at = repo ? `@${repo.repoId}${repo.ref ? `:${repo.ref.type}:${repo.ref.number ?? repo.ref.name}` : ""}` : "";
	return `${canonicalKind(ref.kind)}:${ref.id}${at}`;
}

/** The repository a ref is in or is, if any. */
export const repoIdOf = (ref: EntityRef): string | undefined => ref.repo?.repoId ?? ref.scope?.repoId ?? (ref.kind === "repo" ? ref.id : undefined);

/** `repo` / `repo@branch` / `repo#12`, as a short label. */
export function repoRefLabel(repoName: string, ref: EntityRepo["ref"]): string {
	if (!ref) return repoName;
	return ref.type === "pr" || ref.type === "issue" ? `${repoName}#${ref.number ?? ref.name}` : `${repoName}@${ref.name}`;
}

/** The repository part `entityKey` appends: `@<repoId>` and, when read at one, `:<type>:<name or number>`. */
const KEY_REPO = /@([a-z]{2,8}_[A-Za-z0-9]+)(?::(branch|pr|commit|issue):(.+))?$/;

/**
 * The ref an entity key names, as far as the key says (`entityKey` keeps the kind, the id and the repository; not
 * a block's sheet or a file's lines). Null for a key of no known kind.
 */
export function refOfEntityKey(key: string): EntityRef | null {
	const colon = key.indexOf(":");
	if (colon <= 0) return null;
	const kind = key.slice(0, colon) as EntityKind;
	// A mod's kind (`jira.issue`) is a kind too: the registry knows it once the mod is on. So are the core's store kinds.
	if (!(ENTITY_KINDS as readonly string[]).includes(kind) && !(CORE_STORE_KINDS as readonly string[]).includes(kind) && !/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/.test(kind)) return null;
	let id = key.slice(colon + 1);
	const at = KEY_REPO.exec(id);
	let repo: EntityRepo | undefined;
	if (at) {
		id = id.slice(0, at.index);
		const [, repoId, type, name] = at;
		repo = { repoId: repoId! };
		if (type && name) repo.ref = { type: type as NonNullable<EntityRepo["ref"]>["type"], name, ...((type === "pr" || type === "issue") && /^\d+$/.test(name) ? { number: Number(name) } : {}) };
		// A file in a repository keeps its path after `<repoId>:` in its id.
		if ((kind === "file" || kind === "file-lines") && id.startsWith(`${repoId}:`)) repo.path = id.slice(repoId!.length + 1);
	}
	return id ? { kind, id, ...(repo ? { repo } : {}) } : null;
}
