/**
 * Conversations of a private workspace (private content mode, docs/security.md → Private mode): what people wrote,
 * what the agent replied and did, kept in the workspace home and synced to the org's bucket with everything else. The
 * API keeps only the rows (who, when, which turn, its status and usage), with no text.
 *
 * - `.yard/chats/<chatId>.jsonl`: one record per message, by the message id the API gave it; a later record of the
 *   same id replaces an earlier one.
 * - `.yard/chats/stash/<ref>.json`: a message sent from a browser and waiting in the chat's queue (`chat.stash`), until
 *   its turn starts.
 * - `<project>/.yard/plan.json`: a project's first request (its instructions) and the agent's last plan.
 *
 * Everything goes through `fs/safe.ts`: the home belongs to the workspace user.
 */
import { randomBytes } from "node:crypto";
import { isValidContainerSlug } from "@yard/shared";
import type { AgentTodo, ChatAction, ChatActivity, ChatContextRef } from "@yard/shared/contract";
import type { ChatQuestion } from "@yard/shared/chat";
import type { WorkspaceAccount } from "@yard/shared/protocol";
import { z } from "zod";
import { safeAppend, safeMkdir, safeRead, safeRemove, safeWrite } from "../fs/safe.ts";
import { log } from "../log.ts";
import { RpcError } from "../rpc.ts";

/** The content of one message, as the runner keeps it. */
export interface ChatContent {
	id: string;
	role: "user" | "agent";
	text: string;
	context?: ChatContextRef[];
	attachments?: string[];
	activity?: ChatActivity[];
	questions?: ChatQuestion[];
	actions?: ChatAction[];
	error?: { message: string; auth: boolean } | null;
	cancelled?: boolean;
	at: string;
}

export interface Stashed {
	chatId: string | null;
	userId: string;
	text: string;
	at: string;
}

const ChatIdPattern = /^cht_[0-9a-z]{10,40}$/;
const StashRef = /^stash_[0-9a-z]{10,40}$/;
const MessageRef = /^msg:(msg_[0-9a-z]{10,40})$/;
/** Large conversations are read whole; the agent's steps make them long. */
const MAX_CHAT_BYTES = 256 * 1024 * 1024;

export interface ChatStoreDeps {
	account(workspaceId: string): WorkspaceAccount;
	chown(path: string, account: WorkspaceAccount): void;
	/** Files changed: schedule a bucket sync. */
	touched(account: WorkspaceAccount): void;
}

export const PlanFile = z.object({
	instructions: z.string().default(""),
	plan: z.array(z.object({ text: z.string(), status: z.enum(["pending", "in_progress", "completed"]) })).default([]),
	/** What the agent said when it last finished implementing, for the pull request (`prReport`). */
	report: z.string().default(""),
});

export class ChatStore {
	/** Parsed conversations, by `<workspace>/<chat>`, with the file size they were read at. */
	private readonly cache = new Map<string, { size: number; records: Map<string, ChatContent> }>();

	constructor(private readonly deps: ChatStoreDeps) {}

	private chatPath(chatId: string): string {
		if (!ChatIdPattern.test(chatId)) throw new RpcError("invalid_params", "invalid chat id");
		return `.yard/chats/${chatId}.jsonl`;
	}

	private write(account: WorkspaceAccount, rel: string, data: string, append = false): void {
		this.deps.chown(safeMkdir(account.home, rel.slice(0, rel.lastIndexOf("/"))), account);
		this.deps.chown(append ? safeAppend(account.home, rel, data) : safeWrite(account.home, rel, data, 0o640), account);
		this.deps.touched(account);
	}

	/** Writes a file of Yard's own in the workspace home (comments keep theirs next to the chats). */
	writeFile(workspaceId: string, rel: string, data: string): void {
		this.write(this.deps.account(workspaceId), rel, data);
	}

	homeOf(workspaceId: string): string {
		return this.deps.account(workspaceId).home;
	}

