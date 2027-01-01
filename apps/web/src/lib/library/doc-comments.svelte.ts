/**
 * A doc page's comments and Agent changes (plan A29, A35): its own comment threads (`ObjectComments` on the doc's
 * object, anchored to passages with `textAnchor`), the agents' edits to it (`AgentChangesState`), and which column or
 * sheet shows them. Selecting text and pressing Comment opens a box for that passage; each passage with open threads
 * is marked in the text (`discussed`), and each proposal waits as a card where it would land (`proposedEdits`).
 */
import type { CommentThread } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { anchorKey, textAnchor } from "#lib/comments/anchors.ts";
import { apiObjectCommentsClient, ObjectComments, type ObjectCommentsClient } from "#lib/comments/object-comments.svelte.ts";
import type { CommentMember } from "#lib/comments/thread-items.ts";
import type { DiscussedPassage } from "#lib/editor/discussed-passages.ts";
import type { ProposedEdit } from "#lib/editor/proposed-edits.ts";
import { agentName } from "#lib/chat/agent-choice.svelte.ts";
import { AgentChangesState, editsForThread, type DocEdit } from "./agent-changes.svelte.ts";

/** `research`: a research doc's Research tab (wave 17). */
export type DocAsideTab = "comments" | "changes" | "research";
/** The phone's sheets: the ⋯ one (`#sh-doc`) and Comments (`#sh-comments`). */
export type DocSheet = "doc" | "comments" | null;

type Toast = (text: string, tone?: "default" | "error") => void;

/** The open threads on passages, one mark per passage: "2 comments". */
export function discussedOf(threads: readonly CommentThread[], onopen: (thread: CommentThread) => void): DiscussedPassage[] {
	const byQuote = new Map<string, CommentThread[]>();
	for (const thread of threads) {
		if (thread.resolved || thread.anchor.kind !== "text" || !thread.anchor.quote.trim()) continue;
		const quote = thread.anchor.quote;
		byQuote.set(quote, [...(byQuote.get(quote) ?? []), thread]);
	}
	return [...byQuote].map(([quote, list]) => ({ quote, label: list.length === 1 ? "1 comment" : `${list.length} comments`, onopen: () => onopen(list[0]!) }));
}

export async function membersOf(projectId: string): Promise<CommentMember[]> {
	const share = await unwrap(api.GET("/v1/workspaces/{ws}/share", { params: { path: { ws: projectId } } }));
	return share.members.filter((m) => m.role !== null).map((m) => ({ id: m.userId, name: m.name }));
}

export class DocCommentsState {
	readonly comments: ObjectComments;
	readonly changes: AgentChangesState;
	members = $state.raw<CommentMember[]>([]);
	/** The right column is open (desktop). */
	open = $state(false);
	tab = $state<DocAsideTab>("comments");
	/** The phone sheet up, if any. */
	sheet = $state<DocSheet>(null);
	#docId: string | null = null;
	#membersFor: string | null = null;
	readonly #membersOf: (projectId: string) => Promise<CommentMember[]>;

	constructor(toast: Toast, client: ObjectCommentsClient = apiObjectCommentsClient, members: (projectId: string) => Promise<CommentMember[]> = membersOf) {
		this.comments = new ObjectComments(client, { toast: (text) => toast(text, "error"), notify: (text) => toast(text) });
		this.changes = new AgentChangesState(toast);
		this.#membersOf = members;
	}

	/** Follows the doc (its object `objectId`, its id `docId` in `projectId`); the returned function stops. */
	use(objectId: string | null, projectId: string, docId: string): () => void {
		this.#docId = docId;
		void this.comments.load(objectId);
		const off = this.changes.use(projectId, docId);
		if (projectId !== this.#membersFor) {
			this.#membersFor = projectId;
			this.#membersOf(projectId).then(
				(list) => this.#membersFor === projectId && (this.members = list),
				() => {},
			);
		}
		return () => {
			off();
			if (this.#docId === docId) this.#docId = null;
		};
	}

	dispose(): void {
		this.comments.dispose();
	}

	/** Shows a tab: in the right column, or the Comments sheet on a phone. */
	show(tab: DocAsideTab, phone = false): void {
		this.tab = tab;
		if (phone) this.sheet = "comments";
		else this.open = true;
	}

	toggle(phone = false): void {
		if (phone) this.sheet = this.sheet === "comments" ? null : "comments";
		else this.open = !this.open;
	}

	/** Comment on a passage picked in the text: its box opens, the passage quoted above it. */
	commentOn(quote: string, phone = false): void {
		const docId = this.#docId;
		const text = quote.trim();
		if (!docId || !text) return;
		const anchor = textAnchor({ docId, quote: text });
		this.comments.place(anchor, anchorKey(anchor), `“${anchor.kind === "text" ? anchor.quote : text}”`);
		this.show("comments", phone);
	}

	/** A thread, from its mark in the text. */
	focus(thread: CommentThread, phone = false): void {
		this.comments.focused = thread.id;
		if (thread.resolved) this.comments.only = "resolved";
		this.show("comments", phone);
	}

	discussed(phone = false): DiscussedPassage[] {
		return discussedOf(this.comments.threads, (thread) => this.focus(thread, phone));
	}

	proposalsFor(thread: CommentThread): DocEdit[] {
		return editsForThread(thread, this.changes.edits);
	}

	/** The proposals as cards in the text, where each would land. */
	proposedEdits(canDecide: boolean): ProposedEdit[] {
		const busy = this.changes.busy;
		return this.changes.proposed.map((edit) => ({
			id: edit.id,
			before: edit.before,
			after: edit.after,
			canDecide,
			busy: busy === edit.id || busy === "all",
			by: edit.agent ? agentName(edit.agent) : undefined,
			why: edit.userName ? `Asked by ${edit.userName}` : undefined,
			onkeep: () => void this.changes.accept(edit.id),
			onundo: () => void this.changes.reject(edit.id),
		}));
	}
}
