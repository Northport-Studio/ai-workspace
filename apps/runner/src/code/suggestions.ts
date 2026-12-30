/**
 * Inline suggestions on a worktree's files (plan A19): an agent (or a person) proposes to replace some lines of a file
 * with others; someone accepts (the lines are rewritten, through the jail) or rejects it. They are kept per checkout in
 * the project home's runtime folder (`.yard/runtime/code-suggestions/<container>--<repo>.json`; `.yard/run/…` on
 * layout v1), read and written with `fs/safe.ts` only: never followed through a link the box could plant.
 *
 * A suggestion stays `open` until decided. Accepting one whose lines no longer read `before` marks it `stale` and is
 * refused with `suggestion_stale`. The list answers the open ones, then those decided in the last day.
 */
import { randomUUID } from "node:crypto";
import type { CodeSuggestion, CodeSuggestionAuthor, CodeSuggestionBody } from "@yard/shared/contract";
import { CodeSuggestion as CodeSuggestionSchema } from "@yard/shared/contract";
import { z } from "zod";
import { assertEntryUnderRoot } from "../fs/jail.ts";
import { layoutVersion, RUNTIME_DIR } from "../fs/layout.ts";
import { readFile, writeFile } from "../fs/ops.ts";
import type { Owner } from "../fs/ops.ts";
import { safeReadText, safeWrite } from "../fs/safe.ts";
import { isRepoPath } from "../git/blobs.ts";
import { withLock } from "../git/ops-util.ts";
import { RpcError } from "../rpc.ts";

/** The most kept per checkout: past it, the oldest decided ones go first, then the oldest open ones. */
export const SUGGESTIONS_MAX = 500;
const DECIDED_SHOWN_MS = 24 * 60 * 60 * 1000;
const FILE_MAX = 5 * 1024 * 1024;

export interface SuggestionStore {
	/** The project home: where the store file is. */
	home: string;
	container: string;
	repo: string;
	/** The checkout: where the files are. */
	root: string;
	owner: Owner;
	/** Hands a file the runner wrote over to the workspace user. */
	chown?: (abs: string) => void;
	now?: () => Date;
}

const Stored = z.object({ v: z.literal(1), suggestions: z.array(CodeSuggestionSchema.extend({ decidedAt: z.string().nullable().default(null) })) });
type StoredSuggestion = z.infer<typeof Stored>["suggestions"][number];

const storePath = (store: Pick<SuggestionStore, "home" | "container" | "repo">) => `${layoutVersion(store.home) === 2 ? RUNTIME_DIR : ".yard/run"}/code-suggestions/${store.container}--${store.repo}.json`;

function load(store: SuggestionStore): StoredSuggestion[] {
	const text = safeReadText(store.home, storePath(store));
	if (!text) return [];
	try {
		return Stored.parse(JSON.parse(text)).suggestions;
	} catch {
		// Broken (or written by something else): start over rather than fail every call.
		return [];
	}
}

function save(store: SuggestionStore, suggestions: StoredSuggestion[]): void {
	const abs = safeWrite(store.home, storePath(store), `${JSON.stringify({ v: 1, suggestions })}\n`, 0o644);
	store.chown?.(abs);
}

const publicOf = ({ decidedAt: _decided, ...s }: StoredSuggestion): CodeSuggestion => s;

function checkPath(root: string, path: string): void {
	if (!isRepoPath(path) || path === ".git" || path.startsWith(".git/")) throw new RpcError("invalid_path", "invalid path");
	assertEntryUnderRoot(root, path);
}

/** A text file's lines, and the line ending it uses. */
function linesOf(root: string, path: string): { lines: string[]; eol: "\n" | "\r\n" } {
	const file = readFile(root, path, FILE_MAX);
	if (file.encoding !== "utf8" || file.truncated) throw new RpcError("not_text", "Suggestions are made on text files.");
	const eol = file.content.includes("\r\n") ? "\r\n" : "\n";
	return { lines: file.content.split(eol), eol };
}

const replaced = (lines: readonly string[], start: number, end: number) => lines.slice(start - 1, end).join("\n");
const fits = (lines: readonly string[], s: { startLine: number; endLine: number; before: string }) =>
	s.endLine <= lines.length && s.startLine <= lines.length + 1 && (s.endLine < s.startLine ? s.before === "" : replaced(lines, s.startLine, s.endLine) === s.before.replace(/\r\n/g, "\n"));