	/** Keeps a message from a browser until its turn starts. Answers with its reference. */
	stash(workspaceId: string, input: { chatId: string | null; userId: string; text: string }): string {
		// No chat yet: a new project's request, which becomes the first message of the project's chat.
		if (input.chatId !== null && !ChatIdPattern.test(input.chatId)) throw new RpcError("invalid_params", "invalid chat id");
		const ref = `stash_${randomBytes(12).toString("hex")}`;
		const account = this.deps.account(workspaceId);
		const stashed: Stashed = { ...input, at: new Date().toISOString() };
		this.write(account, `.yard/chats/stash/${ref}.json`, JSON.stringify(stashed));
		return ref;
	}

	/** A stashed message, or a message of a chat sent again (`msg:<id>`). */
	resolve(workspaceId: string, chatId: string, ref: string): { text: string; userId: string | null } | null {
		const account = this.deps.account(workspaceId);
		if (StashRef.test(ref)) {
			const raw = safeRead(account.home, `.yard/chats/stash/${ref}.json`);
			if (!raw) return null;
			try {
				const stashed = JSON.parse(raw.toString("utf8")) as Stashed;
				return stashed.chatId === chatId || stashed.chatId === null ? { text: stashed.text, userId: stashed.userId } : null;
			} catch {
				return null;
			}
		}
		const id = MessageRef.exec(ref)?.[1];
		const record = id ? this.read(workspaceId, chatId).get(id) : undefined;
		return record ? { text: record.text, userId: null } : null;
	}

	/** Texts of stashed messages, for a chat's queue. */
	queued(workspaceId: string, chatId: string, refs: string[]): Record<string, string> {
		const out: Record<string, string> = {};
		for (const ref of refs.slice(0, 50)) {
			if (!StashRef.test(ref)) continue;
			const found = this.resolve(workspaceId, chatId, ref);
			if (found) out[ref] = found.text;
		}
		return out;
	}

	/** The stashed message is in the conversation now. */
	drop(workspaceId: string, ref: string): void {
		if (!StashRef.test(ref)) return;
		safeRemove(this.deps.account(workspaceId).home, `.yard/chats/stash/${ref}.json`);
	}

	/** Adds (or replaces) a message's content. */
	put(workspaceId: string, chatId: string, record: ChatContent): void {
		const rel = this.chatPath(chatId);
		this.write(this.deps.account(workspaceId), rel, `${JSON.stringify(record)}\n`, true);
		this.cache.delete(`${workspaceId}/${chatId}`);
	}

	/** Every message's content of a chat, by message id. */
	read(workspaceId: string, chatId: string): Map<string, ChatContent> {
		const rel = this.chatPath(chatId);
		const account = this.deps.account(workspaceId);
		const key = `${workspaceId}/${chatId}`;
		const raw = safeRead(account.home, rel, MAX_CHAT_BYTES);
		if (!raw) return new Map();
		const cached = this.cache.get(key);
		if (cached && cached.size === raw.length) return cached.records;
		const records = new Map<string, ChatContent>();
		for (const line of raw.toString("utf8").split("\n")) {
			if (!line.trim()) continue;
			try {
				const record = JSON.parse(line) as ChatContent;
				if (typeof record.id === "string") records.set(record.id, record);
			} catch {
				// A line cut off by a crash mid-write: the rest of the file is still good.
				log.warn("chat_record_unreadable", { chatId });
			}
		}
		this.cache.set(key, { size: raw.length, records });
		return records;
	}

	/** A project's instructions and plan (`<project>/.yard/plan.json`). */
	plan(workspaceId: string, container: string): z.infer<typeof PlanFile> {
		if (!isValidContainerSlug(container)) throw new RpcError("invalid_container", "invalid container");
		const account = this.deps.account(workspaceId);
		const raw = safeRead(account.home, `${container}/.yard/plan.json`);
		if (!raw) return PlanFile.parse({});
		try {
			return PlanFile.parse(JSON.parse(raw.toString("utf8")));
		} catch {
			return PlanFile.parse({});
		}
	}

	setPlan(workspaceId: string, container: string, patch: { instructions?: string; plan?: AgentTodo[]; report?: string }): void {
		const next = { ...this.plan(workspaceId, container), ...patch };
		this.write(this.deps.account(workspaceId), `${container}/.yard/plan.json`, `${JSON.stringify(next, null, 2)}\n`);
	}
}
