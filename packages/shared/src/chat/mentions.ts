/**
 * What a chat message names besides its words: the `@file` and `@Person` tokens in its text, and the things it was
 * sent with (its context and attached files), as chips grouped by kind. Pure: the web app draws what this returns.
 */
import type { ChatContextRef } from "../contract/agent.ts";
import { canonicalKind, ENTITY_KINDS, entityKey, type EntityKind, type EntityRef } from "../entity/ref.ts";

/** A person `@Name` may name: someone of the room. */
export interface MentionPerson {
	id: string;
	name: string;
}

/** A piece of a message's text: words as written, or a mention to draw as a chip. */
export type MentionSegment =
	| { kind: "text"; text: string }
	/** `path` is the file as the message has it (an attachment's full path when it was attached); `text` is the token as typed. */
	| { kind: "file"; text: string; path: string; name: string }
	| { kind: "person"; text: string; id: string; name: string };

export interface MentionKnown {
	/** Paths a `@token` may name: the message's attachments (full paths under the home) and files the chat knows. */
	files?: readonly string[];
	people?: readonly MentionPerson[];
}

/** A file's name as people know it: an upload's random prefix (`jknh2wdf-notes.txt`) left out. */
export function mentionFileName(path: string): string {
	const name = path.slice(path.lastIndexOf("/") + 1) || path;
	return /(^|\/)(\.yard\/attachments|uploads)\//.test(path) ? name.replace(/^[a-z0-9]{8}-(?=.)/, "") : name;
}

/** Every way a path may be written after `@`: itself, each tail of it that starts after a `/`, and an upload's shown name. */
function tailsOf(path: string): string[] {
	const out = [path];
	// An upload is named by the name people see, without its random prefix.
	const shown = mentionFileName(path);
	if (!path.endsWith(`/${shown}`) && shown !== path) out.push(shown);
	for (let i = path.indexOf("/"); i >= 0; i = path.indexOf("/", i + 1)) if (i + 1 < path.length) out.push(path.slice(i + 1));
	return out;
}

/** The end of a mention: the end of the text, whitespace, or punctuation then one of those. */
function endsAt(text: string, at: number): boolean {
	if (at >= text.length) return true;
	const rest = text.slice(at);
	return /^\s/.test(rest) || /^[.,;:!?)\]}'"]+(\s|$)/.test(rest);
}

interface Candidate {
	/** What follows the `@`, as typed. */
	written: string;
	segment: Exclude<MentionSegment, { kind: "text" }>;
}

/**
 * The text of a user message cut into words and mentions. A `@token` is a mention only when it starts the text or
 * follows whitespace (or an opening bracket), and names a known file or person; anything else (an email address, an
 * unknown `@word`) stays text. The longest match wins: `@Ann Lee` over `@Ann`, `@src/a b.ts` over `@src/a`.
 */
