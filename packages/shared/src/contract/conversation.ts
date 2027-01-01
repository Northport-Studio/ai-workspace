import { z } from "zod";
import { ResearchLayer } from "./research.ts";
import { RunStatus } from "./runs.ts";

/**
 * Messages between people (Inbox): direct messages, channels and a project's shared chat. Kept apart from agent
 * chats. Only members read a conversation; a project's conversation is open to everyone in the workspace.
 */
/** `item`: an item's people conversation; `inbox`: an inbox thread's internal chat (plan W, W34). */
export const ConversationKind = z.enum(["dm", "channel", "project", "item", "inbox"]).meta({ id: "ConversationKind" });
export type ConversationKind = z.infer<typeof ConversationKind>;

/** Who reads it beyond its members: anyone in the project, every org member, or also the project's client guests. */
export const ConversationVisibility = z.enum(["members", "project", "org", "client_shared"]).meta({ id: "ConversationVisibility" });
export type ConversationVisibility = z.infer<typeof ConversationVisibility>;

/** An agent in a conversation: a named agent on an account. */
export const ConversationAgent = z.object({ agentAccountId: z.string(), agentId: z.string().nullable(), name: z.string(), provider: z.string() }).meta({ id: "ConversationAgent" });
export type ConversationAgent = z.infer<typeof ConversationAgent>;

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
		/** Org scope (W34); absent from older answers. */
		orgId: z.string().optional(),
		visibility: ConversationVisibility.optional(),
		description: z.string().nullable().optional(),
		/** The objects a channel is linked to (`project:<id>`, `item:<id>`…): its head's chips. */
		linkedRefs: z.array(z.string()).optional(),
		itemId: z.string().nullable().optional(),
		agents: z.array(ConversationAgent).optional(),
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

/** Org-scoped conversations (plan W, W34): `GET /orgs/{org}/conversations`. */
export const OrgConversationQuery = z
	.object({ kind: ConversationKind.optional(), project: z.string().optional(), archived: z.enum(["true", "false"]).optional() })
	.meta({ id: "OrgConversationQuery" });

/** A DM or channel started at the org level; `projectId` files it (default: the first project the caller can open). */
export const CreateOrgConversationBody = CreateConversationBody.extend({
	projectId: z.string().optional(),
	visibility: ConversationVisibility.default("members"),
	description: z.string().trim().max(500).optional(),
	linkedRefs: z.array(z.string().max(200)).max(50).optional(),
}).meta({ id: "CreateOrgConversationBody" });
export type CreateOrgConversationBody = z.infer<typeof CreateOrgConversationBody>;

export const ConversationPatch = z
	.object({ name: z.string().trim().min(1).max(80).optional(), description: z.string().trim().max(500).nullable().optional(), visibility: ConversationVisibility.optional(), archived: z.boolean().optional(), linkedRefs: z.array(z.string().max(200)).max(50).optional() })
	.meta({ id: "ConversationPatch" });
export type ConversationPatch = z.infer<typeof ConversationPatch>;

/** My own settings in a conversation (Notifications in the channel menu): muted mutes its unread counts and alerts. */
export const ConversationMePatch = z.object({ muted: z.boolean() }).meta({ id: "ConversationMePatch" });
export type ConversationMePatch = z.infer<typeof ConversationMePatch>;

export const AddConversationAgentBody = z.object({ agentAccountId: z.string() }).meta({ id: "AddConversationAgentBody" });
export const ConversationAgentList = z.object({ agents: z.array(ConversationAgent) }).meta({ id: "ConversationAgentList" });

export const ConversationReactionDto = z.object({ emoji: z.string(), count: z.number().int(), mine: z.boolean() }).meta({ id: "ConversationReaction" });

/** A research doc a run read or cited (`research show` / `research cite` in its box, the `research_use` rows). */
export const ConversationRunResearch = z
	.object({ id: z.string(), title: z.string(), layer: ResearchLayer, version: z.number().int(), docId: z.string(), homeProjectId: z.string() })
	.meta({ id: "ConversationRunResearch" });
export type ConversationRunResearch = z.infer<typeof ConversationRunResearch>;

/** The run an agent's message reports, from the run index; `research` holds only docs the viewer may open. */
export const ConversationMessageRun = z
	.object({ id: z.string(), number: z.number().int(), title: z.string(), status: RunStatus, research: z.array(ConversationRunResearch) })
	.meta({ id: "ConversationMessageRun" });
export type ConversationMessageRun = z.infer<typeof ConversationMessageRun>;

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
		/** An agent's message: which agent ("Claude · Alex's agent") and what it read for this answer. */
		agent: z.object({ label: z.string(), provider: z.string(), read: z.array(z.string()) }).nullable(),
		/** The proposal card this message carries, when an agent posted one. */
		proposal: z.lazy(() => AgentProposalDto).nullable(),
		/** An agent's message: the run it reports (its turn, or the task run it started) and the research that run used. */
		run: z.lazy(() => ConversationMessageRun).nullable().optional(),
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
		/** The composer's model picker: the writer's agent account an `@agent` in this message goes to (else their active one). */
		agentAccountId: z.string().optional(),
	})
	.refine((body) => body.body.trim() !== "" || body.attachments.length > 0, "A message needs text or a file.")
	.meta({ id: "PostMessageBody" });
export type PostMessageBody = z.infer<typeof PostMessageBody>;

