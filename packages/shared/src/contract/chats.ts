/** Chats as they are listed and opened, and the bodies that create, send to and steer them. */
import { z } from "zod";
import { AgentTodo } from "./agent-events.ts";
import { CONTEXT_LIMIT, ContextEntity, ContextPath } from "./context.ts";
import { AgentChoice } from "./agent-accounts.ts";
import { AgentLimits, BlockRef, ChatActivity, ChatAttachment, ChatBackgroundProcess, ChatLive, ChatMessage, ChatQuestionDto, ChatQueueItem, ChatStatus, ChatSubagent, QueueReason } from "./chat-messages.ts";

const ChatPerson = z.object({ id: z.string(), name: z.string() });

/** Where a chat was started from: someone else's chat, quoted up to and including message `seq`. */
export const ChatFork = z.object({ chatId: z.string(), owner: ChatPerson.nullable(), seq: z.number().int() }).meta({ id: "ChatFork" });

/** One person's chat, as the tabs above the chat list it. */
/**
 * A block's own chat (a prototype, a stat): the block it works for and its name, on the tab `sheetId` (null: the
 * first tab). `blockId` is null for every other chat. A block's chat is not among the workspace's chat tabs.
 */
/** The kinds of scope a chat has (`ChatSummary.scope`). */
/** `workspace` is never sent any more: it stays until the web stops comparing with it. */
export const ChatScopeKind = z.enum(["workspace", "doc", "prototype", "project", "investigation", "canvas"]).meta({ id: "ChatScopeKind" });
export type ChatScopeKind = z.infer<typeof ChatScopeKind>;

const ChatBlockRef = {
	blockId: z.string().nullable(),
	/** Also set, with `blockId` null, on an investigation's chat: the investigation's tab. */
	sheetId: z.string().nullable(),
	blockTitle: z.string().nullable(),
	/** The doc it was started from (its composer); null: no doc. */
	docId: z.string().nullable(),
	/** What the chat is about: it reads that item only. `workspace` chats are context aware wherever the person is. */
	scope: ChatScopeKind,
	/** The item of that scope (project id, block id, canvas or investigation tab, doc id); null for the workspace. */
	scopeId: z.string().nullable(),
};

/** How a block's chat is doing, for the block itself: "Working" with what the agent does right now. */
export const BlockChatState = z
	.object({
		blockId: z.string(),
		/** The tab the block is on; null: the first tab. */
		sheetId: z.string().nullable(),
		chatId: z.string(),
		title: z.string().nullable(),
		status: ChatStatus,
		/** A message waits or a turn runs: the block shows Working, also before `status` says `running`. */
		working: z.boolean(),
		/** What the agent is doing right now ("Reading schema.ts"); null when it does not work. */
		caption: z.string().nullable(),
		/** What the agent asked and waits for an answer to (`status` is `awaiting_input`); empty otherwise. The block shows them and where to answer. */
		questions: z.array(ChatQuestionDto),
	})
	.meta({ id: "BlockChatState" });
export type BlockChatState = z.infer<typeof BlockChatState>;

/** Opens a block's chat, made on the way when the block has none. */
export const OpenBlockChatBody = z
	.object({
		blockId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
		/** The tab the block is on; null or absent: the first tab. */
		sheetId: z.string().max(40).nullable().optional(),
		/** The block's name, shown as the chat's title. */
		title: z.string().trim().max(200).optional(),
	})
	.meta({ id: "OpenBlockChatBody" });

export const ChatSummary = z
	.object({
		id: z.string(),
		workspaceId: z.string(),
		containerId: z.string().nullable(),
		/** Whose chat it is: only they write in it. Null when that person's account is gone. */
		owner: ChatPerson.nullable(),
		/** `child`, `second_opinion`: hangs off `parentChatId`, and is listed under it (`GET /v1/chats/{id}/children`), not among the place's chats. */
		kind: z.enum(["main", "child", "second_opinion"]).optional(),
		parentChatId: z.string().nullable().optional(),
		stepId: z.string().nullable().optional(),
		sourceSeq: z.number().int().nullable().optional(),
		forkedFrom: ChatFork.nullable(),
		...ChatBlockRef,
		/** What the tab is called: the start of its first message (a block's chat: the block's name). Null while nothing was written. */
		title: z.string().nullable(),
		status: ChatStatus,
		/** How many messages it has. */
		messages: z.number().int(),
		lastActivityAt: z.string(),
		createdAt: z.string(),
	})
	.meta({ id: "ChatSummary" });
