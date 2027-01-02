/**
 * The item conversation's systems (step W10): the people's conversation on the API and the workspace channel, and the
 * agent side over the chat registry (my chat of the item's box, live). The item's route page makes them and hands
 * them to `ItemConversation`; components never import this.
 */
import { activityText } from "@yard/shared/chat";
import type { ConversationDto, ConversationMessageDto } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import type { AgentChoice } from "#lib/chat/chat-model.ts";
import { ChatRegistry } from "#lib/chat/chat.svelte.ts";
import type { ChatController } from "#lib/chat/chat-controller.svelte.ts";
import { hub } from "#lib/realtime/hub.ts";
import { runCard } from "#lib/runs/run-card.ts";
import type { ItemAgentChat, ItemConversationDeps } from "./conversation.svelte.ts";

export function httpItemConversation(): ItemConversationDeps {
	return {
		open: async ({ itemId, containerId }) =>
			(containerId
				? await unwrap(api.GET("/v1/containers/{id}/conversation", { params: { path: { id: containerId } } }))
				: await unwrap(api.GET("/v1/items/{id}/conversation", { params: { path: { id: itemId } } }))) as ConversationDto,
		messages: async (id) => ((await unwrap(api.GET("/v1/conversations/{id}/messages", { params: { path: { id } } }))) as { messages: ConversationMessageDto[] }).messages,
		post: async (id, body) => (await unwrap(api.POST("/v1/conversations/{id}/messages", { params: { path: { id } }, body: { ...body, alsoInChannel: false } }))) as ConversationMessageDto,
		summaries: async (id) => await unwrap(api.GET("/v1/containers/{id}/summaries", { params: { path: { id } } })),
		follow(conv, onmessage) {
			hub.start();
			return hub.subscribe(`ws:${conv.workspaceId}`, (event) => {
				if (event.name === "conversation.message" && (event.payload as ConversationMessageDto | null)?.conversationId === conv.id) onmessage(event.payload as ConversationMessageDto);
			});
		},
	};
}

/**
 * The agent side of an item's conversation: my chat in the item's box (or the one the room shows), read live through
 * a chat registry of the box's workspace. `open` once the box is known; `chat` is what the conversation reads.
 */
export class ItemAgentSide {
	#registry: ChatRegistry | null = null;
	#workspace: string | null = null;
	#container: string | null = null;
	controller = $state.raw<ChatController | null>(null);
	/** My own chat of the box is open: there is nothing more to look for. */
	settled = $state(false);

	/** The box's chats were looked up: whether there is an agent to write to is known. */
	looked = $state(false);

	constructor(
		private readonly user: () => { id: string; name: string } | null,
		/** The agent a message goes to, when it is not the chat's default. */
		private readonly choice: () => AgentChoice = () => ({}),
	) {}

	/** The item shown has no box (or is another one): its chat is not shown on it. */
	leave(): void {
		this.#container = null;
		this.controller = null;
		this.settled = false;
		this.looked = false;
	}

	async open(workspaceId: string, containerId: string): Promise<void> {
		if (this.#container === containerId && this.settled) return;
		if (this.#container !== containerId) this.leave();
		this.#container = containerId;
		if (this.#workspace !== workspaceId) {
			this.#registry?.dispose();
			const ws = workspaceId;
			this.#registry = new ChatRegistry({ workspaceId: () => ws, user: () => this.user() ?? { id: "", name: "" } });
			this.#workspace = workspaceId;
		}
		const registry = this.#registry!;
		const tabs = registry.tabs(containerId);
		// Chats that cannot be read leave the people's thread to show.
		await tabs.load().catch(() => false);
		if (registry !== this.#registry || this.#container !== containerId) return;
		const id = tabs.mineId ?? tabs.roomSelected;
		this.looked = true;
		if (!id) return;
		const controller = registry.controller(id, containerId);
		if (!controller.loaded) void controller.load();
		this.controller = controller;
		this.settled = id === tabs.mineId;
	}

	chat(): ItemAgentChat | null {
		const c = this.controller;
		if (!c) return null;
		const chatId = c.id;
		const step = c.live?.activity.findLast((entry) => !entry.parent);
		return {
			chatId,
			messages: c.messages.map((m) => ({ ...m, chatId: chatId ?? "" })),
			live: c.status === "running" && c.live ? { text: c.live.text, step: step ? activityText(step) : null, card: runCard({ activity: c.live.activity, subagents: c.live.subagents, live: true }) } : null,
			send: (text, attachments) => c.send(text, { ...this.choice(), attachments }),
		};
	}

	dispose(): void {
		this.#registry?.dispose();
		this.#registry = null;
		this.#workspace = null;
		this.leave();
	}
}
