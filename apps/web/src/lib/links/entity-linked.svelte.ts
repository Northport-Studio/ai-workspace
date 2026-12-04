/**
 * The Linked panel of a thing without a canvas (a task, a cycle, a calendar entry): its links (`LinkedState`), its
 * comment threads (`CommentsState` read by `?ref=`) and the workspace's members for `@` in a comment.
 */
import { api, unwrap } from "#lib/api.ts";
import { CommentPeople } from "#lib/comments/comment-people.svelte.ts";
import { CommentsState, type CommentAnchor } from "#lib/comments/comments.svelte.ts";
import type { CommentMember } from "#lib/comments/thread-items.ts";
import { LinkedState } from "./links.svelte.ts";

export interface EntityLinkedOptions {
	/** What the thing is called, for a new thread's anchor. */
	label: () => string;
	/** Titles of the other ends of its links, where the place knows them. */
	titles?: (key: string) => string | undefined;
	toast?: (text: string) => void;
}

/** The workspace's members, as the comments name them. */
async function workspaceMembers(workspaceId: string): Promise<CommentMember[]> {
	const share = await unwrap(api.GET("/v1/workspaces/{ws}/share", { params: { path: { ws: workspaceId } } }));
	return share.members.filter((member) => member.role !== null).map((member) => ({ id: member.userId, name: member.name }));
}

export class EntityLinked {
	readonly linked: LinkedState;
	readonly comments: CommentsState;
	readonly people: CommentPeople;
	/** A thread is being started on the thing. */
	commenting = $state(false);

	constructor(
		readonly workspaceId: string,
		/** Its entity key: `task:<id>`, `cycle:<id>`, `calendar-entry:<id>`. */
		readonly key: string,
		private readonly options: EntityLinkedOptions,
	) {
		this.linked = new LinkedState(workspaceId, key, (other) => options.titles?.(other));
		this.comments = new CommentsState(workspaceId, null, { toast: options.toast ?? (() => {}) }, key);
		this.people = new CommentPeople(() => workspaceMembers(workspaceId));
	}

	/** Its threads, open ones first. */
	get threads() {
		return this.comments.threadsOn(this.key);
	}

	/** Where a new thread on the thing is anchored. */
	anchor(): CommentAnchor {
		return { kind: "entity", ref: this.key, label: this.options.label() || "Untitled" };
	}

	start(): () => void {
		const stopLinks = this.linked.start();
		const stopComments = this.comments.start();
		this.people.ensure();
		return () => {
			stopLinks();
			stopComments();
		};
	}
}
