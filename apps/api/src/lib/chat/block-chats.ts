import { type AgentActivity, nextActivity, rowActivityText } from "@yard/shared/chat";
import type { BlockChatState, ChatActivity, ChatStatus } from "@yard/shared/contract";
import type { AppDeps } from "../../deps.ts";
import { visibleSheets } from "../workspace-scope.ts";
import type { WorkspaceRole } from "@yard/shared";
import type { ChatEngine, ChatRow } from "./engine.ts";

/** At most one "the agent moved on" event per block and this long. */
const CAPTION_MS = 1_000;

/**
 * What blocks with a chat of their own (prototypes, stats) show of it: whether the agent works, and what it is doing
 * right now. The chat itself is an ordinary chat; this is the one line a block draws without opening it. Each change
 * is told on the workspace's channel as `block-chat.changed`.
 */
export class BlockChats {
	private readonly activity = new Map<string, { now: AgentActivity; sentAt: number; timer: ReturnType<typeof setTimeout> | null }>();

	constructor(
		private readonly deps: AppDeps,
		private readonly chats: ChatEngine,
	) {}

	install(): void {
		this.chats.activityChanged.push((row, step) => {
			if (row.blockId) this.onStep(row, step);
		});
		this.chats.statusChanged.push(async (row, status) => {
			if (!row.blockId) return;
			if (status !== "running") this.forget(row.id);
			await this.announce(row, status);
		});
		this.chats.blockChatChanged.push((row) => void this.announce(row).catch(() => {}));
	}

	private forget(chatId: string): void {
		const entry = this.activity.get(chatId);
		if (entry?.timer) clearTimeout(entry.timer);
		this.activity.delete(chatId);
	}

	private onStep(row: ChatRow, step: ChatActivity): void {
		const entry = this.activity.get(row.id) ?? { now: nextActivity(null, step), sentAt: 0, timer: null };
		entry.now = nextActivity(this.activity.has(row.id) ? entry.now : null, step);
		this.activity.set(row.id, entry);
		if (entry.timer) return;
		const send = () => {
			entry.timer = null;
			entry.sentAt = Date.now();
			if (this.activity.get(row.id) === entry) void this.announce(row, "running").catch(() => {});
		};
		const wait = entry.sentAt + CAPTION_MS - Date.now();
		if (wait <= 0) send();
		else {
			entry.timer = setTimeout(send, wait);
			entry.timer.unref?.();
		}
	}

	/** The line a block shows: the step the agent is on, a command without its `cd …` in front. */
	private caption(chatId: string): string | null {
		const now = this.activity.get(chatId)?.now;
		if (!now) return null;
		return rowActivityText(now.text) ?? now.steps.at(-1) ?? null;
	}

	async state(row: ChatRow, status: ChatStatus = row.status): Promise<BlockChatState> {
		const working = !row.closedAt && (status === "running" || (await this.chats.working(row)));
		// A question nobody answered yet: the block says so, since its chat is not on screen.
		const questions = !working && !row.closedAt && status === "awaiting_input" ? await this.chats.openQuestions(row.id) : [];
		return { blockId: row.blockId!, sheetId: row.sheetId, chatId: row.id, title: row.blockTitle, status, working, caption: working ? this.caption(row.id) : null, questions };
	}

	private async announce(row: ChatRow, status?: ChatStatus): Promise<void> {
		// The row a hook hands over may be from before the turn: its status is read again unless the hook says it.
		const fresh = status ? row : ((await this.chats.byId(row.id)) ?? row);
		const state = await this.state(row.closedAt ? row : fresh, status ?? fresh.status);
		const event = { workspaceId: row.workspaceId, ...state, closed: !!row.closedAt };
		// The block's title, what its agent is doing and what it asks are the chat's own: only on its channel. The
		// workspace hears that it changed and how it stands (`hub.ts` opens `chat:<id>` per `chatAccess`).
		this.deps.broker.publish(`chat:${row.id}`, "block-chat.changed", event);
		const { title: _title, caption: _caption, questions: _questions, ...notice } = event;
		this.deps.broker.publish(`ws:${row.workspaceId}`, "block-chat.changed", { ...notice, title: null, caption: null, questions: [] });
	}

	/**
	 * The block chats of a workspace a person may see: those on tabs they may open. `sheet`: one tab's only (`first`
	 * for the first tab).
	 */
	async list(workspaceId: string, viewer: { userId: string; role: WorkspaceRole }, sheet?: string): Promise<BlockChatState[]> {
		const open = new Set((await visibleSheets(this.deps.db, viewer.userId, { workspaceId, role: viewer.role })).map((s) => s.sheet.id));
		const rows = (await this.chats.blockChats(workspaceId)).filter((row) => (row.sheetId === null || open.has(row.sheetId)) && (sheet === undefined || (sheet === "first" ? row.sheetId === null : row.sheetId === sheet)));
		return Promise.all(rows.map((row) => this.state(row)));
	}
}
