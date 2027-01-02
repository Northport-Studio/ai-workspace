import type { AgentProvider, RemoteSessionCard } from "@yard/shared/contract";
import type { ChatStepRun, ChatAction, ChatContextLink, ChatFromChat, ChatPlace, ChatContextDoc, ChatFiledAction, ContextEntity, PrototypePrefs } from "@yard/shared/contract";
import type { ChatActivity, ChatAttachment, ChatBackgroundProcess, ChatContextRef, ChatFollowUp, ChatGitEvent, ChatLoadNotice, ChatMemoryNotice, ChatProjectRef, ChatResourcesNotice, ChatSubagent, ChatTurnUsage, ChatUsageNotice } from "@yard/shared/contract";
import type { ChatFinding, ChatQuestion } from "@yard/shared/chat";
import { sql } from "drizzle-orm";
import { type AnyPgColumn, boolean, index, integer, jsonb, pgTable, text, unique, uniqueIndex } from "drizzle-orm/pg-core";
import { agentProvider, createdAt, id, ts } from "./_columns.ts";
import { agentAccount, crewRule, workspaceAgent } from "./agent.ts";
import { user } from "./auth.ts";
import { container } from "./item-work.ts";
import { canvasSheet, workspace } from "./project.ts";
import { item } from "./item.ts";

/** Chats: one person's conversation with an agent, its messages and its queue. */

/**
 * One person's conversation with an agent, in the workspace or in a container.
 * Every chat belongs to one person and runs on their agent account: providers
 * do not allow one chat session to be shared. Anyone with access reads every
 * chat; writing into someone else's starts a new chat of your own that quotes
 * theirs (`forkedFromId`, up to and including message `forkedSeq`).
 */
