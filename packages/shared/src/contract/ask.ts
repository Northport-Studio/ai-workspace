/**
 * Ask (plan W, W39): the right panel's conversation with the person's own agent about what they are looking at. It is
 * an org conversation of one (a channel named `ask`, only its owner in it), whose linked refs are what the page showed
 * ("Looking at" chips). "Open in Chat" promotes it: it gets a name and becomes an ordinary Chat conversation.
 */
import { z } from "zod";
import { ConversationDto } from "./conversation.ts";

/** One "Looking at" chip: an object of the page (`item:ENG-12`, `file:<id>`, `run:<id>`), with its label. */
export const AskRef = z.object({ ref: z.string().min(1).max(300), title: z.string().max(300) }).meta({ id: "AskRef" });
export type AskRef = z.infer<typeof AskRef>;

export const AskOpen = z
	.object({
		/** What the page shows now; stored as the conversation's linked refs. */
		lookingAt: z.array(AskRef).max(20).default([]),
		/** Start a new Ask conversation (the old one stays, findable in Chat once promoted). */
		fresh: z.boolean().default(false),
		/** Where a new conversation lives; the org's first project the caller can open when not given. */
		projectId: z.string().optional(),
	})
	.meta({ id: "AskOpen" });
export type AskOpen = z.infer<typeof AskOpen>;

export const AskSessionDto = z.object({ conversation: ConversationDto.nullable(), lookingAt: z.array(z.string()) }).meta({ id: "AskSession" });
export type AskSessionDto = z.infer<typeof AskSessionDto>;

export const AskPromote = z.object({ title: z.string().trim().min(1).max(80).optional() }).meta({ id: "AskPromote" });
export type AskPromote = z.infer<typeof AskPromote>;
