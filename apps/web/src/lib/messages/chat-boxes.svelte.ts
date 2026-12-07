/**
 * The chat boxes docked bottom right (plan 8): a person or a group opened from the floating chat button, several side
 * by side, the newest at the right; the ones with no room (or minimised by hand) are tabs. Kept per workspace in this
 * browser, so they come back after a reload. A project's chat is not one of these: it lives in its pane, as a column at the right.
 */
import { CHAT_BOX } from "./chat-list.ts";
import { ConversationView, type MessagesState } from "./messages.svelte.ts";

export interface ChatBox {
	id: string;
	minimised: boolean;
}

const key = (workspaceId: string) => `yard.chat-boxes.${workspaceId}`;
/** More than this many open boxes is a list, not boxes: the oldest close. */
const KEPT = 8;

export function readBoxes(raw: string | null): ChatBox[] {
	try {
		const value = JSON.parse(raw ?? "null") as unknown;
		if (!Array.isArray(value)) return [];
		const seen = new Set<string>();
		return value
			.filter((box): box is ChatBox => !!box && typeof box === "object" && typeof (box as ChatBox).id === "string" && (box as ChatBox).id.length < 200)
			.filter((box) => !seen.has(box.id) && (seen.add(box.id), true))
			.slice(0, KEPT)
			.map((box) => ({ id: box.id, minimised: box.minimised === true }));
	} catch {
		return [];
	}
}

export class ChatBoxes {
	boxes = $state.raw<ChatBox[]>([]);
	/** The list from the button is open. */
	listOpen = $state(false);
	views = $state.raw<Record<string, ConversationView>>({});
	#messages: MessagesState | null = null;
	#stops = new Map<string, () => void>();

	/** The workspace's messages: the boxes open last time come back. */
	bind(messages: MessagesState): void {
		if (this.#messages === messages) return;
		this.#stopAll();
		this.#messages = messages;
		let raw: string | null = null;
		try {
			raw = localStorage.getItem(key(messages.workspaceId));
		} catch {
			// Storage off: none come back.
		}
		this.boxes = readBoxes(raw);
		for (const box of this.boxes) this.#start(box.id);
	}

	get messages(): MessagesState | null {
		return this.#messages;
	}

	/** Opens a person's or a group's box at the right (or brings it back from a tab). */
	open(id: string): void {
		this.boxes = [{ id, minimised: false }, ...this.boxes.filter((box) => box.id !== id)].slice(0, KEPT);
		for (const gone of [...this.#stops.keys()]) if (!this.boxes.some((box) => box.id === gone)) this.#stop(gone);
		this.#start(id);
		this.listOpen = false;
		this.#save();
		void this.#messages?.markRead(id);
	}

	minimise(id: string, minimised = true): void {
		this.boxes = this.boxes.map((box) => (box.id === id ? { ...box, minimised } : box));
		this.#save();
		if (!minimised) void this.#messages?.markRead(id);
	}

	close(id: string): void {
		this.boxes = this.boxes.filter((box) => box.id !== id);
		this.#stop(id);
		this.#save();
	}

	#start(id: string): void {
		const messages = this.#messages;
		if (!messages || this.#stops.has(id)) return;
		const view = new ConversationView(messages, id);
		this.views = { ...this.views, [id]: view };
		this.#stops.set(id, view.start());
	}

	#stop(id: string): void {
		this.#stops.get(id)?.();
		this.#stops.delete(id);
		const { [id]: _, ...rest } = this.views;
		this.views = rest;
	}

	#stopAll(): void {
		for (const id of [...this.#stops.keys()]) this.#stop(id);
	}

	#save(): void {
		const messages = this.#messages;
		if (!messages) return;
		try {
			localStorage.setItem(key(messages.workspaceId), JSON.stringify(this.boxes));
		} catch {
			// Not kept: they stay until the page reloads.
		}
	}
}

/** The boxes of the workspace on screen, for the layout that draws them and the button that opens them. */
export const chatBoxes = new ChatBoxes();
export { CHAT_BOX };
