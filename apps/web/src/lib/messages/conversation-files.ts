/*
 * A conversation's Files: what its messages carried (attachments, and links written in them), for the Files sub-tab
 * of the conversation header. Pure, so it is tested without a browser.
 */
import type { ConversationMessageDto } from "@yard/shared/contract";

export type ConversationFileKind = "image" | "doc" | "pdf" | "video" | "link" | "other";
export type ConversationFileFilter = "all" | "image" | "doc" | "pdf" | "video" | "link" | "mine";

export const CONVERSATION_FILE_FILTERS: { id: ConversationFileFilter; label: string }[] = [
	{ id: "all", label: "All" },
	{ id: "image", label: "Images" },
	{ id: "doc", label: "Docs" },
	{ id: "pdf", label: "PDFs" },
	{ id: "video", label: "Video" },
	{ id: "link", label: "Links" },
	{ id: "mine", label: "Shared by me" },
];

export type ConversationFile = {
	/** A workspace path, or the URL of a link. */
	path: string;
	name: string;
	kind: ConversationFileKind;
	messageId: string;
	by: { id: string; name: string };
	at: string;
};

/** What kind of file a path is, by its extension. */
export function fileKind(path: string): ConversationFileKind {
	if (/^https?:\/\//i.test(path)) return "link";
	const ext = path.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
	if (["png", "jpg", "jpeg", "gif", "webp", "avif", "svg"].includes(ext)) return "image";
	if (ext === "pdf") return "pdf";
	if (["mp4", "mov", "webm", "mkv", "m4v"].includes(ext)) return "video";
	if (["md", "txt", "doc", "docx", "odt", "rtf", "xls", "xlsx", "csv", "ppt", "pptx", "key", "pages", "numbers"].includes(ext)) return "doc";
	return "other";
}

const nameOf = (path: string): string => path.split("/").pop()?.replace(/^[a-z0-9]{8}-/, "") ?? path;
const LINK = /\[\[link:(https?:\/\/[^\]]+)\]\]\(([^)]*)\)|(?<![(\w])(https?:\/\/[^\s)<>\]]+)/g;

/** Links written in a message: `[[link:…]](label)` references and bare URLs. */
export function linksIn(body: string): { url: string; label: string }[] {
	const out: { url: string; label: string }[] = [];
	for (const match of body.matchAll(LINK)) {
		const url = (match[1] ?? match[3])!.replace(/[.,;:!?]+$/, "");
		if (!out.some((link) => link.url === url)) out.push({ url, label: match[2] || url.replace(/^https?:\/\//, "") });
	}
	return out;
}

/** Every file and link the conversation's messages carry, newest first, each once (where it was first shared). */
export function conversationFiles(messages: readonly Pick<ConversationMessageDto, "id" | "body" | "attachments" | "author" | "createdAt" | "deletedAt">[]): ConversationFile[] {
	const seen = new Map<string, ConversationFile>();
	for (const message of messages) {
		if (message.deletedAt) continue;
		const by = { id: message.author.id, name: message.author.name };
		for (const path of message.attachments) if (!seen.has(path)) seen.set(path, { path, name: nameOf(path), kind: fileKind(path), messageId: message.id, by, at: message.createdAt });
		for (const link of linksIn(message.body)) if (!seen.has(link.url)) seen.set(link.url, { path: link.url, name: link.label, kind: "link", messageId: message.id, by, at: message.createdAt });
	}
	return [...seen.values()].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

export function filterFiles(files: readonly ConversationFile[], filter: ConversationFileFilter, me: string): ConversationFile[] {
	if (filter === "all") return [...files];
	if (filter === "mine") return files.filter((file) => file.by.id === me);
	return files.filter((file) => file.kind === filter);
}

/** How many of each filter there are, for the chips. */
export function filterCounts(files: readonly ConversationFile[], me: string): Record<ConversationFileFilter, number> {
	const counts = Object.fromEntries(CONVERSATION_FILE_FILTERS.map((f) => [f.id, 0])) as Record<ConversationFileFilter, number>;
	counts.all = files.length;
	for (const file of files) {
		if (file.kind !== "other") counts[file.kind]++;
		if (file.by.id === me) counts.mine++;
	}
	return counts;
}

/** The message that sends files on to another conversation: a reference to each, so they open where they are kept. */
export function sendFilesBody(files: readonly Pick<ConversationFile, "path" | "name" | "kind">[]): string {
	return files.map((file) => (file.kind === "link" ? `[[link:${file.path}]](${file.name})` : `[[file:${file.path}]](${file.name})`)).join("\n");
}

/** The conversation header's sub-tabs, each opening in the side panel. */
export type ConversationTab = "files" | "linked" | "pinned";
export const CONVERSATION_TABS: { id: ConversationTab; label: string }[] = [
	{ id: "files", label: "Files" },
	{ id: "linked", label: "Linked" },
	{ id: "pinned", label: "Pinned" },
];
export const asConversationTab = (value: string | null): ConversationTab | null => (value === "files" || value === "linked" || value === "pinned" ? value : null);
