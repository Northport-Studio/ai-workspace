/**
 * Inline agent suggestions (plan A19): what an agent (or a person) proposed for a worktree's files, as lines to
 * replace, with Accept and Reject. One system per worktree root: `use(path)` follows the file on screen, `current` is
 * the suggestion the bar shows, ⌥] / ⌥[ walk the file's open ones. Accepting rewrites the file on the runner; the
 * editor reads it again through `accepted`.
 */
import type { CodeSuggestion } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { rootQuery, type CodeRoot } from "./roots.ts";

export interface SuggestionsIO {
	list(workspaceId: string, root: CodeRoot): Promise<CodeSuggestion[]>;
	decide(workspaceId: string, root: CodeRoot, id: string, verdict: "accept" | "reject"): Promise<CodeSuggestion>;
}

export const httpSuggestionsIO: SuggestionsIO = {
	list: async (ws, root) => (await unwrap(api.GET("/v1/workspaces/{ws}/code/suggestions", { params: { path: { ws }, query: rootQuery(root) } }))).suggestions,
	decide: (ws, root, id, verdict) =>
		verdict === "accept"
			? unwrap(api.POST("/v1/workspaces/{ws}/code/suggestions/{id}/accept", { params: { path: { ws, id }, query: rootQuery(root) } }))
			: unwrap(api.POST("/v1/workspaces/{ws}/code/suggestions/{id}/reject", { params: { path: { ws, id }, query: rootQuery(root) } })),
};

export interface SuggestionsDeps {
	notify: (text: string, tone?: "default" | "error") => void;
	/** A suggestion was accepted: its file changed on disk. */
	accepted?: (suggestion: CodeSuggestion) => void;
	/** "Ask about this": the suggestion goes to Ask with its lines. */
	ask?: (suggestion: CodeSuggestion) => void;
}

/** What "Ask about this" puts in Ask's composer: where the suggestion is, its note, and its lines as a diff. */
export function suggestionQuestion(s: Pick<CodeSuggestion, "path" | "startLine" | "endLine" | "before" | "after" | "note">): string {
	const where = s.endLine > s.startLine ? `${s.path}:${s.startLine}-${s.endLine}` : `${s.path}:${s.startLine}`;
	const diff = suggestionLines(s).map((l) => `${l.kind === "del" ? "-" : "+"} ${l.text}`).join("\n");
	return [`About the suggested change in ${where}${s.note ? ` (${s.note})` : ""}:`, "```diff", diff, "```", ""].join("\n");
}

/** One line of the bar's preview: what goes, then what comes. */
export interface SuggestionLine {
	kind: "del" | "add";
	/** The line's number in the file as it is now (removed lines), or where it lands (added lines). */
	line: number;
	text: string;
}

/** The suggestion's lines as the bar draws them: the removed ones struck, the added ones after. */
export function suggestionLines(s: Pick<CodeSuggestion, "startLine" | "before" | "after">): SuggestionLine[] {
	const split = (text: string) => (text === "" ? [] : text.replace(/\n$/, "").split("\n"));
	const out: SuggestionLine[] = split(s.before).map((text, i) => ({ kind: "del", line: s.startLine + i, text }));
	for (const [i, text] of split(s.after).entries()) out.push({ kind: "add", line: s.startLine + i, text });
	return out;
}

/** "Claude suggests replacing lines 12–14", in the words of the bar. */
export function suggestionTitle(s: Pick<CodeSuggestion, "author" | "startLine" | "endLine" | "note">): string {
	if (s.note.trim()) return `${s.author.name} suggests: ${s.note.trim()}`;
	if (s.endLine < s.startLine) return `${s.author.name} suggests adding lines at ${s.startLine}`;
	return s.endLine === s.startLine ? `${s.author.name} suggests a change on line ${s.startLine}` : `${s.author.name} suggests a change on lines ${s.startLine}–${s.endLine}`;
}

export class CodeSuggestions {
	all = $state.raw<CodeSuggestion[]>([]);
	/** The file on screen: the bar walks its open suggestions. */
	path = $state<string | null>(null);
	/** Which of the file's open suggestions the bar shows. */
	index = $state(0);
	busy = $state<string | null>(null);
	loaded = $state(false);
	error = $state<string | null>(null);
	#request = 0;

	constructor(
		readonly workspaceId: string,
		readonly root: CodeRoot,
		private readonly deps: SuggestionsDeps,
		private readonly io: SuggestionsIO = httpSuggestionsIO,
	) {}

	/** Only a worktree's files take suggestions. */
	get enabled(): boolean {
		return this.root.scope === "worktree";
	}

	/** The open suggestions of the file on screen, top to bottom. */
	get open(): CodeSuggestion[] {
		return this.all.filter((s) => s.status === "open" && s.path === this.path).sort((a, b) => a.startLine - b.startLine);
	}

	/** Every open suggestion under the root, for a count in the tab or column. */
	get openCount(): number {
		return this.all.filter((s) => s.status === "open").length;
	}

	get current(): CodeSuggestion | null {
		const open = this.open;
		return open.length ? open[Math.min(this.index, open.length - 1)]! : null;
	}

	/** Follows the file on screen; reads the list again when it is a new one. */
	use(path: string | null): void {
		if (path === this.path && this.loaded) return;
		this.path = path;
		this.index = 0;
		void this.load();
	}

	async load(): Promise<void> {
		if (!this.enabled) {
			this.loaded = true;
			return;
		}
		const request = ++this.#request;
		try {
			const list = await this.io.list(this.workspaceId, this.root);
			if (request !== this.#request) return;
			this.all = list;
			this.error = null;
		} catch (err) {
			if (request === this.#request) this.error = errorText(err);
		} finally {
			if (request === this.#request) this.loaded = true;
		}
	}

	/** ⌥] and ⌥[: the next or previous open suggestion of the file, round. */
	step(by: 1 | -1): void {
		const count = this.open.length;
		if (!count) return;
		this.index = (Math.min(this.index, count - 1) + by + count) % count;
	}

	accept(id = this.current?.id): Promise<boolean> {
		return this.#decide(id, "accept");
	}

	reject(id = this.current?.id): Promise<boolean> {
		return this.#decide(id, "reject");
	}

	ask(id = this.current?.id): void {
		const found = this.all.find((s) => s.id === id);
		if (found) this.deps.ask?.(found);
	}

	async #decide(id: string | undefined, verdict: "accept" | "reject"): Promise<boolean> {
		if (!id || this.busy) return false;
		this.busy = id;
		try {
			const decided = await this.io.decide(this.workspaceId, this.root, id, verdict);
			this.all = this.all.map((s) => (s.id === id ? decided : s));
			if (verdict === "accept") this.deps.accepted?.(decided);
			this.deps.notify(verdict === "accept" ? "Suggestion applied" : "Suggestion rejected");
			// Accepting moves the lines of the others and may make some stale: the runner says how they stand now.
			if (verdict === "accept") await this.load();
			return true;
		} catch (err) {
			const code = (err as { code?: string }).code;
			if (code === "suggestion_stale") {
				this.all = this.all.map((s) => (s.id === id ? { ...s, status: "stale" } : s));
				this.deps.notify("The file changed since this was suggested: it can no longer be applied.", "error");
			} else this.deps.notify(`Could not ${verdict} the suggestion: ${errorText(err)}`, "error");
			return false;
		} finally {
			this.busy = null;
		}
	}
}
