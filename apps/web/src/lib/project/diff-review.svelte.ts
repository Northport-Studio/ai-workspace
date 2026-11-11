/**
 * Comments on lines of a project's diff (the Changes tab). They are the project's comment threads with a `diff` anchor
 * (repository, file, line, side, and the line as it read), kept current like every other thread (`CommentsState`).
 * A thread hangs under its line while the diff still has that line as it read; otherwise it is listed as outdated
 * under its file. "Send to <agent>" posts it to the project's chat, quoting where it is and what was said.
 */
import type { DiffLine } from "@yard/shared/ui";
import { CommentsState, type CommentThread } from "#lib/comments/comments.svelte.ts";
import { commentMentions, LEFT, threadItems, type CommentMember } from "#lib/comments/thread-items.ts";

export type DiffAnchor = Extract<CommentThread["anchor"], { kind: "diff" }>;
type DiffThread = CommentThread & { anchor: DiffAnchor };

export interface DiffReviewOptions {
	workspaceId: string;
	container: { id: string; slug: string };
	/** The project's agent, as the chat names it ("Claude Code"). */
	agent: () => string;
	/** Sends a message to the project's chat (`askProject`). */
	ask: (text: string) => Promise<boolean>;
	toast: (text: string, tone?: "default" | "error") => void;
	members?: () => readonly CommentMember[];
	me?: () => string | undefined;
}

const QUOTE = 300;
const sideOf = (line: DiffLine): "old" | "new" => (line.type === "del" ? "old" : "new");
const numberOf = (line: DiffLine): number | undefined => (line.type === "del" ? line.oldNo : line.newNo);
const quoteOf = (line: DiffLine): string => (line.text ?? "").slice(0, QUOTE);
const byAge = (a: CommentThread, b: CommentThread) => Number(a.resolved) - Number(b.resolved) || a.createdAt.localeCompare(b.createdAt);

export class DiffReview {
	readonly comments: CommentsState;
	/** The line a new comment is being written on. */
	composing = $state.raw<DiffAnchor | null>(null);
	/** The thread whose answer box is open. */
	replying = $state<string | null>(null);
	/** What is being sent to the agent: a thread's id, or `all:<repo>`. */
	sending = $state<string | null>(null);

	constructor(private readonly options: DiffReviewOptions) {
		this.comments = new CommentsState(options.workspaceId, options.container.slug, { toast: (text) => options.toast(text) });
	}

	get containerId(): string {
		return this.options.container.id;
	}

	start(): () => void {
		return this.comments.start();
	}

	/** "Claude Code"; "the agent" mid-sentence when the project does not say which. */
	get agent(): string {
		const name = this.options.agent();
		return name === "The agent" ? "the agent" : name;
	}

	/** This project's threads on diff lines. */
	readonly threads = $derived.by(() => this.comments.threads.filter((t): t is DiffThread => t.containerId === this.options.container.id && t.anchor.kind === "diff"));

	threadsOf(repo: string, path: string): DiffThread[] {
		return this.threads.filter((t) => t.anchor.repo === repo && t.anchor.path === path).sort(byAge);
	}

	/** Open threads on a file: the count in its head. */
	openCount(repo: string, path: string): number {
		return this.threads.filter((t) => !t.resolved && t.anchor.repo === repo && t.anchor.path === path).length;
	}

	/** Open threads of a repository's files, oldest first: what "Send N comments" sends. */
	openIn(repo: string, paths: readonly string[]): DiffThread[] {
		const shown = new Set(paths);
		return this.threads.filter((t) => !t.resolved && t.anchor.repo === repo && shown.has(t.anchor.path)).sort(byAge);
	}

	/**
	 * Where a file's threads go in its rows: under the row with the same line number on the same side that still reads
	 * as it did, by row index; the others are outdated.
	 */
	place(repo: string, path: string, lines: readonly DiffLine[]): { at: Map<number, DiffThread[]>; outdated: DiffThread[] } {
		const rows = new Map<string, number>();
		lines.forEach((line, i) => {
			const no = line.type === "hunk" ? undefined : numberOf(line);
			if (no !== undefined) rows.set(`${sideOf(line)}:${no}`, i);
		});
		const at = new Map<number, DiffThread[]>();
		const outdated: DiffThread[] = [];
		for (const thread of this.threadsOf(repo, path)) {
			const i = rows.get(`${thread.anchor.side}:${thread.anchor.line}`);
			if (i !== undefined && quoteOf(lines[i]!) === thread.anchor.quote) at.set(i, [...(at.get(i) ?? []), thread]);
			else outdated.push(thread);
		}
		return { at, outdated };
	}