export const chat = pgTable(
	"chat",
	{
		id: id("cht"),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspace.id, { onDelete: "cascade" }),
		containerId: text("container_id").references(() => container.id, { onDelete: "cascade" }),
		/** The item this belongs to: its box's (beside `container_id`), or the one a chat in the project's folder was last attached to (`lib/chat/attach.ts`), which outlives it. */
		itemId: text("item_id").references(() => item.id, { onDelete: "set null" }),
		/** Whose chat this is. Null only for chats from before chats had owners, until boot assigns them one, or when the person was deleted. */
		userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
		forkedFromId: text("forked_from_id").references((): AnyPgColumn => chat.id, { onDelete: "set null" }),
		forkedSeq: integer("forked_seq"),
		/**
		 * A block's own chat (a prototype, a stat): the block it works for, on the tab `sheetId` (null: the first tab,
		 * the workspace canvas itself). One open chat per block; it is not listed among the workspace's chat tabs.
		 * `blockTitle` is the block's name when the chat was last opened, for the panel's title.
		 */
		blockId: text("block_id"),
		sheetId: text("sheet_id").references(() => canvasSheet.id, { onDelete: "cascade" }),
		blockTitle: text("block_title"),
		/** The doc the chat was started from (its composer); null: no doc. */
		docId: text("doc_id"),
		/**
		 * What the chat is about, set when it is made for one canvas (`canvas`, with `sheetId` the canvas), or for a doc kept
		 * in a document of its own (`doc`, with `sheetId` that document's sheet, one kept apart: the chat goes with it).
		 * Null: read from the columns above (`chatScopeOf`): a project's, a block's, an investigation's, a doc's, else the
		 * workspace's. `conversation`: a person's agent asked in a direct message or a channel (`conversationId`); a project's
		 * conversation uses the person's chat of that project instead.
		 */
		scope: text("scope", { enum: ["canvas", "doc", "conversation"] }),
		/** `scope = conversation`: the conversation the agent was asked in. No foreign key (the schemas import each other the other way). */
		conversationId: text("conversation_id"),
		/** `terminal`: the agent runs as its own CLI in a terminal session (`turnId` is that session's). */
		status: text("status", { enum: ["idle", "running", "awaiting_input", "error", "background", "terminal"] }).notNull().default("idle"),
		/** The turn running in this chat, while one runs: after an API restart it is carried on from here. */
		turnId: text("turn_id"),
		/**
		 * Work the chat's turns left running in the box, followed until it ends; then the agent resumes. Ended and
		 * stopped entries stay until that turn starts. `mode` and `userId`: what the resume runs as.
		 */
		background: jsonb("background").$type<StoredBackground[]>().notNull().default([]),
		/**
		 * The agent CLI's own session of this chat (its transcript is kept in the box, per chat): the next turn, or a
		 * terminal, resumes it while it runs on the same provider and account. Another model's or account's turn starts
		 * a session of its own.
		 */
		cliSession: jsonb("cli_session").$type<ChatCliSession>(),
		/** Per workspace agent and account (`agentKey`): the CLI session it has, and the last message of this chat it has seen. */
		cliSessions: jsonb("cli_sessions").$type<Record<string, ChatSessionSeen>>(),
		/** A child thread or a second opinion: the chat it hangs off, and the message of that chat it branched from. */
		parentChatId: text("parent_chat_id").references((): AnyPgColumn => chat.id, { onDelete: "cascade" }),
		kind: text("kind", { enum: ["main", "child", "second_opinion"] }).notNull().default("main"),
		/** The step of a proposed plan it runs. */
		stepId: text("step_id"),
		sourceSeq: integer("source_seq"),
		/** Makes a retried delegation return the same child. */
		requestKey: text("request_key"),
		/**
		 * A child that runs on another computer of the org (plan 20, `yard agent call` for an agent that needs one): its
		 * turns go to that runner, in a folder of its own there (`sessions/<chat id>`), and the parent's card follows them.
		 */
		remoteSession: jsonb("remote_session").$type<ChatRemoteSession>(),
		nextSeq: integer("next_seq").notNull().default(1),
		/** Its owner closed it (or cleared it, which starts a fresh one): no tab, nothing more is written in it. The messages stay. */
		closedAt: ts("closed_at"),
		createdAt: createdAt(),
	},
	(t) => [
		index("chat_scope_idx").on(t.workspaceId, t.containerId, t.userId),
		index("chat_doc_idx").on(t.workspaceId, t.docId),
		// One open chat per block of a tab.
		uniqueIndex("chat_block_idx").on(t.workspaceId, sql`coalesce(${t.sheetId}, '')`, t.blockId).where(sql`${t.blockId} is not null and ${t.closedAt} is null`),
		// Two calls of one retried delegation race for this.
		uniqueIndex("chat_request_key_idx").on(t.parentChatId, t.requestKey).where(sql`${t.requestKey} is not null`),
		index("chat_parent_idx").on(t.parentChatId),
	],
);

/** The CLI session a chat carries on (`chat.cliSession`). `accountId` null: the account was the provider's default (the fake agent). */
export interface ChatCliSession {
	provider: string;
	accountId: string | null;
	sessionId: string;
}

/** A child that works on another computer (`chat.remoteSession`): where, and the card in its parent that follows it. */
export interface ChatRemoteSession {
	runnerId: string;
	runnerName: string;
	/** The agent's name, as the card shows it. */
	agent: string;
	/** The parent's message that is the card; null until it is posted. */
	cardMessageId: string | null;
	/** The session's folder as the box sees it, once the runner made it. */
	folder: string | null;
	gpu?: boolean;
	kvm?: boolean;
	/**
	 * The computer's permission prompt for this session (`remote_run` `runId`, `needKey` "session"): nothing is sent
	 * there while `waiting`; `refused` when it was denied or nobody answered. Absent on sessions from before it.
	 */
	permission?: { runId: string; state: "waiting" | "allowed" | "refused"; why?: string };
	/** The worktrees packed for the prompt (under this chat's id): the first turn sends these, as the prompt showed them. */
	packed?: { repo: string; sha: string }[];
	/** The time limit the prompt showed: a turn of the session running longer is stopped. */
	timeoutMinutes?: number;
}

/** What one workspace agent and account has of a chat: its CLI session, and how far it read (`chat.cliSessions`). */
export interface ChatSessionSeen {
	provider: string;
	accountId: string | null;
	agentId: string | null;
	sessionId: string | null;
	seq: number;
	/** The plan's phase (`.yard/progress.md`'s `current_phase`) the session started in: a new phase starts a new session. */
	phase?: number | null;
}