export function mentionSegments(text: string, known: MentionKnown = {}): MentionSegment[] {
	const files = [...new Set(known.files ?? [])];
	const people = known.people ?? [];
	if (!text.includes("@") || (!files.length && !people.length)) return text ? [{ kind: "text", text }] : [];

	const fileCandidates: Candidate[] = files.flatMap((path) => tailsOf(path).map((written) => ({ written, segment: { kind: "file" as const, text: `@${written}`, path, name: mentionFileName(path) } })));
	const personCandidates: Candidate[] = people.filter((p) => p.name.trim()).map((p) => ({ written: p.name.trim(), segment: { kind: "person" as const, text: `@${p.name.trim()}`, id: p.id, name: p.name.trim() } }));

	const out: MentionSegment[] = [];
	let plain = "";
	let i = 0;
	while (i < text.length) {
		const at = text.indexOf("@", i);
		if (at < 0) break;
		const before = at > 0 ? text[at - 1]! : "";
		const found = at === 0 || /[\s([{]/.test(before) ? longestAt(text, at + 1, fileCandidates, personCandidates) : null;
		if (!found) {
			plain += text.slice(i, at + 1);
			i = at + 1;
			continue;
		}
		plain += text.slice(i, at);
		if (plain) out.push({ kind: "text", text: plain });
		plain = "";
		const written = text.slice(at + 1, at + 1 + found.written.length);
		out.push({ ...found.segment, text: `@${written}` });
		i = at + 1 + found.written.length;
	}
	plain += text.slice(i);
	if (plain) out.push({ kind: "text", text: plain });
	return out;
}

function longestAt(text: string, from: number, files: Candidate[], people: Candidate[]): Candidate | null {
	let best: Candidate | null = null;
	for (const candidate of files) {
		if (best && candidate.written.length <= best.written.length) continue;
		if (text.startsWith(candidate.written, from) && endsAt(text, from + candidate.written.length)) best = candidate;
	}
	const lower = text.toLowerCase();
	for (const candidate of people) {
		if (best && candidate.written.length <= best.written.length) continue;
		if (lower.startsWith(candidate.written.toLowerCase(), from) && endsAt(text, from + candidate.written.length)) best = candidate;
	}
	return best;
}

// ── The chip row under a message ────────────────────────────────────

export type MentionGroupId = "docs" | "blocks" | "repos" | "monitors" | "files";

/** The groups in the order the row shows them, with what each is called. */
export const MENTION_GROUPS: readonly { id: MentionGroupId; label: string }[] = [
	{ id: "docs", label: "Docs" },
	{ id: "blocks", label: "Blocks" },
	{ id: "repos", label: "Repositories" },
	{ id: "monitors", label: "Monitors" },
	{ id: "files", label: "Files" },
];

/** Which group a kind goes in; a kind not listed is a thing of the canvas (a block, a prototype, a project). */
const GROUP_OF_KIND: Partial<Record<EntityKind, MentionGroupId>> = {
	doc: "docs",
	repo: "repos",
	"repo-branch": "repos",
	"repo-pr": "repos",
	"repo-commit": "repos",
	monitor: "monitors",
	file: "files",
	"file-lines": "files",
	upload: "files",
};

/** The type a monitor of the workspace (not a block) is sent as. */
const MONITOR_TYPES = new Set(["flow", "cron", "environment", "insight"]);
const KINDS = new Set<string>(ENTITY_KINDS);

/** A context entry of a message (`ChatContextRef`) as the reference it stands for. */
export function refOfContext(ref: ChatContextRef): EntityRef {
	const scope = ref.sheetId !== undefined ? { scope: { sheetId: ref.sheetId } } : {};
	if (ref.id.startsWith("blk_")) return { kind: "block", id: ref.id, label: ref.title, blockType: ref.type, ...scope };
	if (MONITOR_TYPES.has(ref.type)) return { kind: "monitor", id: ref.id, label: ref.title, blockType: ref.type };
	// A file is named as people know it, not by its path.
	if (ref.type === "file" || ref.type === "upload") return { kind: ref.type, id: ref.id, label: mentionFileName(ref.title || ref.id), ...scope };
	if (KINDS.has(ref.type)) return { kind: ref.type as EntityKind, id: ref.id, label: ref.title, ...scope };
	return { kind: "block", id: ref.id, label: ref.title, blockType: ref.type, ...scope };
}

/** A file attached to a message, as a reference. */
export const refOfFile = (path: string): EntityRef => ({ kind: "file", id: path, label: mentionFileName(path) });

export interface MentionItem {
	key: string;
	ref: EntityRef;
	label: string;
}

export interface MentionGroup {
	id: MentionGroupId;
	label: string;
	items: MentionItem[];
}

export interface GroupOptions {
	/** Entity keys not to list: the doc a doc's chat is about, files already drawn in the text. */
	skip?: Iterable<string>;
}

/**
 * The things a message was sent with, as chips grouped by kind in the order of `MENTION_GROUPS`. One thing given
 * twice (in the context and as a file) is listed once; empty groups are left out.
 */
export function groupMentions(context: readonly ChatContextRef[], attachments: readonly string[], options: GroupOptions = {}): MentionGroup[] {
	const seen = new Set<string>(options.skip ?? []);
	const byGroup = new Map<MentionGroupId, MentionItem[]>();
	const add = (ref: EntityRef) => {
		const key = entityKey(ref);
		if (seen.has(key)) return;
		seen.add(key);
		const group = GROUP_OF_KIND[canonicalKind(ref.kind)] ?? "blocks";
		const list = byGroup.get(group) ?? [];
		list.push({ key, ref, label: ref.label ?? ref.id });
		byGroup.set(group, list);
	};
	for (const ref of context) add(refOfContext(ref));
	for (const path of attachments) add(refOfFile(path));
	return MENTION_GROUPS.flatMap((group) => {
		const items = byGroup.get(group.id);
		return items?.length ? [{ ...group, items }] : [];
	});
}

/** The entity key of an attached file, for `skip`. */
export const fileMentionKey = (path: string): string => entityKey(refOfFile(path));