export const EditMessageBody = z.object({ body: z.string().min(1).max(40_000).optional(), pinned: z.boolean().optional() }).meta({ id: "EditMessageBody" });
export const ReactBody = z.object({ emoji: z.string().min(1).max(32) }).meta({ id: "ReactBody" });
export const MarkReadBody = z.object({ seq: z.number().int().min(0) }).meta({ id: "MarkReadBody" });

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

/**
 * What an agent wants to do from a conversation, waiting for a person (spec, Phase 5 items 17 and 18). `project`: a
 * project to start (the asker presses Start project). `change`: a suggested change to someone else's project, which
 * only its owner approves or declines. Nothing is made or changed before that.
 */
export const ProposalKind = z.enum(["project", "task", "change", "calendar", "message"]).meta({ id: "ProposalKind" });
export type ProposalKind = z.infer<typeof ProposalKind>;
export const ProposalState = z.enum(["proposed", "confirmed", "applied", "declined", "cancelled", "expired"]).meta({ id: "ProposalState" });
export type ProposalState = z.infer<typeof ProposalState>;

/** A project proposal's fields, as the card shows them and Start project uses them. */
export const ProjectProposal = z
	.object({
		title: z.string().trim().min(1).max(200),
		description: z.string().max(20_000).default(""),
		/** Repositories by slug, each with its checkout (Phase 2) and branch. */
		repos: z.array(z.object({ repo: z.string(), checkout: z.enum(["worktree", "direct"]).default("worktree"), branch: z.string().max(200).optional() })).max(10).default([]),
		/** Things given as context: references (`doc:…`, `task:…`, `file:…`) and "recent messages". */
		context: z.array(z.string().max(500)).max(50).default([]),
		cycle: z.string().max(200).optional(),
		task: z.string().max(200).optional(),
		reviewers: z.array(z.string().max(200)).max(20).default([]),
		/** Which agent and account it runs as: shown, chosen from the asker's own. */
		agent: z.string().max(200).default(""),
	})
	.meta({ id: "ProjectProposal" });
export type ProjectProposal = z.infer<typeof ProjectProposal>;

/** A suggested change to a project the asker does not own: what it changes, and the diff. */
export const ChangeProposal = z
	.object({
		containerId: z.string(),
		title: z.string().trim().min(1).max(200),
		what: z.enum(["spec", "tasks", "settings"]),
		summary: z.string().max(4000).default(""),
		/** A unified diff of the spec, the tasks or the settings. */
		diff: z.string().max(60_000).default(""),
	})
	.meta({ id: "ChangeProposal" });
export type ChangeProposal = z.infer<typeof ChangeProposal>;

/** A project a confirmed proposal made, as its card shows it live. */
export const ProposalProject = z.object({ id: z.string(), slug: z.string(), title: z.string(), state: z.string(), branch: z.string().nullable(), href: z.string() }).meta({ id: "ProposalProject" });
export type ProposalProject = z.infer<typeof ProposalProject>;

export const AgentProposalDto = z
	.object({
		id: z.string(),
		kind: ProposalKind,
		state: ProposalState,
		payload: z.record(z.string(), z.unknown()),
		/** The payload before the last change asked in the thread: the card shows the diff. Null until it changed. */
		previous: z.record(z.string(), z.unknown()).nullable(),
		askedBy: ConversationPerson,
		/** `change`: the project's owner, who alone approves it. */
		owner: ConversationPerson.nullable(),
		/** The viewer may press Start project / Edit / Cancel (the asker), or Approve / Decline (a change's owner). */
		mayConfirm: z.boolean(),
		mayDecide: z.boolean(),
		/** An applied change the viewer (its owner) may undo. */
		mayUndo: z.boolean(),
		/** Applied without asking, through an approval rule. */
		byRule: z.boolean(),
		/** After confirmation: the project it made, or the project a change is for. */
		project: ProposalProject.nullable(),
		createdAt: z.string(),
		decidedAt: z.string().nullable(),
	})
	.meta({ id: "AgentProposal" });
export type AgentProposalDto = z.infer<typeof AgentProposalDto>;

export const EditProposalBody = z.object({ payload: z.record(z.string(), z.unknown()) }).meta({ id: "EditProposalBody" });
export type EditProposalBody = z.infer<typeof EditProposalBody>;

/**
 * Approve a suggested change: this one (`once`), this person's changes in this thread (`thread`), all their changes to
 * this project (`project`), or ask once per thread and take the rest of it (`once_per_thread`).
 */
export const ApproveChoice = z.enum(["once", "thread", "project", "once_per_thread"]).meta({ id: "ApproveChoice" });
export type ApproveChoice = z.infer<typeof ApproveChoice>;
export const DecideProposalBody = z.object({ decision: z.enum(["approve", "decline"]), choice: ApproveChoice.default("once") }).meta({ id: "DecideProposalBody" });
export type DecideProposalBody = z.infer<typeof DecideProposalBody>;

/** A person's shared summary of their agent session on a project: other people's agents read it as context. */
export const ChatSummaryDto = z.object({ chatId: z.string(), containerId: z.string(), user: ConversationPerson, summary: z.string(), sharedAt: z.string(), mine: z.boolean() }).meta({ id: "SharedChatSummary" });
export type ChatSummaryDto = z.infer<typeof ChatSummaryDto>;
