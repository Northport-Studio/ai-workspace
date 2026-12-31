import { z } from "zod";

// ---- notifications -------------------------------------------------------------------

export const Notification = z
	.object({
		id: z.string(),
		kind: z.enum(["needs_input", "done", "error", "monitor"]),
		title: z.string(),
		body: z.string(),
		/** Path in the web app to open. */
		href: z.string(),
		readAt: z.string().nullable(),
		/** When what it asked for was done (by anyone, anywhere): it is read and shown as handled. */
		settledAt: z.string().nullable(),
		createdAt: z.string(),
	})
	.meta({ id: "Notification" });
export type Notification = z.infer<typeof Notification>;

/**
 * An agent's edit to a doc: `before` replaced with `after` (`before` empty: added at the end, after the batch's previous
 * edit). `direct`: applied when it was made (state `applied`); `proposed`: applied on Accept. Undo puts either back.
 */
export const DocEdit = z
	.object({
		id: z.string(),
		docId: z.string(),
		chatId: z.string(),
		/** The agent reply of the turn that made it, once saved: the card is drawn under it. */
		chatMessageId: z.string().nullable(),
		/** Edits of one turn to one doc; `position` is their order. */
		batchId: z.string(),
		position: z.number().int(),
		mode: z.enum(["direct", "proposed"]),
		/** The agent provider that made it. */
		agent: z.string().nullable(),
		/** Whose turn it was. */
		userId: z.string().nullable(),
		userName: z.string().nullable(),
		before: z.string(),
		after: z.string(),
		state: z.enum(["proposed", "accepted", "applied", "undone"]),
		createdAt: z.string(),
	})
	.meta({ id: "DocEdit" });
export type DocEdit = z.infer<typeof DocEdit>;
export const DocEditList = z.object({ edits: z.array(DocEdit) }).meta({ id: "DocEditList" });
