/*
 * Stand-ins for the org's Chat (W38) and an agent DM (W37) in the catalog: a seeded `ChatSystem` with a channel, a
 * thread and a DM open, and an `AgentDmSystem` with a stand-in controller. Nothing here calls the API.
 */
import type { ConversationDto, ConversationMessageDto } from "@yard/shared/contract";
import type { ChatController } from "#lib/chat/chat.svelte.ts";
import { AgentDmSystem } from "#lib/chat-web/agent-dm.svelte.ts";
import { ChannelSearch } from "#lib/chat-web/channel-search.svelte.ts";
import { ChatSystem } from "#lib/chat-web/chat.svelte.ts";
import { MessageStream } from "#lib/chat-web/message-stream.svelte.ts";

const ME = { id: "u-me", name: "Mira Holm", image: null };
const HANNAH = { id: "u-h", name: "Hannah Lee", image: null };
const OSKAR = { id: "u-o", name: "Oskar Berg", image: null };
const PROJECTS = [
	{ id: "p1", key: "SHED", name: "Garden shed", hue: 3 },
	{ id: "p2", key: "WEB", name: "Website", hue: 6 },
];
const noop = () => {};

const conv = (over: Partial<ConversationDto>): ConversationDto =>
	({ id: "c", workspaceId: "p1", kind: "channel", name: "shed", containerId: null, members: [ME, HANNAH, OSKAR], lastSeq: 9, lastReadSeq: 9, unread: 0, muted: false, lastMessageAt: "2026-12-30T09:40:00Z", createdAt: "2026-12-01T10:00:00Z", visibility: "members", ...over }) as ConversationDto;

const msg = (seq: number, author: typeof ME, body: string, over: Partial<ConversationMessageDto> = {}): ConversationMessageDto => ({
	id: `m${seq}`,
	conversationId: "c-shed",
	seq,
	author,
	body,
	attachments: [],
	threadRootId: null,
	alsoInChannel: false,
	replies: 0,
	reactions: [],
	byAgent: false,
	agent: null,
	proposal: null,
	pinnedAt: null,
	editedAt: null,
	deletedAt: null,
	createdAt: `2026-12-30T09:${String(10 + seq * 3).padStart(2, "0")}:00Z`,
	...over,
});

const CONVERSATIONS = [
	conv({ id: "c-shed", name: "shed", unread: 0, visibility: "project" }),
	conv({ id: "c-roof", visibility: "project", name: "roof-and-gutters", unread: 3, lastSeq: 12, lastReadSeq: 9 }),
	conv({ id: "c-web", workspaceId: "p2", visibility: "client_shared", name: "launch", unread: 0 }),
	conv({ id: "c-all", workspaceId: undefined, name: "general", unread: 1, lastSeq: 4, lastReadSeq: 3 }),
	conv({ id: "c-dm", kind: "dm", workspaceId: undefined, name: "Hannah Lee", members: [ME, HANNAH], unread: 2, lastSeq: 2, lastReadSeq: 0 }),
] as ConversationDto[];

const CHANNEL = [
	msg(1, HANNAH, "The timber came this morning. 38×63 for the frame, as we said.", { reactions: [{ emoji: "👍", count: 2, mine: true }] }),
	msg(2, OSKAR, "Good. I'll cut the floor joists today, then the walls go up on Saturday.", { replies: 3 }),
	msg(3, ME, "Can someone check the slope on the roof plan before we order the felt?"),
	msg(4, { id: "a-1", name: "Claude", image: null }, "The plan has a 10° pitch over 2.4 m, so the back wall sits 42 cm lower than the front. That is enough for felt; the shop's minimum is 7°.", { byAgent: true, agent: { label: "Claude · Mira's Max", provider: "claude", read: ["Roof plan"] } }),
];
const THREAD = [
	msg(2, OSKAR, "Good. I'll cut the floor joists today, then the walls go up on Saturday.", { replies: 3 }),
	msg(5, HANNAH, "Do you need the mitre saw? It's in my car.", { threadRootId: "m2" }),
	msg(6, OSKAR, "Yes please, the circular one is blunt.", { threadRootId: "m2" }),
	msg(7, ME, "I'll bring coffee on Saturday.", { threadRootId: "m2", reactions: [{ emoji: "☕", count: 3, mine: false }] }),
];

/** The channel's search on the demo messages (the channel and its thread): `q` already typed and searched. */
export function demoChannelSearch(q: string): ChannelSearch {
	const all = [...CHANNEL, ...THREAD.slice(1)];
	const search = new ChannelSearch("c-shed", { search: async (_id, text) => ({ messages: all.filter((m) => m.body.toLowerCase().includes(text.toLowerCase())).reverse(), more: false }), wait: 0 });
	search.show();
	if (q) {
		search.type(q);
		void search.run();
	}
	return search;
}