	/** Where a new comment on a row would be. */
	anchorOf(repo: string, path: string, line: DiffLine): DiffAnchor | null {
		const no = numberOf(line);
		if (line.type === "hunk" || no === undefined) return null;
		return { kind: "diff", repo, path, line: no, side: sideOf(line), quote: quoteOf(line) };
	}

	/** Opens the box for a new comment under the row (pressed again, closes it). */
	compose(repo: string, path: string, line: DiffLine): void {
		const anchor = this.anchorOf(repo, path, line);
		this.composing = anchor && !this.isComposing(anchor) ? anchor : null;
		this.replying = null;
	}

	isComposing(anchor: Pick<DiffAnchor, "repo" | "path" | "line" | "side">): boolean {
		const open = this.composing;
		return !!open && open.repo === anchor.repo && open.path === anchor.path && open.line === anchor.line && open.side === anchor.side;
	}

	/** Whether the box for a new comment hangs under this row. */
	composingAt(repo: string, path: string, line: DiffLine): boolean {
		const no = numberOf(line);
		return line.type !== "hunk" && no !== undefined && this.isComposing({ repo, path, line: no, side: sideOf(line) });
	}

	get composeKey(): string {
		const a = this.composing;
		return a ? `diff:${a.repo}:${a.path}:${a.side}:${a.line}` : "";
	}

	async submit(): Promise<void> {
		const anchor = this.composing;
		if (!anchor) return;
		if (await this.comments.startThread(anchor, this.composeKey)) this.composing = null;
		else if (this.comments.error) this.options.toast(this.comments.error, "error");
	}

	async answer(threadId: string): Promise<void> {
		if (await this.comments.reply(threadId)) this.replying = null;
		else if (this.comments.error) this.options.toast(this.comments.error, "error");
	}

	async resolve(threadId: string, resolved: boolean): Promise<void> {
		if (!(await this.comments.setResolved(threadId, resolved)) && this.comments.error) this.options.toast(this.comments.error, "error");
	}

	async remove(commentId: string): Promise<void> {
		if (!(await this.comments.remove(commentId)) && this.comments.error) this.options.toast(this.comments.error, "error");
	}

	// ── What the thread draws ───────────────────────────────────────────
	items(thread: CommentThread) {
		return threadItems(thread, this.options.members?.() ?? [], this.options.me?.());
	}

	get mentions() {
		return commentMentions(this.options.members?.() ?? [], this.options.me?.());
	}

	/** "Alex Kim on line 43": who started it, and where. */
	titleOf(thread: DiffThread): string {
		const first = thread.comments.find((c) => !c.deleted);
		const name = first?.author ? ((this.options.members?.() ?? []).find((m) => m.id === first.author!.id)?.name ?? first.author.name) : LEFT;
		return `${name} on ${thread.anchor.side === "old" ? "removed " : ""}line ${thread.anchor.line}`;
	}

	// ── Sending to the agent ────────────────────────────────────────────
	/** One thread as the agent reads it: the file and line, the line as it read, and who said what. */
	#quote(thread: DiffThread): string {
		const a = thread.anchor;
		const said = thread.comments.filter((c) => !c.deleted && c.body.trim()).map((c) => `${c.author?.name ?? LEFT}: ${c.body.trim()}`);
		return [`${a.path}:${a.line} (${a.repo}${a.side === "old" ? ", a removed line" : ""})`, `> ${a.quote}`, ...said].join("\n");
	}

	/** Posts the thread to the project's chat; the agent acts on it there. */
	async send(thread: DiffThread): Promise<boolean> {
		return this.#send(thread.id, `A review comment on the diff:\n\n${this.#quote(thread)}\n\nPlease address it.`, `Sent to ${this.agent}`);
	}

	/** Every open thread of the repository's shown files, in one message. */
	async sendAll(repo: string, paths: readonly string[]): Promise<boolean> {
		const threads = this.openIn(repo, paths);
		if (!threads.length) return false;
		const text = threads.length === 1 ? `A review comment on the diff:\n\n${this.#quote(threads[0]!)}\n\nPlease address it.` : `${threads.length} review comments on the diff:\n\n${threads.map((t) => this.#quote(t)).join("\n\n")}\n\nPlease address them.`;
		return this.#send(`all:${repo}`, text, `Sent ${threads.length} comment${threads.length === 1 ? "" : "s"} to ${this.agent}`);
	}

	async #send(key: string, text: string, done: string): Promise<boolean> {
		if (this.sending) return false;
		this.sending = key;
		try {
			const ok = await this.options.ask(text);
			this.options.toast(ok ? done : `${this.agent} could not be asked.`, ok ? "default" : "error");
			return ok;
		} finally {
			this.sending = null;
		}
	}
}