export type ChatSummary = z.infer<typeof ChatSummary>;

export const Chat = z
	.object({
		id: z.string(),
		workspaceId: z.string(),
		containerId: z.string().nullable(),
		owner: ChatPerson.nullable(),
		/** `child`, `second_opinion`: hangs off `parentChatId`, and is listed under it (`GET /v1/chats/{id}/children`), not among the place's chats. */
		kind: z.enum(["main", "child", "second_opinion"]).optional(),
		parentChatId: z.string().nullable().optional(),
		stepId: z.string().nullable().optional(),
		sourceSeq: z.number().int().nullable().optional(),
		forkedFrom: ChatFork.nullable(),
		...ChatBlockRef,
		status: ChatStatus,
		messages: z.array(ChatMessage),
		/** True when older messages exist. */
		hasMore: z.boolean(),
		queue: z.array(ChatQueueItem),
		live: ChatLive.nullable(),
		/** "Open in terminal" was asked while a turn runs: the terminal session opens once the turn is over. */
		terminalPending: z.boolean().optional(),
		/** Work the agent left running in the box, followed until it ends (ended and stopped ones stay listed until the agent resumes). */
		background: z.array(ChatBackgroundProcess),
		title: z.string().nullable(),
		/** The items and automations it is attached to. */
		attached: z.array(ChatAttachment),
	})
	.meta({ id: "Chat" });
export type Chat = z.infer<typeof Chat>;

/** A doc given as context: the whole of it, or only the parts under these headings (each up to the next heading of its level or higher). */
export const ChatContextDoc = z
	.object({
		docId: z.string().regex(/^doc_[0-9a-z]{6,40}$/),
		whole: z.boolean(),
		/** Heading texts, as written; used when `whole` is false. */
		sections: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
	})
	.meta({ id: "ChatContextDoc" });
export type ChatContextDoc = z.infer<typeof ChatContextDoc>;

/**
 * Something of the workspace attached to a message from outside the chat's place: a project, a goal, a repository, or
 * a doc, canvas, block or chat that lives elsewhere. The agent is told of it as a reference (what it is, its state, its
 * address), never as part of the place. A project, goal or repository is looked up in the chat's workspace; anything else
 * is named by its label.
 */
export const ChatContextLink = z
	.object({
		kind: z.enum(["project", "goal", "repo", "doc", "canvas", "block", "prototype", "chat", "research", "monitor", "file"]),
		id: z.string().min(1).max(200),
		label: z.string().trim().max(200),
		/** Where it was found: "Docs", "Projects". */
		from: z.string().trim().max(40).optional(),
	})
	.meta({ id: "ChatContextLink" });
export type ChatContextLink = z.infer<typeof ChatContextLink>;

/** The composer's prototype mode: what is made, how many directions, how finished, and which extra states (`prototypePrefsText`). */
export const PrototypePrefs = z
	.object({
		kind: z.enum(["web", "mobile", "tablet", "dashboard", "desktop", "landing", "email", "slides"]).optional(),
		directions: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
		look: z.enum(["wireframe", "product", "polished"]).optional(),
		also: z.array(z.enum(["empty", "errors", "loading", "dialogs"])).max(4).optional(),
	})
	.meta({ id: "PrototypePrefs" });
export type PrototypePrefs = z.infer<typeof PrototypePrefs>;

/** A doc id, as `ChatContextDoc.docId`. */
const DocRefId = z.string().regex(/^doc_[0-9a-z]{6,40}$/);

/**
 * `POST /v1/workspaces/{ws}/chats`: a new chat, stored with the doc it was started from (a doc's composer). `sheetId`:
 * the document that doc is kept in when it is not the workspace's own (one kept apart): the chat goes with it.
 */
export const CreateChatBody = z
	.object({ docId: DocRefId.optional(), sheetId: z.string().max(40).optional(), title: z.string().trim().max(200).optional() })
	.meta({ id: "CreateChatBody" });
export type CreateChatBody = z.infer<typeof CreateChatBody>;

/** What was linked to a project from its chat since the chat's last message: block ids and repository full names. */
export const ChatAdded = z
	.object({ blockIds: z.array(z.string().max(200)).max(50).default([]), repos: z.array(z.string().max(200)).max(20).default([]) })
	.meta({ id: "ChatAdded" });
export type ChatAdded = z.infer<typeof ChatAdded>;

/**
 * Where the person is when they send a message: the page, the item on it and, on a canvas, the tab. Sent with every
 * message of a workspace chat, so the agent is told the place this message was written in, not the one the chat began in.
 */