/** A `chat.background` entry: the process as the chat shows it, and the kind of turn (and person) that left it. */
export type StoredBackground = ChatBackgroundProcess & { mode: TurnMode; userId: string };

/** What the "Draft monitors" dialog chose: repositories (directory names under `repos/`), kinds, and the person's optional line. */
export interface DraftMonitorsChoice {
	repos: string[];
	kinds: ("flow" | "cron" | "environment")[];
	note?: string;
}

export interface ChatMessageMeta {
	context?: ChatContextRef[];
	/** A user message sent from the "Draft monitors" dialog: a retry gives the agent the same instructions. */
	draftMonitors?: DraftMonitorsChoice;
	/** A user message that named monitors as context (they are in `context` too): a retry names them again. */
	monitorIds?: string[];
	/** A user message that gave stats as context (Insights): a retry gives them again. */
	statIds?: string[];
	allStats?: boolean;
	attachments?: string[];
	activity?: ChatActivity[];
	/** The subagents an agent message's turn handed work to. */
	subagents?: ChatSubagent[];
	questions?: ChatQuestion[];
	actions?: ChatAction[];
	/** Feedback ids sent from this message's actions. */
	feedbackSent?: string[];
	/** Projects created from this message's spec actions, oldest first. */
	specsCreated?: { index: number; containerId: string }[];
	/** Apps saved from this message's app actions, oldest first (saving a card again appends another entry). */
	appsSaved?: { index: number; layer: "workspace" | "project"; containerId: string | null; name: string; savedBy: string; at: string }[];
	/** Indexes of app actions the person skipped. */
	appsSkipped?: number[];
	/** Monitors created from this message's monitor actions, and the indexes skipped. */
	monitorsCreated?: { index: number; monitor: "flow" | "cron" | "environment"; id: string; createdBy: string; at: string }[];
	monitorsSkipped?: number[];
	/** `interrupted`: cut off by its runner going away and not carried on by itself; Resume continues it. `code` / `runnerId`: what stopped a turn before it started (`vault_missing`, …) and the runner it concerns. */
	error?: { message: string; auth: boolean; interrupted?: boolean; accountId?: string; code?: string; runnerId?: string };
	cancelled?: boolean;
	/** Agent messages: the turn they came from (a continuation points its `resumesTurnId` at it). */
	turnId?: string;
	/** Agent messages: what the turn used, as its CLI reported it. */
	turnUsage?: ChatTurnUsage;
	/** Agent messages: the `agent_limit_snapshot` key of the account the turn ran with (never shown). */
	limitsKey?: string;
	agent?: { provider: AgentProvider; model: string | null };
	/** What kind of turn produced or was asked for by this message. */
	mode?: TurnMode;
	/** Agent messages: the steps it proposes (`chat-steps`), as they stand; and what it found (`chat-findings`). */
	steps?: ChatStepRun[];
	findings?: ChatFinding[];
	/** A system line saying another agent or account takes the chat on, told what it has not seen. */
	handoff?: { to: string; messages: number };
	/** A system line for "Ask another agent": its child chat and where it stands. Not told to the first agent. */
	secondOpinion?: { chatId: string; state: "asked" | "answered" | "sent" | "dismissed" };
	/** A system line about a child this chat started. */
	childChat?: { chatId: string; title: string };
	/** That child works on another computer: its live card (plan 20), rewritten as its turns go. */
	remoteSession?: RemoteSessionCard;
	actionVersion?: { actionId: string; versionId: string; title: string; branch: string; files: { path: string; added: number; removed: number }[]; problems: string[] };
	actionRun?: { actionId: string; runId: string; title: string; toolName: string; params: Record<string, string> };
	/** A system line saying an agent-to-agent exchange stopped at the workspace's limit. */
	turnLimit?: number;
	/** A system line saying a rule fell through to the next agent or account, and who was walked past. */
	crewFallthrough?: { to: string; skipped: { name: string; why: "disabled" | "signed_out" | "out_of_usage" | "no_account" }[] };
	/**
	 * A system line Yard posted when it carried a turn on (interrupted, background ended, processes stopped), or an agent
	 * reply cut off and carried on by itself: Retry looks past both.
	 */
	resume?: boolean;
	/** A system line about the project's branches: a push, a pull request opened, merged or closed. */
	git?: ChatGitEvent;
	/** A system line about the runner's load: the turn waits for it, it started, or the workspace was paused or restarted. */
	load?: ChatLoadNotice;
	/** A system line saying the agent account ran out of AI usage: its turns wait until `resetsAt`, or until resumed. */
	usage?: ChatUsageNotice;
	/** A user message pushed into a running turn rather than starting one. */
	steered?: boolean;
	/** Typed into the agent's terminal session rather than sent from the chat; on a system line, about that session. */
	via?: "terminal";
	/** An agent message that is the reply so far of a turn that goes on (a message was steered into it). */
	continued?: boolean;
	/** A system line saying someone other than whoever wrote last carried the chat on, on their own agent account. */
	handover?: { userId: string };
	/** A system line saying the kernel ended a command in the box for memory. Told to the agent in the next turn's history. */
	memory?: ChatMemoryNotice;
	resources?: ChatResourcesNotice;
	/** A system line linking to a follow-up project an agent created from this chat (`yard project create`). */
	followUp?: ChatFollowUp;
	/** A system line: the chat made, or was attached to, this item or automation. */
	attached?: ChatAttachment & { verb: "made" | "attached" };
	/** A user message another project's agent sent (`yard project message`): that project. */
	fromProject?: ChatProjectRef;
	/** A system line saying an agent of this chat sent a message to another project: which one. */
	sentTo?: ChatProjectRef;
	/** A user message another chat's agent sent (`yard chat message`): that chat. */
	fromChat?: ChatFromChat;
	/** A user message that gave docs as context, or chose a prototype run's preferences: a retry gives them again. */
	contextDocs?: ChatContextDoc[];
	/** Things attached from outside the chat's place, as links: a retry gives them again. */
	contextLinks?: ChatContextLink[];
	/** Things and files given as context (`context`, `contextPaths` of the message): a retry gives them again. */
	given?: ContextEntity[];
	givenPaths?: string[];
	prototypePrefs?: PrototypePrefs;
	/** Agent messages of a turn in the workspace's docs: what it filed into the library's folders. */
	filed?: ChatFiledAction;
}

