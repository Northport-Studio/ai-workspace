import { z } from "zod";

/**
 * Messages between people (Inbox): direct messages, channels and a project's shared chat. Kept apart from agent
 * chats. Only members read a conversation; a project's conversation is open to everyone in the workspace.
 */
export const ConversationKind = z.enum(["dm", "channel", "project"]).meta({ id: "ConversationKind" });
export type ConversationKind = z.infer<typeof ConversationKind>;

export const ConversationPerson = z.object({ id: z.string(), name: z.string(), image: z.string().nullable() }).meta({ id: "ConversationPerson" });
export type ConversationPerson = z.infer<typeof ConversationPerson>;

export const ConversationDto = z
	.object({
		id: z.string(),
		workspaceId: z.string(),
		kind: ConversationKind,
		/** A channel's name; a DM's is its other people's names; a project's is the project's title. */
		name: z.string(),
		containerId: z.string().nullable(),
		members: z.array(ConversationPerson),
		/** The newest message's `seq`; unread is `lastSeq - lastReadSeq`. */
		lastSeq: z.number().int(),
		lastReadSeq: z.number().int(),
		unread: z.number().int(),
		muted: z.boolean(),
		lastMessageAt: z.string().nullable(),
		createdAt: z.string(),
	})
	.meta({ id: "Conversation" });
export type ConversationDto = z.infer<typeof ConversationDto>;

export const CreateConversationBody = z
	.object({
		kind: z.enum(["dm", "channel"]),
		/** Channels only. */
		name: z.string().trim().min(1).max(80).optional(),
		/** The other people (the caller is always a member). */
		members: z.array(z.string()).max(200).default([]),
	})
	.meta({ id: "CreateConversationBody" });
export type CreateConversationBody = z.infer<typeof CreateConversationBody>;

export const ConversationReactionDto = z.object({ emoji: z.string(), count: z.number().int(), mine: z.boolean() }).meta({ id: "ConversationReaction" });

export const ConversationMessageDto = z
	.object({
		id: z.string(),
		conversationId: z.string(),
		seq: z.number().int(),
		author: ConversationPerson,
		/** Markdown with `[[kind:target]](label)` references; empty once deleted. */
		body: z.string(),
		/** Workspace paths under `uploads/messages/<conversation id>/`. */
		attachments: z.array(z.string()),
		threadRootId: z.string().nullable(),
		alsoInChannel: z.boolean(),
		/** Replies in its thread (a root message only). */
		replies: z.number().int(),
		reactions: z.array(ConversationReactionDto),
		/** Posted by the author's agent. */
		byAgent: z.boolean(),
		pinnedAt: z.string().nullable(),
		editedAt: z.string().nullable(),
		deletedAt: z.string().nullable(),
		createdAt: z.string(),
	})
	.meta({ id: "ConversationMessage" });
export type ConversationMessageDto = z.infer<typeof ConversationMessageDto>;

export const ConversationMessages = z.object({ messages: z.array(ConversationMessageDto), more: z.boolean() }).meta({ id: "ConversationMessages" });
export type ConversationMessages = z.infer<typeof ConversationMessages>;

export const PostMessageBody = z
	.object({
		body: z.string().max(40_000),
		attachments: z.array(z.string().max(1000)).max(20).default([]),
		threadRootId: z.string().optional(),
		alsoInChannel: z.boolean().default(false),
	})
	.refine((body) => body.body.trim() !== "" || body.attachments.length > 0, "A message needs text or a file.")
	.meta({ id: "PostMessageBody" });
export type PostMessageBody = z.infer<typeof PostMessageBody>;

export const EditMessageBody = z.object({ body: z.string().min(1).max(40_000).optional(), pinned: z.boolean().optional() }).meta({ id: "EditMessageBody" });
export const ReactBody = z.object({ emoji: z.string().min(1).max(32) }).meta({ id: "ReactBody" });
export const MarkReadBody = z.object({ seq: z.number().int().min(0) }).meta({ id: "MarkReadBody" });
export const AddMembersBody = z.object({ members: z.array(z.string()).min(1).max(200) }).meta({ id: "AddMembersBody" });

/** Where uploads of a conversation go: they are `upload` entities, listed in Files under Messages. */
export const messageUploadDir = (conversationId: string): string => `uploads/messages/${conversationId}/`;

/** An Inbox row: a message to me, a mention of me, or a comment on what I follow. */
export const InboxItem = z
	.object({
		kind: z.enum(["message", "mention", "comment"]),
		/** What opens: `conversation-message:<id>` or `comment:<id>`. */
		ref: z.string(),
		/** Where it was: the conversation, or the thing commented on. */
		place: z.object({ key: z.string(), title: z.string() }),
		by: ConversationPerson.nullable(),
		text: z.string(),
		unread: z.boolean(),
		at: z.string(),
	})
	.meta({ id: "InboxItem" });
export type InboxItem = z.infer<typeof InboxItem>;
export const InboxDto = z.object({ items: z.array(InboxItem) }).meta({ id: "Inbox" });
export type InboxDto = z.infer<typeof InboxDto>;

/** A file sent in a conversation I can read: Files lists these under Messages. */
export const MessageFile = z
	.object({
		path: z.string(),
		conversation: z.object({ id: z.string(), kind: ConversationKind, name: z.string() }),
		messageId: z.string(),
		by: ConversationPerson,
		at: z.string(),
	})
	.meta({ id: "MessageFile" });
export type MessageFile = z.infer<typeof MessageFile>;
export const MessageFiles = z.object({ files: z.array(MessageFile) }).meta({ id: "MessageFiles" });
export type MessageFiles = z.infer<typeof MessageFiles>;
