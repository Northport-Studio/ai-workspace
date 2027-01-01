/**
 * What the Inbox needs from the API (plan W, W27–W33), behind one interface so the systems test without a server.
 */
import type { ConversationDto, ConversationMessageDto, InboxBulk, ItemSummary, InboxFolder, InboxList, InboxMessage, InboxQuery, InboxReply, InboxRule, InboxRuleCreate, InboxRulePreviewResult, InboxSource, InboxSourceCreate, InboxThread, InboxThreadDetail, InboxThreadPatch, Snooze } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";

export type EntryAction = "read" | "unread" | "archive" | "unarchive" | "unsnooze";

export interface InboxClient {
	list(org: string, query: Partial<InboxQuery>): Promise<InboxList>;
	get(thread: string): Promise<InboxThreadDetail>;
	patch(thread: string, body: InboxThreadPatch): Promise<InboxThread>;
	entry(thread: string, action: EntryAction): Promise<void>;
	snooze(thread: string, body: Snooze): Promise<void>;
	file(thread: string, folderId: string | null): Promise<void>;
	bulk(body: InboxBulk): Promise<{ changed: number }>;
	offer(thread: string, offer: string, answer?: string): Promise<InboxThread>;
	reply(thread: string, body: InboxReply): Promise<InboxMessage>;
	toItem(thread: string, projectId?: string): Promise<{ itemId: string; key: string; thread: InboxThread }>;
	links(thread: string, add: string[], remove: string[]): Promise<InboxThread>;
	chat(thread: string): Promise<{ conversationId: string }>;
	messages(conversationId: string): Promise<ConversationMessageDto[]>;
	/** `attachments`: workspace paths of the files sent with it. */
	post(conversationId: string, body: string, attachments?: string[]): Promise<ConversationMessageDto>;
	/** The org's open channels, for Share to chat. */
	channels(org: string): Promise<ConversationDto[]>;
	/** The item a thread is about (its status for the Issue status field); null when it is gone. */
	item(org: string, ref: string): Promise<Pick<ItemSummary, "id" | "key" | "title" | "status" | "agentState" | "assigneeAgentId"> | null>;
	/** The org's items, latest first, for the Link to… picker. */
	items(org: string): Promise<ItemSummary[]>;
	folders(org: string): Promise<InboxFolder[]>;
	addFolder(org: string, name: string, shared: boolean): Promise<InboxFolder>;
	patchFolder(id: string, body: { name?: string; position?: number }): Promise<InboxFolder>;
	removeFolder(id: string): Promise<void>;
	/** New message: a DM with people (and an agent added when one is asked). */
	dm(org: string, members: string[]): Promise<ConversationDto>;
	addAgent(conversationId: string, agentAccountId: string): Promise<void>;
	/** The person's own active agent accounts. */
	agents(): Promise<{ accountId: string; provider: string; label: string }[]>;
	sources(org: string): Promise<{ sources: InboxSource[]; domain: string | null }>;
	addSource(org: string, body: InboxSourceCreate): Promise<InboxSource>;
	patchSource(id: string, body: { name?: string; enabled?: boolean; projectId?: string | null; rotateToken?: boolean }): Promise<InboxSource>;
	removeSource(id: string): Promise<void>;
	rules(org: string): Promise<InboxRule[]>;
	addRule(org: string, body: InboxRuleCreate): Promise<InboxRule>;
	patchRule(id: string, body: Partial<InboxRuleCreate>): Promise<InboxRule>;
	removeRule(id: string): Promise<void>;
	preview(orgId: string, rules?: InboxRuleCreate[]): Promise<InboxRulePreviewResult>;
}

const ok = async (p: Promise<{ error?: unknown; data?: unknown; response: Response }>) => void (await unwrap(p as never));

