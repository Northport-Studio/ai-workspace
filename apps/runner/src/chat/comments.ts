/**
 * Comments of a private workspace (private content mode, docs/security.md → Private mode): what people wrote, and the
 * passage a thread is on, kept in the workspace home like its chats. The API keeps the threads and comments as rows
 * (who, when, where, resolved or not) with no text.
 *
 * - `.yard/comments/stash/<ref>.json`: a comment from a browser (`comment.stash` on its session), until the API has
 *   made its row and the runner files it under the comment's id (`comment.claim` on the link).
 * - `.yard/comments/<commentId>.json`: the comment's text, its thread, and the quoted passage of the thread's first one.
 *
 * Everything goes through `fs/safe.ts`: the home belongs to the workspace user.
 */
import { randomBytes } from "node:crypto";
import { mentionsIn } from "@yard/shared/contract";
import { z } from "zod";
import { safeRead, safeRemove } from "../fs/safe.ts";
import { RpcError } from "../rpc.ts";
import type { DirectSessions } from "../direct/session.ts";
import type { ChatStore } from "./store.ts";

const StashRef = /^cstash_[0-9a-z]{10,40}$/;
const CommentId = /^cmt_[0-9a-z]{10,40}$/;

interface Kept {
	body: string;
	quote: string | null;
	userId: string;
	threadId?: string;
	at: string;
}

const StashParams = z.object({ workspaceId: z.string(), body: z.string().trim().min(1).max(8000), quote: z.string().max(300).optional() });
const ReadParams = z.object({ workspaceId: z.string(), ids: z.array(z.string().regex(CommentId)).max(1000) });

export class CommentStore {
	constructor(
		private readonly chats: ChatStore,
		sessions: DirectSessions,
	) {
		sessions.method("comment.stash", "edit", (session, params) => {
			const p = StashParams.parse(params);
			return { ref: this.stash(p.workspaceId, { body: p.body, quote: p.quote ?? null, userId: session.person.id }) };
		});
		sessions.method("comment.read", "view", (_session, params) => {
			const p = ReadParams.parse(params);
			return { comments: this.read(p.workspaceId, p.ids) };
		});
	}

	private stash(workspaceId: string, input: { body: string; quote: string | null; userId: string }): string {
		const ref = `cstash_${randomBytes(12).toString("hex")}`;
		this.chats.writeFile(workspaceId, `.yard/comments/stash/${ref}.json`, JSON.stringify({ ...input, at: new Date().toISOString() } satisfies Kept));
		return ref;
	}

	/**
	 * Files a stashed comment under the id the API gave it (a new comment, or a new version of one). Answers what the
	 * API needs to tell people, and nothing of the text: the `@` words in it, and whether it quoted a passage.
	 */
	claim(workspaceId: string, ref: string, commentId: string, threadId: string): { mentions: string[]; quoted: boolean } {
		if (!StashRef.test(ref) || !CommentId.test(commentId)) throw new RpcError("invalid_params", "invalid comment reference");
		const home = this.chats.homeOf(workspaceId);
		const raw = safeRead(home, `.yard/comments/stash/${ref}.json`);
		if (!raw) throw new RpcError("not_found", "That comment is no longer waiting on this runner. Write it again.");
		const kept = JSON.parse(raw.toString("utf8")) as Kept;
		// An edit keeps the passage the comment was first written on.
		const quote = kept.quote ?? this.get(workspaceId, commentId)?.quote ?? null;
		this.chats.writeFile(workspaceId, `.yard/comments/${commentId}.json`, JSON.stringify({ ...kept, quote, threadId } satisfies Kept));
		safeRemove(home, `.yard/comments/stash/${ref}.json`);
		return { mentions: mentionsIn(kept.body), quoted: !!quote };
	}

	private get(workspaceId: string, commentId: string): Kept | null {
		const raw = safeRead(this.chats.homeOf(workspaceId), `.yard/comments/${commentId}.json`);
		if (!raw) return null;
		try {
			return JSON.parse(raw.toString("utf8")) as Kept;
		} catch {
			return null;
		}
	}

	read(workspaceId: string, ids: string[]): { id: string; body: string; quote: string | null }[] {
		const out: { id: string; body: string; quote: string | null }[] = [];
		for (const id of ids) {
			const kept = this.get(workspaceId, id);
			if (kept) out.push({ id, body: kept.body, quote: kept.quote });
		}
		return out;
	}
}
