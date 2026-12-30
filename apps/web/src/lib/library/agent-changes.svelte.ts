/**
 * A doc's Agent changes (plan A29, design §2.2): every edit an agent proposed or made to it, grouped by the run (one
 * request, a batch) that made them, newest run first, with Accept, Reject and Undo. The save-state chip says how much
 * changed ("Claude changed 3 sections"); a comment an agent answered with a proposal offers Apply (`editsForThread`).
 * Reads and decides through `DocEdits`, the one caller of the doc-edit routes.
 */
import type { CommentThread } from "@yard/shared/contract";
import { agentName } from "#lib/chat/agent-choice.svelte.ts";
import { batchesOf, DocEdits, type DocEdit } from "#lib/chat/doc-edits.svelte.ts";

export type { DocEdit };

/** One run's edits to the doc: what the panel lists as a group. */
export interface AgentChangeRun {
	/** The batch (one request). */
	id: string;
	chatId: string;
	/** "Claude". */
	agent: string;
	/** Whose turn it was. */
	userName: string | null;
	createdAt: string;
	edits: DocEdit[];
	proposed: number;
	/** In the doc now (applied directly, or accepted). */
	kept: number;
}

const inDoc = (edit: DocEdit) => edit.state === "applied" || edit.state === "accepted";

/** The runs, newest first; each run's edits in the order they were made. */
export function changeRuns(edits: readonly DocEdit[]): AgentChangeRun[] {
	return batchesOf(edits)
		.map((batch) => {
			const first = batch.edits[0]!;
			return {
				id: batch.id,
				chatId: first.chatId,
				agent: first.agent ? agentName(first.agent) : "An agent",
				userName: first.userName,
				createdAt: batch.edits.reduce((at, e) => (e.createdAt > at ? e.createdAt : at), first.createdAt),
				edits: batch.edits,
				proposed: batch.edits.filter((e) => e.state === "proposed").length,
				kept: batch.edits.filter(inDoc).length,
			};
		})
		.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * What the save-state chip says: "Claude changed 3 sections" (edits in the doc), "Claude suggests 2 changes" (only
 * proposals), or both; null when no agent has a change standing. Named after the agent of the newest run.
 */
export function changesChip(edits: readonly DocEdit[]): string | null {
	const standing = edits.filter((e) => e.state !== "undone");
	if (!standing.length) return null;
	const newest = changeRuns(standing)[0]!;
	const kept = standing.filter(inDoc).length;
	const proposed = standing.length - kept;
	const agents = new Set(standing.map((e) => e.agent ?? ""));
	const who = agents.size > 1 ? "Agents" : newest.agent;
	if (!kept) return `${who} ${agents.size > 1 ? "suggest" : "suggests"} ${plural(proposed, "change")}`;
	return `${who} changed ${plural(kept, "section")}${proposed ? ` · ${proposed} to review` : ""}`;
}

/** Text compared the way a quote was taken: white space as one space, Markdown marks left out. */
const fold = (text: string) => text.replace(/[*_`#>]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

/**
 * The proposals an agent made in answer to a comment: those of the chat the thread was sent to, else those whose
 * replaced text holds the passage the comment is on. Only proposals still waiting.
 */
export function editsForThread(thread: Pick<CommentThread, "anchor" | "sent">, edits: readonly DocEdit[]): DocEdit[] {
	const waiting = edits.filter((e) => e.state === "proposed");
	const chat = thread.sent?.chatId;
	if (chat) {
		const sent = waiting.filter((e) => e.chatId === chat);
		if (sent.length) return sent;
	}
	if (thread.anchor.kind !== "text") return [];
	const quote = fold(thread.anchor.quote);
	if (quote.length < 3) return [];
	return waiting.filter((e) => {
		const before = fold(e.before);
		return before.includes(quote) || (before.length >= 3 && quote.includes(before));
	});
}

/** The first line with words in it. */
export const firstLine = (text: string): string => text.split("\n").find((line) => line.trim())?.trim() ?? "";

/** One doc's agent edits, followed live while `use` holds. */
export class AgentChangesState {
	#edits = $state.raw<DocEdits | null>(null);
	readonly #toast: (text: string, tone?: "default" | "error") => void;

	constructor(toast: (text: string, tone?: "default" | "error") => void) {
		this.#toast = toast;
	}

	/** Follows the edits to `docId` in `projectId`; the returned function stops. */
	use(projectId: string, docId: string): () => void {
		const edits = new DocEdits(projectId, this.#toast);
		this.#edits = edits;
		const off = edits.followDoc(docId);
		return () => {
			off();
			if (this.#edits === edits) this.#edits = null;
		};
	}

	get edits(): DocEdit[] {
		return this.#edits?.edits ?? [];
	}
	get loaded(): boolean {
		return this.#edits?.loaded ?? false;
	}
	/** The edit being decided, or "all" for a run. */
	get busy(): string | null {
		return this.#edits?.busy ?? null;
	}
	readonly runs = $derived(changeRuns(this.edits));
	readonly chip = $derived(changesChip(this.edits));
	readonly proposed = $derived(this.edits.filter((e) => e.state === "proposed"));

	accept(id: string): Promise<void> {
		return this.#edits?.accept(id) ?? Promise.resolve();
	}
	/** Declines a proposal: it never reaches the doc. */
	reject(id: string): Promise<void> {
		return this.#edits?.undo(id) ?? Promise.resolve();
	}
	/** Takes back an edit that is in the doc. */
	undo(id: string): Promise<void> {
		return this.#edits?.undo(id) ?? Promise.resolve();
	}
	/** Every proposal of one run, all or none. */
	acceptRun(runId: string): Promise<void> {
		return this.#edits?.acceptAll(runId) ?? Promise.resolve();
	}
	/** Every edit of one run that is in the doc, newest first. */
	undoRun(runId: string): Promise<void> {
		const run = this.runs.find((r) => r.id === runId);
		const ids = (run?.edits ?? []).filter(inDoc).map((e) => e.id).reverse();
		return ids.length ? (this.#edits?.undoMany(ids) ?? Promise.resolve()) : Promise.resolve();
	}
	/** Applies what an agent proposed in answer to a comment. */
	async applyThread(thread: Pick<CommentThread, "anchor" | "sent">): Promise<void> {
		for (const edit of editsForThread(thread, this.edits)) await this.accept(edit.id);
	}
}