export const ChatPlace = z
	.object({
		// "studio" and "canvas" are pages that were removed: an open tab of an older app may still send them.
		page: z.enum(["workspace", "docs", "doc", "prototypes", "prototype", "projects", "project", "investigate", "investigation", "canvas", "monitors", "files", "studio", "other"]),
		/** The item the page shows: a doc id, a prototype block id, a project slug. */
		id: z.string().max(200).optional(),
		/** The canvas tab (sheet) on screen; null: the first tab. */
		sheetId: z.string().max(40).nullable().optional(),
		/** The name of the canvas tab on screen. */
		tab: z.string().max(200).optional(),
		/** What the person sees the item called. */
		title: z.string().max(300).optional(),
	})
	.meta({ id: "ChatPlace" });
export type ChatPlace = z.infer<typeof ChatPlace>;

/** The most a chat message may hold, in characters. A composer attaches longer pasted text as a file. */
export const CHAT_TEXT_MAX = 20_000;

export const SendChatBody = z
	.object({
		text: z.string().trim().min(1).max(CHAT_TEXT_MAX),
		/** Deprecated: give blocks as `context`. Canvas blocks to use as context; empty or absent means what the sender's default context says (`Preferences.context`). */
		contextBlockIds: z.array(z.string()).max(50).optional(),
		/** The sheet of the workspace canvas that is open: the blocks above are its. Null or absent: the first sheet. Ignored in a project. */
		sheetId: z.string().max(40).nullable().optional(),
		/** Context blocks of any tab, beside `contextBlockIds`: each is read from its own tab's document (one the sender may open). Ignored in a project. */
		blocks: z.array(BlockRef).max(50).optional(),
		/** Paths under the workspace home (`.yard/attachments/…`, `uploads/…`), or `~/workspace/…` paths picked in the explorer. */
		attachments: z.array(z.string().max(1100)).max(100).default([]),
		/** The page the message was written on, when the agent should know: on Quick start it is told the steps and how to do one. */
		place: z.enum(["quick-start"]).optional(),
		/** Monitors of the workspace to give as context without a board block (`flw_…`, `cmon_…`, `menv_…`): each is described to the agent with its linked files that changed. Ignored in a project and in a block's chat. */
		monitorIds: z.array(z.string().max(40)).max(10).optional(),
		/**
		 * Stats to give as context (Insights), by card id (`icrd_…`): the agent gets each one's title, approved query and
		 * last result. The values of columns set to "Only people" are left out by the API, and the answer ends with a line
		 * the API adds that says what was read and what was not. Ignored in a project and in a block's chat.
		 */
		statIds: z.array(z.string().max(64)).max(50).optional(),
		/** Every stat of the workspace the sender may open, instead of `statIds`. */
		allStats: z.boolean().optional(),
		/**
		 * "Draft monitors": the turn drafts monitors for these repositories (directory names under `repos/`) and kinds on
		 * the tab `sheetId` names. The agent gets the fixed instructions with the turn; the chat shows one sentence
		 * ("Draft monitors for atlas: flows, on Dev, tab Monitors.") and the person's optional line (`note`), which replace `text`. Ignored in a project.
		 */
		draftMonitors: z
			.object({ repos: z.array(z.string().regex(/^[A-Za-z0-9._-]{1,100}$/)).min(1).max(20), kinds: z.array(z.enum(["flow", "cron", "environment"])).min(1).max(3), note: z.string().trim().max(500).optional() })
			.optional(),
		/** Where the person is as they send this message (page, item, canvas tab). Told to the agent each time; never stored as the chat's home. */
		location: ChatPlace.optional(),
		/** The doc the message was written in: a chat with no doc yet is stored with it (the first message wins), in the document `sheetId` names when that holds docs. */
		docId: DocRefId.optional(),
		/** Docs given as context: their Markdown, and the blocks they place. Ignored in a project. */
		contextDocs: z.array(ChatContextDoc).max(20).optional(),
		/** Things attached from outside the chat's place, as links: told to the agent as references, in any chat. */
		contextLinks: z.array(ChatContextLink).max(20).optional(),
		/**
		 * Things given as context (a doc, a block of any tab, a canvas, a file, a repository, a monitor, a stat): each is
		 * resolved with everything it depends on into the files the agent reads. The fields above are the older forms of
		 * the same and are read into this list (`entitiesOfBody`).
		 */
		context: z.array(ContextEntity).max(CONTEXT_LIMIT).optional(),
		/** Files given as context by their paths under the workspace home: each is the thing it is (a note, a doc, a prototype), resolved the same way. */
		contextPaths: z.array(ContextPath).max(CONTEXT_LIMIT).optional(),
		/** The composer's prototype mode: told to the agent as one line ("For this run: …"). */
		prototypePrefs: PrototypePrefs.optional(),
		/**
		 * A project chat only: the blocks and repositories (full names) linked to the project from the chat since its
		 * last message. The turn names them as newly added, so the agent acts on them.
		 */
		added: ChatAdded.optional(),
		/**
		 * A project chat only: the diff comment threads this message sends to the agent ("Send to <agent>"). Each is
		 * recorded as sent, with the chat and the queued message; threads not of this project are refused.
		 */
		commentThreads: z.array(z.string().max(40)).max(100).optional(),
		...AgentChoice.shape,
	})
	.meta({ id: "SendChatBody" });

