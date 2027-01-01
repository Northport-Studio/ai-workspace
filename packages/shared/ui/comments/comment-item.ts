/**
 * One comment as every comment surface reads it: a canvas block's and the spec's threads (`CommentThread`), the pins
 * of a prototype's screen (`ScreenComments`), and the prototype review. Plain data; `CommentList` draws it.
 */
import type { IconName } from "../icons.ts";

/** A file, doc or block attached to a comment, or to the one being written. */
export interface CommentAttachmentChip {
	id: string;
	label: string;
	icon: IconName;
	/** Opens it (a file in Files, a doc's page). */
	href?: string;
	/** 0–1 while the file is uploaded; the comment is saved once every upload is in. */
	progress?: number;
	/** The upload failed: why. It stays out of the comment. */
	error?: string;
	/** A picture's thumbnail. */
	thumb?: string;
}

/**
 * Where a comment stands: `open` (being discussed), `resolved` (its thread is done), `sent` (with a refine whose round
 * is being made: it can no longer change), `used` (a round was made from it).
 */
export type CommentState = "open" | "resolved" | "sent" | "used";

/** A reaction on a comment (Pane's `.p-react`): its icon, how many gave it, and whether the reader did (`.on`). */
export interface CommentReaction {
	/** `thumbs-up`, `heart`, …: what `onreact` is told. */
	id: string;
	icon: IconName;
	/** In words, for the button's name ("Thumbs up"). */
	label: string;
	count: number;
	mine?: boolean;
}

export interface CommentItem {
	id: string;
	/** Who wrote it, in words ("Someone who left" when the account is gone). */
	author: string;
	/** Already in words: "2m ago", "today 10:12". */
	when: string;
	text: string;
	/** The answers under it, oldest first. */
	replies: CommentItem[];
	attachments: CommentAttachmentChip[];
	state: CommentState;
	/** Its number, as its pin on a picture is numbered. */
	pin?: number;
	/** The reader may delete it (they wrote it, or may moderate it). */
	removable?: boolean;
	/** The reader may change its words (they wrote it, and it is still open). */
	editable?: boolean;
	/** Changed after it was written. */
	edited?: boolean;
	/** Written by the agent. */
	agent?: boolean;
	/** Its reactions, drawn under the words of a `thread`. */
	reactions?: CommentReaction[];
}

/** Someone `@` in a comment tells: offered while `@` is typed. `handle` is what goes in the text (`@Henrik`). */
export interface CommentMention {
	id: string;
	label: string;
	handle: string;
}

/** `@Henrik` for "Henrik Schwebcke", `@ana@example.com` for an address: what `mentionsIn` reads back. */
export function mentionHandle(name: string): string {
	const trimmed = name.trim();
	if (/^[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[A-Za-z0-9]+$/.test(trimmed)) return trimmed;
	return trimmed.split(/\s+/)[0]?.replace(/[^\wÀ-ÿ-]/g, "") ?? "";
}
