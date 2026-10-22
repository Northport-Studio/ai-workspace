/**
 * The workspace's members, for `@` in a comment: read once, the first time a comment field is opened, through the
 * canvas host's `loadMembers`. Until they are in, the people the canvas already knows are offered.
 */
import type { CommentMember } from "./thread-items.ts";

export class CommentPeople {
	members = $state.raw<CommentMember[] | null>(null);
	#loading = false;

	constructor(private readonly load: (() => Promise<CommentMember[]>) | undefined) {}

	/** Reads the members once; later calls do nothing. */
	ensure(): void {
		if (this.members || this.#loading || !this.load) return;
		this.#loading = true;
		this.load().then(
			(members) => (this.members = members),
			() => (this.members = []),
		);
	}

	/** The members, or `known` while they are not in. */
	or(known: readonly CommentMember[] | null | undefined): readonly CommentMember[] {
		return this.members ?? known ?? [];
	}
}