/**
 * `POST /v1/chats/{id}/continue`: "Summarize and continue" on someone else's chat. The caller's agent summarizes it,
 * on the caller's own account, into a new chat of theirs; `text` is sent there after the summary.
 */
export const ContinueChatBody = z
	.object({
		/** The first message of the new chat, sent after the summary. */
		text: z.string().trim().min(1).max(CHAT_TEXT_MAX).optional(),
		...AgentChoice.shape,
	})
	.meta({ id: "ContinueChatBody" });
export type ContinueChatBody = z.infer<typeof ContinueChatBody>;

/** The caller's new chat, started from the summary. */
export const ContinueChatResult = z.object({ chat: Chat }).meta({ id: "ContinueChatResult" });
export type ContinueChatResult = z.infer<typeof ContinueChatResult>;

/**
 * `POST /v1/chats/{id}/terminal`: the chat's agent as its own CLI in a terminal session, at the terminal's size. The
 * agent is the one the chat's CLI session is of unless another is chosen (Claude Code or Codex).
 */
export const OpenChatTerminalBody = z
	.object({
		cols: z.number().int().min(20).max(500).optional(),
		rows: z.number().int().min(5).max(300).optional(),
		...AgentChoice.shape,
	})
	.meta({ id: "OpenChatTerminalBody" });
export type OpenChatTerminalBody = z.infer<typeof OpenChatTerminalBody>;

/**
 * The terminal to attach to (`/ws/terminals/{terminalId}`). `pending` (with no terminal yet): a headless turn runs,
 * and the terminal session opens once it is over, carrying the same conversation on (`Chat.terminalPending`).
 */
export const ChatTerminal = z.object({ terminalId: z.string().nullable(), pending: z.boolean().optional() }).meta({ id: "ChatTerminal" });
export type ChatTerminal = z.infer<typeof ChatTerminal>;

/** `PATCH /v1/chats/{id}/queue/{item}`: new words for a message that waits in the queue. It keeps its place. */
export const EditQueuedBody = z.object({ text: z.string().trim().min(1).max(CHAT_TEXT_MAX) }).meta({ id: "EditQueuedBody" });

/** What `chat.delta` carries. */
export type ChatDelta =
	| { chatId: string; turnId: string; kind: "text"; text: string }
	/**
	 * The reply so far, whole: a finished block took the place of the text streamed for it, which differed (a
	 * terminal session streams what its TUI draws: Markdown rendered and wrapped).
	 */
	| { chatId: string; turnId: string; kind: "rewrite"; text: string }
	| { chatId: string; turnId: string; kind: "tool"; activity: ChatActivity }
	| { chatId: string; turnId: string; kind: "subagent"; subagent: ChatSubagent }
	| { chatId: string; turnId: string; kind: "todos"; todos: AgentTodo[] }
	| { chatId: string; turnId: string; kind: "queued"; position: number; reason: QueueReason; cpuPercent: number | null; memPercent: number | null }
	| { chatId: string; turnId: string; kind: "started"; canSteer: boolean }
	/** A message was steered into the turn: the reply so far is a message of its own now, the live one starts again. */
	| { chatId: string; turnId: string; kind: "split" }
	/** The CLI of the chat's terminal session started or finished answering. */
	| { chatId: string; turnId: string; kind: "terminal"; busy: boolean };

/**
 * `agent.limits` on the person's own channel (`user:<id>`): the plan limits of their account changed during a turn of
 * this chat. Never sent to the workspace: only the account's owner sees them.
 */
export type ChatLimitsEvent = { chatId: string; limits: AgentLimits };
