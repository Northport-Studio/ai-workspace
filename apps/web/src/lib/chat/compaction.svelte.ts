/**
 * `/compact`: the agent summarizes the chat, then the conversation is cleared and the summary opens the next one.
 * Every chat panel has one; the panel says what clearing does for its chats.
 */
import type { ChatController } from "./chat.svelte.ts";
import { COMPACT_PROMPT, compactedStart } from "./composer-commands.ts";

export interface ChatCompactionDeps {
	toast: (text: string, tone?: "default" | "error") => void;
	/** Clears the chat, and answers the id of the one that replaced it. */
	clear: (chatId: string) => Promise<string | false>;
	controller: (chatId: string) => ChatController;
	/** The next chat is there: shown where the panel chooses what is shown. */
	onnext?: (chatId: string) => void;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class ChatCompaction {
	running = $state(false);

	constructor(private readonly deps: ChatCompactionDeps) {}

	async compact(chat: ChatController): Promise<void> {
		const id = chat.id;
		if (!id || this.running) return;
		this.running = true;
		try {
			const after = chat.messages.at(-1)?.seq ?? 0;
			if (!(await chat.send(COMPACT_PROMPT))) return;
			this.deps.toast("Summarizing this conversation…");
			let summary = "";
			for (let waited = 0; waited < 600_000 && !summary; waited += 500) {
				await sleep(500);
				const reply = chat.messages.findLast((message) => message.role === "agent" && message.seq > after && message.text.trim());
				if (reply && !chat.running && chat.queue.length === 0) summary = reply.text;
			}
			if (!summary) return this.deps.toast("The summary did not arrive, so the chat was kept.", "error");
			const next = await this.deps.clear(id);
			if (!next) return;
			this.deps.onnext?.(next);
			await this.deps.controller(next).send(compactedStart(summary));
		} finally {
			this.running = false;
		}
	}
}