/** The agent's reply that names a pull request: a card with Make item. */
const PULL_MESSAGE = msg(5, { id: "a-1", name: "Claude", image: null }, "I opened [[pr:shed-plans::12]](#12 Roof felt and battens order) with the felt, the battens and the clout nails for the 10° roof.", { byAgent: true, agent: { label: "Claude · Mira's Max", provider: "claude", read: ["Roof plan"] } });
const DEMO_DOCS = [
	{ id: "doc_build", title: "Build log" },
	{ id: "doc_roof", title: "Roof plan" },
	{ id: "doc_shop", title: "Shopping list" },
];

/** Chat with the list, a channel and a thread, as Chat at 390 shows them. `pull` adds a message naming a pull request. */
export function demoChat(opts: { pull?: boolean } = {}): { chat: ChatSystem; stream: MessageStream; thread: MessageStream } {
	const chat = new ChatSystem({
		org: () => ({ id: "o1", slug: "holm", name: "Holm & Co" }),
		me: () => ME,
		projects: () => PROJECTS,
		people: () => [HANNAH, OSKAR],
		goto: noop,
		notify: noop,
		copy: async () => {},
		storage: null,
		// Insert into a doc and Make item on stand-ins: the project's docs, its repository and the item are faked.
		docs: { docs: async () => DEMO_DOCS, lastDoc: () => null, place: async () => "placed" },
		git: {
			repos: async () => [{ id: "rpo_shed", slug: "shed-plans", fullName: "holm/shed-plans", defaultBranch: "main" }],
			pulls: async () => [{ number: 12, title: "Roof felt and battens order", url: "https://github.com/holm/shed-plans/pull/12", branch: "roof-order", base: "main", author: "claude", draft: false, fork: false, mergeable: "mergeable", checks: "success", updatedAt: "2026-12-30T10:00:00Z" }],
		},
		startWork: {
			create: async (_project, body) => ({ id: "itm_demo", key: "SHED-9", title: body.title }) as never,
			repos: async () => undefined,
			brief: async () => undefined,
			start: { accounts: async () => [], start: async () => ({ itemId: "itm_demo", outcome: "queued", containerId: null, queueEntry: null }) as never },
		},
	});
	chat.conversations = CONVERSATIONS;
	chat.agents = [{ accountId: "acc-1", provider: "claude", label: "Claude · Mira's Max" }];
	chat.agentDms = [
		{ id: "dm-1", title: "Shed materials list", working: true },
		{ id: "dm-2", title: "Gutter quotes", working: false },
	];
	chat.loaded = true;
	chat.place = { kind: "conversation", id: "c-shed" };
	const stream = new MessageStream(chat, CONVERSATIONS[0]!);
	stream.messages = opts.pull ? [...CHANNEL, PULL_MESSAGE] : CHANNEL;
	stream.loaded = true;
	const thread = new MessageStream(chat, CONVERSATIONS[0]!, "m2");
	thread.messages = THREAD;
	thread.loaded = true;
	chat.stream = stream;
	return { chat, stream, thread };
}

const at = (minute: number) => `2026-12-30T10:${String(minute).padStart(2, "0")}:00Z`;
const dmMsg = (seq: number, role: "user" | "agent", text: string) => ({ id: `d${seq}`, chatId: "dm-1", seq, role, author: role === "user" ? { id: ME.id, name: ME.name } : null, text, context: [], attachments: [], activity: [], subagents: [], questions: [], createdAt: at(seq * 2) });

/** An agent DM: today's workspace agent chat, now in Chat. */
export function demoAgentDm(working = false): AgentDmSystem {
	const dm = new AgentDmSystem({
		me: () => ME,
		projects: () => PROJECTS,
		href: (id) => `/holm/chat/agent/${id}`,
		home: () => "/holm/chat",
		goto: noop,
		notify: noop,
		storage: null,
	});
	dm.chatId = "dm-1";
	dm.projectId = "p1";
	dm.history = [
		{ id: "dm-1", workspaceId: "p1", title: "Shed materials list", detail: "3 messages · just now · Garden shed", working },
		{ id: "dm-2", workspaceId: "p1", title: "Gutter quotes", detail: "8 messages · Monday · Garden shed", working: false },
	];
	const controller = {
		messages: [
			dmMsg(1, "user", "Make a materials list for the shed from the plan in Docs, with lengths."),
			dmMsg(2, "agent", "Here is the list from **Shed plan v3**:\n\n- 12 × 38×63 mm, 2.4 m (wall studs)\n- 6 × 45×95 mm, 3.0 m (floor joists)\n- 14 m² OSB 12 mm (floor and walls)\n- 6 m² roofing felt, 10° pitch\n\nShall I make an item for each, so Oskar can tick them off at the shop?"),
			dmMsg(3, "user", "Yes, one item per line, under the Build cycle."),
		],
		live: working ? { text: "Making 4 items under **Build**…", activity: [], subagents: [] } : null,
		queue: [],
		background: [],
		status: working ? "running" : "idle",
		usage: { context: { tokens: 18000, window: 200000 } },
		openQuestions: null,
		loaded: true,
		hasMore: false,
		running: working,
		problem: null,
		loadOlder: async () => {},
		stop: async () => {},
		answer: async () => {},
	};
	dm.controller = controller as unknown as ChatController;
	return dm;
}
