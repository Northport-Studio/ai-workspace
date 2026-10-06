import type { components } from "@yard/shared/client";

type ChatMessageDto = components["schemas"]["ChatMessage"];
type ChatActivityDto = components["schemas"]["ChatActivity"];

/**
 * Private content mode: what a private workspace's runner keeps of a message (`apps/runner/src/chat/store.ts`), read
 * over the direct session (`chat.read`, `chat.content`). The API's row has the rest: who, when, the status.
 */
export interface RunnerChatContent {
	id: string;
	role: "user" | "agent";
	text: string;
	context?: ChatMessageDto["context"];
	attachments?: string[];
	activity?: ChatActivityDto[];
	questions?: ChatMessageDto["questions"];
	actions?: ChatMessageDto["actions"];
	error?: { message: string; auth: boolean } | null;
}

/** What the runner says about a chat when it is opened: messages, waiting messages' texts, the turn in progress. */
export interface RunnerChatRead {
	messages: RunnerChatContent[];
	queue: Record<string, string>;
	live: { turnId: string; text: string; activity: ChatActivityDto[]; todos: { text: string; status: "pending" | "in_progress" | "completed" }[] } | null;
}

/** The API's row with the runner's content in it. A message the runner has nothing for (yet) is left as it is. */
export function withRunnerContent(message: ChatMessageDto, content: RunnerChatContent | undefined): ChatMessageDto {
	if (!message.onRunner || !content) return message;
	return {
		...message,
		text: content.text,
		context: content.context ?? message.context,
		attachments: content.attachments ?? message.attachments,
		activity: content.activity ?? message.activity,
		questions: content.questions ?? message.questions,
		actions: content.actions ?? message.actions,
		// The API knows only an error's kind; the runner has what the agent said.
		error: message.error && content.error ? { ...message.error, message: content.error.message } : message.error,
	};
}
