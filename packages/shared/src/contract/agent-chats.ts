/**
 * Agent runs as chats: every conversation with an agent is one chat (who it runs for, its agent and model, its log),
 * whatever it was started for. A chat can be attached to items and automations: it then shows as their chat too.
 * `GET /v1/orgs/{org}/agent-chats` lists them for Runs, for an item and for an automation.
 */
import { z } from "zod";
import { ChatAttachment, ChatStatus } from "./chat-messages.ts";

export const AgentChatRow = z
	.object({
		id: z.string(),
		projectId: z.string(),
		title: z.string(),
		owner: z.object({ id: z.string(), name: z.string() }).nullable(),
		mine: z.boolean(),
		status: ChatStatus,
		/** A turn runs, or a message waits for one. */
		working: z.boolean(),
		/** What it is doing right now ("Reading schema.ts"); null when it does not work. */
		step: z.string().nullable(),
		/** The agent that answered last; null before its first answer. */
		provider: z.string().nullable(),
		model: z.string().nullable(),
		/** The item whose box it works in; null for a chat in the project's folder. */
		item: z.object({ id: z.string(), key: z.string(), title: z.string() }).nullable(),
		attached: z.array(ChatAttachment),
		messages: z.number().int(),
		lastActivityAt: z.string(),
	})
	.meta({ id: "AgentChatRow" });
export type AgentChatRow = z.infer<typeof AgentChatRow>;

export const AgentChatList = z.object({ chats: z.array(AgentChatRow) }).meta({ id: "AgentChatList" });
export type AgentChatList = z.infer<typeof AgentChatList>;

export const AgentChatQuery = z.object({
	/** A project's id or key. */
	project: z.string().max(64).optional(),
	/** The chats of one item (attached to it, or in its box), by id or `KEY-n`. */
	item: z.string().max(64).optional(),
	/** The chats attached to one automation. */
	automation: z.string().max(64).optional(),
	/** `active`: only those working or waiting for a person. */
	state: z.enum(["active", "all"]).default("all"),
	limit: z.coerce.number().int().min(1).max(200).default(60),
});
export type AgentChatQuery = z.infer<typeof AgentChatQuery>;

/** What a chat is attached to: exactly one of them. */
export const AttachChatBody = z
	.object({ item: z.string().trim().min(1).max(64).optional(), automation: z.string().trim().min(1).max(64).optional() })
	.refine((b) => !!b.item !== !!b.automation, "Name an item or an automation")
	.meta({ id: "AttachChatBody" });
export type AttachChatBody = z.infer<typeof AttachChatBody>;

/** Make an item from a chat and attach the chat to it. Without a title, the chat's own. */
export const ChatToItemBody = z
	.object({ title: z.string().trim().min(1).max(300).optional(), body: z.string().max(100_000).optional() })
	.meta({ id: "ChatToItemBody" });
export type ChatToItemBody = z.infer<typeof ChatToItemBody>;