export type TurnMode = "chat" | "spec-draft" | "implement";

export const chatMessage = pgTable(
	"chat_message",
	{
		id: id("msg"),
		chatId: text("chat_id")
			.notNull()
			.references(() => chat.id, { onDelete: "cascade" }),
		seq: integer("seq").notNull(),
		role: text("role", { enum: ["user", "agent", "system"] }).notNull(),
		userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
		text: text("text").notNull(),
		meta: jsonb("meta").$type<ChatMessageMeta>().notNull().default({}),
		/** Agent messages: the workspace's agent that wrote it, the rule that picked it, and the effort it ran at. */
		workspaceAgentId: text("workspace_agent_id").references((): AnyPgColumn => workspaceAgent.id, { onDelete: "set null" }),
		ruleId: text("rule_id").references((): AnyPgColumn => crewRule.id, { onDelete: "set null" }),
		effort: text("effort"),
		/** An agent-to-agent card: who it is from, and who it is for. */
		fromAgentId: text("from_agent_id").references((): AnyPgColumn => workspaceAgent.id, { onDelete: "set null" }),
		toAgentId: text("to_agent_id").references((): AnyPgColumn => workspaceAgent.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [unique("chat_message_seq").on(t.chatId, t.seq)],
);

/** Messages waiting for the agent to be free. Drained first in, first out. */
export const chatQueue = pgTable(
	"chat_queue",
	{
		id: id("que"),
		chatId: text("chat_id")
			.notNull()
			.references(() => chat.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		text: text("text").notNull(),
		mode: text("mode", { enum: ["chat", "spec-draft", "implement"] }).notNull().default("chat"),
		contextBlockIds: jsonb("context_block_ids").$type<string[]>().notNull().default([]),
		/** Context blocks of other tabs than `sheetId`, each read from its own tab's document (`sheetId` null: the first tab). */
		contextBlocks: jsonb("context_blocks").$type<{ sheetId: string | null; blockId: string }[]>().notNull().default([]),
		/** The sheet the message was sent from (its context comes from there); null: the workspace canvas, or a project. */
		sheetId: text("sheet_id"),
		attachments: jsonb("attachments").$type<string[]>().notNull().default([]),
		provider: agentProvider(),
		model: text("model"),
		effort: text("effort"),
		/** Set on an item Yard queued itself to carry on a turn that was cut off: the turn it continues. */
		resumesTurnId: text("resumes_turn_id"),
		/** Held while its agent account is out of AI usage: the `agent_usage_limit` key. Nothing after it in its chat runs meanwhile. */
		heldBy: text("held_by"),
		/** The `item_queue` entry a Start work made this message from (W4); not a foreign key, `item_queue` lives in item.ts. */
		itemQueueId: text("item_queue_id"),
		/** Sent by another project's agent (`yard project message`): that project. A turn it starts never wakes another agent. */
		fromContainerId: text("from_container_id").references(() => container.id, { onDelete: "set null" }),
		/** The page the message was written on, when the agent is told about it: `quick-start`. */
		place: text("place", { enum: ["quick-start"] }),
		/** Sent by another chat's agent (`yard chat message`): that chat. A turn it starts never wakes another chat. */
		fromChat: jsonb("from_chat").$type<ChatFromChat>(),
		/** Where the person was when they sent it (page, item, canvas tab): the prompt says so for this message only. */
		location: jsonb("location").$type<ChatPlace>(),
		/** Sent from the "Draft monitors" dialog: what it chose. The turn's prompt carries the instructions for it; `text` is the one sentence the chat shows. */
		draftMonitors: jsonb("draft_monitors").$type<DraftMonitorsChoice>(),
		/** Monitors named as context without a block ("Ask the agent to check"): their own ids. */
		monitorIds: jsonb("monitor_ids").$type<string[]>().notNull().default([]),
		/** Stats given as context (Insights): their card ids, or every stat the sender may open (`allStats`). */
		statIds: jsonb("stat_ids").$type<string[]>().notNull().default([]),
		allStats: boolean("all_stats").notNull().default(false),
		/** Changes of the review digest (a feature since removed) asked about: no longer written; kept with its data until dropping it is decided. */
		reviewChanges: jsonb("review_changes").$type<{ repo: string; changeId: string }[]>().notNull().default([]),
		/** Docs given as context: each one whole, or only the parts under some of its headings. */
		contextDocs: jsonb("context_docs").$type<ChatContextDoc[]>(),
		/** Unused: extra canvases (sheets) were removed. Kept until a migration drops it. */
		contextCanvases: jsonb("context_canvases").$type<{ sheetId: string }[]>(),
		/** Things attached from outside the chat's place, as links: told to the agent as references. */
		contextLinks: jsonb("context_links").$type<ChatContextLink[]>(),
		/** Things given as context (`ContextEntity`) and files given by their paths: resolved into the files the agent reads. */
		context: jsonb("context").$type<ContextEntity[]>(),
		contextPaths: jsonb("context_paths").$type<string[]>(),
		/** The composer's prototype mode for this run, told to the agent as one line. */
		prototypePrefs: jsonb("prototype_prefs").$type<PrototypePrefs>(),
		/** A project chat: the blocks and repositories linked from the chat since its last message, named to the agent as newly added. */
		added: jsonb("added").$type<{ blockIds: string[]; repos: string[] }>(),
		/** The workspace's agent asked for, the sender's account asked for, and the rule asked for or that picked it. Unset: the resolver chooses when the turn starts. */
		workspaceAgentId: text("workspace_agent_id").references((): AnyPgColumn => workspaceAgent.id, { onDelete: "set null" }),
		accountId: text("account_id").references((): AnyPgColumn => agentAccount.id, { onDelete: "set null" }),
		ruleId: text("rule_id").references((): AnyPgColumn => crewRule.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [index("chat_queue_chat_idx").on(t.chatId, t.createdAt), index("chat_queue_held_idx").on(t.heldBy)],
);
