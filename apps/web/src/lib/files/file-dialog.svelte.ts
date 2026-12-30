/**
 * The file dialog: which file of the workspace is open in it (from the Files panel, or an address that asks for one),
 * and what is open around it that the file can go to: the chat on screen, the new project composer, the doc on screen.
 * A file of a board (a block) opens in the board's own dialog (`BlockFileDialog`), which offers the same.
 */
import type { FileDialogUse } from "@yard/shared/ui";
import type { ChatController } from "#lib/chat/chat.svelte.ts";
import { languageFor } from "#lib/code/highlight.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import type { FileSubject } from "./files-panel.svelte.ts";
import { previewKind } from "./preview-kind.ts";

export class FileDialogState {
	/** The file open in the dialog; null while it is closed. */
	subject = $state.raw<FileSubject | null>(null);

	open(subject: FileSubject): void {
		this.subject = subject;
	}

	close(): void {
		this.subject = null;
	}
}

/** The one file dialog of the workspace on screen; the workspace layout shows it, and closes it when it goes. */
export const fileDialog = new FileDialogState();

/** What is open now that a file can be used with. */
export interface FileTargets {
	/** The chat on screen: a doc's chat beside its page, or the workspace chat. */
	chat: { controller: ChatController; name: string } | null;
	/** The Start work composer is open (the dock, or a composer on the page). */
	composer: boolean;
	/** The doc on screen, where a file can be placed. */
	doc: { title: string } | null;
}

export function fileTargets(session: WorkspaceSession): FileTargets {
	const screen = session.library;
	const tab = screen?.chats.activeTab;
	const chatId = screen ? (tab?.kind === "chat" ? tab.id : null) : session.layout.chat !== "minimised" ? (session.chat?.id ?? null) : null;
	const controller = chatId ? (screen ? session.chats.controller(chatId, null) : session.chat) : null;
	const summary = chatId ? session.chatTabs.chats.find((chat) => chat.id === chatId) : undefined;
	const library = screen?.library;
	return {
		chat: controller ? { controller, name: summary?.title || "New chat" } : null,
		composer: !!session.work?.showing,
		doc: screen && library?.current && !library.readOnly && !screen.away ? { title: library.current.title || "Untitled" } : null,
	};
}

/** "Use it:", one action per target that is open. */
export function fileUses(targets: FileTargets, can: { chat: boolean; composer: boolean; doc: boolean }): FileDialogUse[] {
	return [
		...(targets.chat && can.chat ? [{ id: "chat", label: "Attach to chat", detail: targets.chat.name, icon: "message-square" as const }] : []),
		...(targets.composer && can.composer ? [{ id: "composer", label: "Attach to composer", icon: "paperclip" as const }] : []),
		...(targets.doc && can.doc ? [{ id: "doc", label: "Add to this doc", icon: "file-text" as const }] : []),
	];
}

/** "Open now": `Doc “Rethinking the docs”, its chat “Pain points”, and the new project composer`. */
export function openNow(targets: FileTargets): string | undefined {
	const parts = [targets.doc ? `Doc “${targets.doc.title}”` : null, targets.chat ? `${targets.doc ? "its chat" : "the chat"} “${targets.chat.name}”` : null, targets.composer ? "the new project composer" : null].filter((part): part is string => !!part);
	if (!parts.length) return undefined;
	const text = parts.length > 1 ? `${parts.slice(0, -1).join(", ")}, and ${parts.at(-1)}` : parts[0]!;
	return `${text}.`;
}

/** What kind of file a name says it is, for the dialog's head: `Markdown`, `Image`, `ts`. */
export function kindLabel(path: string): string {
	const kind = previewKind(path);
	if (kind === "markdown") return "Markdown";
	if (kind === "image") return "Image";
	if (kind === "pdf") return "PDF";
	return languageFor(path) ?? (path.includes(".") ? path.split(".").pop()!.toUpperCase() : "File");
}
