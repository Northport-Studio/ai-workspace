/*
 * What `DocChatsState` reads of a workspace session and a library, faked for its tests: the open doc and the chat list
 * are state, so the effects that follow them run as in the app.
 */
import type { ChatSummaryDto } from "#lib/chat/chat.svelte.ts";

export class FakeChatTabs {
	loaded = $state(false);
	chats = $state.raw<ChatSummaryDto[]>([]);
	load = async () => {};
	markSeen() {}
	unread() {
		return 0;
	}
	add(chat: ChatSummaryDto) {
		this.chats = [chat, ...this.chats];
	}
}

export class FakeLibrary {
	docId = $state<string | null>(null);
	docs = $state.raw<{ id: string; title: string; position: number }[]>([]);
	canvas = { byId: new Map(), prototypes: { working: () => null } };
	host = { homeId: () => null };
	titleOf(block: { title?: string }) {
		return block.title ?? "";
	}
}