export const apiInboxClient: InboxClient = {
	list: (org, query) => unwrap(api.GET("/v1/orgs/{org}/inbox", { params: { path: { org }, query: { limit: 100, ...query } as InboxQuery } })),
	get: (thread) => unwrap(api.GET("/v1/inbox/{thread}", { params: { path: { thread } } })),
	patch: (thread, body) => unwrap(api.PATCH("/v1/inbox/{thread}", { params: { path: { thread } }, body })),
	entry: (thread, action) => {
		const params = { params: { path: { thread } } };
		if (action === "read") return ok(api.POST("/v1/inbox/{thread}/read", params));
		if (action === "unread") return ok(api.POST("/v1/inbox/{thread}/unread", params));
		if (action === "archive") return ok(api.POST("/v1/inbox/{thread}/archive", params));
		if (action === "unarchive") return ok(api.POST("/v1/inbox/{thread}/unarchive", params));
		return ok(api.POST("/v1/inbox/{thread}/unsnooze", params));
	},
	snooze: (thread, body) => ok(api.POST("/v1/inbox/{thread}/snooze", { params: { path: { thread } }, body })),
	file: (thread, folderId) => ok(api.POST("/v1/inbox/{thread}/folder", { params: { path: { thread } }, body: { folderId } })),
	bulk: (body) => unwrap(api.POST("/v1/inbox/bulk", { body })),
	offer: async (thread, offer, answer) => (await unwrap(api.POST("/v1/inbox/{thread}/offers/{offer}", { params: { path: { thread, offer } }, body: answer ? { answer } : {} }))).thread,
	reply: (thread, body) => unwrap(api.POST("/v1/inbox/{thread}/reply", { params: { path: { thread } }, body })),
	toItem: (thread, projectId) => unwrap(api.POST("/v1/inbox/{thread}/item", { params: { path: { thread } }, body: projectId ? { projectId } : {} })),
	links: (thread, add, remove) => unwrap(api.POST("/v1/inbox/{thread}/links", { params: { path: { thread } }, body: { add, remove } })),
	chat: (thread) => unwrap(api.POST("/v1/inbox/{thread}/chat", { params: { path: { thread } } })),
	messages: async (id) => (await unwrap(api.GET("/v1/conversations/{id}/messages", { params: { path: { id }, query: { limit: 50 } } }))).messages,
	post: (id, body, attachments = []) => unwrap(api.POST("/v1/conversations/{id}/messages", { params: { path: { id } }, body: { body, attachments, alsoInChannel: false } })),
	channels: async (org) => (await unwrap(api.GET("/v1/orgs/{org}/conversations", { params: { path: { org }, query: { kind: "channel", archived: "false" } } }))).filter((c) => c.kind === "channel"),
	items: async (org) => (await unwrap(api.GET("/v1/orgs/{org}/items", { params: { path: { org }, query: { limit: 100, group: "none" } } }))).items,
	item: async (org, ref) => (await unwrap(api.GET("/v1/orgs/{org}/items/{ref}", { params: { path: { org, ref }, query: {} } }))).item?.item ?? null,
	folders: async (org) => (await unwrap(api.GET("/v1/orgs/{org}/inbox/folders", { params: { path: { org } } }))).folders,
	addFolder: (org, name, shared) => unwrap(api.POST("/v1/orgs/{org}/inbox/folders", { params: { path: { org } }, body: { name, shared } })),
	patchFolder: (id, body) => unwrap(api.PATCH("/v1/inbox/folders/{id}", { params: { path: { id } }, body })),
	removeFolder: (id) => ok(api.DELETE("/v1/inbox/folders/{id}", { params: { path: { id } } })),
	dm: (org, members) => unwrap(api.POST("/v1/orgs/{org}/conversations", { params: { path: { org } }, body: { kind: "dm", members, visibility: "members" } })),
	addAgent: (id, agentAccountId) => ok(api.POST("/v1/conversations/{id}/agents", { params: { path: { id } }, body: { agentAccountId } })),
	agents: async () => (await unwrap(api.GET("/v1/agent-accounts"))).accounts.filter((a) => a.status === "active").map((a) => ({ accountId: a.id, provider: a.provider, label: a.label })),
	sources: (org) => unwrap(api.GET("/v1/orgs/{org}/inbox/sources", { params: { path: { org } } })),
	addSource: (org, body) => unwrap(api.POST("/v1/orgs/{org}/inbox/sources", { params: { path: { org } }, body })),
	patchSource: (id, body) => unwrap(api.PATCH("/v1/inbox/sources/{id}", { params: { path: { id } }, body })),
	removeSource: (id) => ok(api.DELETE("/v1/inbox/sources/{id}", { params: { path: { id } } })),
	rules: async (org) => (await unwrap(api.GET("/v1/orgs/{org}/inbox/rules", { params: { path: { org } } }))).rules,
	addRule: (org, body) => unwrap(api.POST("/v1/orgs/{org}/inbox/rules", { params: { path: { org } }, body })),
	patchRule: (id, body) => unwrap(api.PATCH("/v1/inbox/rules/{id}", { params: { path: { id } }, body })),
	removeRule: (id) => ok(api.DELETE("/v1/inbox/rules/{id}", { params: { path: { id } } })),
	preview: (orgId, rules) => unwrap(api.POST("/v1/inbox/rules/preview", { body: { orgId, limit: 50, ...(rules ? { rules } : {}) } })),
};
