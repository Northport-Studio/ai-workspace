/**
 * What a Chat line's actions do (W36), the same in the channel and its thread: the props `ChatMessage` takes for one
 * message of one stream.
 */
import type { ConversationMessageDto } from "@yard/shared/contract";
import type { ChatSystem } from "./chat.svelte.ts";
import { attachmentKind, messageFileSrc, type MessageStream } from "./message-stream.svelte.ts";
import type { MessageCards } from "./message-cards.ts";

export function messageActions(chat: ChatSystem, stream: MessageStream, message: ConversationMessageDto, editing: { set: (id: string | null) => void }) {
	return {
		mine: message.author.id === chat.deps.me()?.id,
		fileSrc: (path: string) => messageFileSrc(stream.conversation.workspaceId, path),
		place: chat.chipPlace(stream.conversation),
		attachmentKind,
		onreact: (emoji: string) => void stream.react(message.id, emoji),
		onreply: () => chat.deps.goto(chat.href(stream.id, message.threadRootId ?? message.id)),
		onask: () => void chat.askAbout(message),
		onlink: () => void chat.copyReference(message),
		onitem: () => void chat.makeItem(message),
		oncopy: () => void chat.copyLink(message),
		onpin: () => void stream.pin(message.id, !message.pinnedAt),
		onunread: () => void chat.markUnread(message),
		ondoc: chat.docProject(stream.conversation) && !message.deletedAt ? () => void chat.insertMessage(message, chat.byId(stream.id) ?? stream.conversation) : undefined,
		docPick: chat.inserting?.messageId === message.id && chat.docInsert.picking ? chat.docInsert : null,
		onedit: (body: string) => void stream.edit(message.id, body),
		ondelete: () => void stream.remove(message.id),
		oneditstart: (on: boolean) => editing.set(on ? message.id : null),
		cards: {
			run: (id: string) => {
				chat.loadRun(id);
				return chat.runs[id];
			},
			runHref: (run) => chat.runHref(run),
			playtestHref: (run) => chat.playtestHref(run),
			inboxHref: (thread) => `/${chat.deps.org()?.slug ?? ""}/inbox?t=${encodeURIComponent(thread)}`,
			choose: (option) => stream.choose(message, option),
			makeItem: chat.docProject(stream.conversation) ? (pull) => void chat.makeItemFromPull(pull, chat.byId(stream.id) ?? stream.conversation) : undefined,
		} satisfies MessageCards,
	};
}
