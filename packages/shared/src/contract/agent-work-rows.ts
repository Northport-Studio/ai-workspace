/**
 * What agents are making or changing in a project, by the kind of thing (an automation, a prototype, a doc): the live
 * rows at the top of that kind's app. Derived from the work itself (what the item was started for, the files its agent
 * writes, who made the object), never from a title.
 */
import { z } from "zod";

export const AgentWorkKind = z.enum(["automation", "prototype", "doc"]).meta({ id: "AgentWorkKind" });
export type AgentWorkKind = z.infer<typeof AgentWorkKind>;

export const AgentWorkState = z.enum(["working", "queued", "your_turn", "not_started", "error"]).meta({ id: "AgentWorkState" });
export type AgentWorkState = z.infer<typeof AgentWorkState>;

export const AgentWorkRow = z
	.object({
		/** Stable while the work goes on: the item (or chat) and the kind. */
		id: z.string(),
		kind: AgentWorkKind,
		/** The item the agent works in; null for a chat of its own (`chatId`, null too when it is someone else's). */
		itemId: z.string().nullable(),
		/** `SHED-41`; null for a chat. */
		key: z.string().nullable(),
		chatId: z.string().nullable(),
		/** The item's or the chat's title. */
		title: z.string(),
		/** `making`: something new; `changing`: something the app lists. */
		verb: z.enum(["making", "changing"]),
		/** What it is, once it is there: the object, and its name. */
		target: z.object({ id: z.string().nullable(), title: z.string() }).nullable(),
		state: AgentWorkState,
	})
	.meta({ id: "AgentWorkRow" });
export type AgentWorkRow = z.infer<typeof AgentWorkRow>;

export const AgentWorkList = z.object({ work: z.array(AgentWorkRow) }).meta({ id: "AgentWorkList" });
export type AgentWorkList = z.infer<typeof AgentWorkList>;