export function listSuggestions(store: SuggestionStore, path?: string): CodeSuggestion[] {
	const now = (store.now?.() ?? new Date()).getTime();
	const all = load(store).filter((s) => !path || s.path === path);
	const open = all.filter((s) => s.status === "open").sort((a, b) => a.path.localeCompare(b.path) || a.startLine - b.startLine);
	const decided = all.filter((s) => s.status !== "open" && s.decidedAt && now - Date.parse(s.decidedAt) < DECIDED_SHOWN_MS).sort((a, b) => (b.decidedAt ?? "").localeCompare(a.decidedAt ?? ""));
	return [...open, ...decided].map(publicOf);
}

export function addSuggestion(store: SuggestionStore, body: CodeSuggestionBody, author: CodeSuggestionAuthor): Promise<CodeSuggestion> {
	checkPath(store.root, body.path);
	return withLock(`suggestions:${store.home}:${storePath(store)}`, async () => {
		const { lines } = linesOf(store.root, body.path);
		if (!fits(lines, body)) throw new RpcError("invalid_suggestion", `Lines ${body.startLine}–${body.endLine} of ${body.path} do not read what the suggestion replaces.`);
		const suggestion: StoredSuggestion = {
			id: `sug_${randomUUID().replace(/-/g, "")}`,
			path: body.path,
			startLine: body.startLine,
			endLine: body.endLine,
			before: body.before,
			after: body.after,
			note: body.note ?? "",
			author,
			runId: body.runId ?? null,
			status: "open",
			createdAt: (store.now?.() ?? new Date()).toISOString(),
			decidedAt: null,
		};
		let all = [...load(store), suggestion];
		if (all.length > SUGGESTIONS_MAX) {
			const decided = all.filter((s) => s.status !== "open");
			const drop = new Set(
				[...decided, ...all.filter((s) => s.status === "open")]
					.slice(0, all.length - SUGGESTIONS_MAX)
					.map((s) => s.id),
			);
			all = all.filter((s) => !drop.has(s.id));
		}
		save(store, all);
		return publicOf(suggestion);
	});
}

/**
 * Accepts or rejects an open suggestion. `onWritten` is told the path when accepting rewrote the file. A suggestion
 * already decided is answered as it is when rejected again, refused (`suggestion_decided`) when accepted.
 */
export function decideSuggestion(store: SuggestionStore, id: string, decision: "accept" | "reject", onWritten?: (path: string) => void): Promise<CodeSuggestion> {
	return withLock(`suggestions:${store.home}:${storePath(store)}`, async () => {
		const all = load(store);
		const found = all.find((s) => s.id === id);
		if (!found) throw new RpcError("not_found", "No such suggestion.");
		const at = (store.now?.() ?? new Date()).toISOString();
		if (found.status !== "open") {
			if (decision === "reject" && found.status === "rejected") return publicOf(found);
			throw new RpcError("suggestion_decided", `This suggestion was already ${found.status}.`);
		}
		if (decision === "reject") {
			found.status = "rejected";
			found.decidedAt = at;
			save(store, all);
			return publicOf(found);
		}
		checkPath(store.root, found.path);
		const { lines, eol } = (() => {
			try {
				return linesOf(store.root, found.path);
			} catch {
				return { lines: null, eol: "\n" as const };
			}
		})();
		if (!lines || !fits(lines, found)) {
			found.status = "stale";
			found.decidedAt = at;
			save(store, all);
			throw new RpcError("suggestion_stale", `${found.path} has changed since: lines ${found.startLine}–${found.endLine} no longer read what the suggestion replaces.`);
		}
		const after = found.after === "" ? [] : found.after.replace(/\r\n/g, "\n").split("\n");
		const next = [...lines.slice(0, found.startLine - 1), ...after, ...lines.slice(Math.max(found.endLine, found.startLine - 1))];
		writeFile(store.root, found.path, next.join(eol), "utf8", store.owner);
		onWritten?.(found.path);
		found.status = "accepted";
		found.decidedAt = at;
		// The others open on the same file: those below move with the lines; one that overlapped no longer fits and is
		// marked stale now, not on its accept.
		const delta = after.length - (found.endLine - found.startLine + 1);
		for (const other of all) {
			if (other.status !== "open" || other.path !== found.path) continue;
			if (other.startLine > found.endLine) {
				other.startLine += delta;
				other.endLine += delta;
			}
			if (other.startLine < 1 || !fits(next, other)) {
				other.status = "stale";
				other.decidedAt = at;
			}
		}
		save(store, all);
		return publicOf(found);
	});
}
