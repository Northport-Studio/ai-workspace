/**
 * Live remote agent sessions (plan 20). A child chat whose agent works on another computer of the org runs its turns
 * there (`agent.turn` with `session`, see `ChatEngine.remoteSessionTarget`), over the same runner stream and broker
 * channel as any turn. Its parent chat shows it as one card: this follows the child's events and rewrites the card in
 * place (`ChatEngine.update`, a `chat.message` on the parent's channel), at most once a second while it runs, and once
 * more with a summary when the turn ends.
 */
import type { AgentEvent, RemoteSessionCard } from "@yard/shared/contract";
import { redact } from "@yard/shared/redact";
import { and, desc, eq } from "drizzle-orm";
import { chat, chatMessage } from "../../db/schema/index.ts";
import type { ChatRemoteSession } from "../../db/schema/agent.ts";
import type { AppDeps } from "../../deps.ts";
import type { ChatRow, TurnEnd } from "./engine.ts";

/** How often a running card is rewritten at most. */
export const CARD_EVERY_MS = 1000;
const TEXT_CHARS = 1200;
const STEPS = 6;
const OUTPUT_LINES = 8;
const SUMMARY_CHARS = 400;

interface Following {
	card: RemoteSessionCard;
	parentId: string;
	messageId: string;
	/** Step ids, alongside `card.steps`. */
	stepIds: string[];
	/** A reply block streamed since the last whole one: the whole one is not added again. */
	streamed: boolean;
	timer: ReturnType<typeof setTimeout> | null;
	lastWrite: number;
	writing: Promise<unknown>;
}

/** A new card, as the parent's message first carries it. */
export function newCard(input: { chatId: string; title: string; agent: string; computer: string }): RemoteSessionCard {
	return { ...input, folder: null, state: "starting", text: "", steps: [], output: [], summary: null, updatedAt: new Date().toISOString() };
}

const tail = (text: string, n: number) => (text.length > n ? `…${text.slice(-(n - 1))}` : text);

export class RemoteSessionCards {
	private readonly following = new Map<string, Promise<Following | null>>();
	/** The time limit of each running turn (the one its permission prompt showed). */
	private readonly limits = new Map<string, ReturnType<typeof setTimeout>>();

	constructor(private readonly deps: AppDeps) {}

	install(): void {
		this.deps.chats.turnEvent.push((row, event) => {
			if (row.remoteSession) void this.onEvent(row, event).catch((err) => console.error(JSON.stringify({ tag: "remote_card_event_failed", chatId: row.id, error: String(err) })));
		});
		this.deps.chats.turnEnded.push((end) => (end.chat.remoteSession ? this.onEnd(end) : Promise.resolve()));
	}

	/** The card of a session, read once per turn from its parent's message. */
	private follow(row: ChatRow): Promise<Following | null> {
		let at = this.following.get(row.id);
		if (!at) {
			at = (async () => {
				const fresh = (await this.deps.chats.byId(row.id)) ?? row;
				const remote = fresh.remoteSession;
				if (!remote?.cardMessageId || !fresh.parentChatId) return null;
				const [message] = await this.deps.db.select().from(chatMessage).where(eq(chatMessage.id, remote.cardMessageId));
				const card = message?.meta.remoteSession;
				if (!card) return null;
				return { card: { ...card, folder: remote.folder ?? card.folder }, parentId: fresh.parentChatId, messageId: remote.cardMessageId, stepIds: [], streamed: false, timer: null, lastWrite: 0, writing: Promise.resolve() };
			})();
			this.following.set(row.id, at);
		}
		return at;
	}

	private async onEvent(row: ChatRow, event: AgentEvent): Promise<void> {
		const f = await this.follow(row);
		if (!f) return;
		const card = f.card;
		switch (event.type) {
			case "started":
				this.limit(row);
				// A new turn of the session: what the last one said makes room.
				Object.assign(card, { state: "running", text: "", steps: [], output: [], summary: null });
				f.stepIds = [];
				f.streamed = false;
				return this.flush(row.id, f, true);
			case "folder":
				card.folder = event.path;
				await this.keepFolder(row.id, event.path);
				return this.flush(row.id, f, true);
			case "text.delta":
				if (event.parent) return;
				card.text = tail(redact(card.text + event.text), TEXT_CHARS);
				f.streamed = true;
				break;
			case "message":
				if (event.parent) return;
				if (!f.streamed) card.text = tail(redact(card.text ? `${card.text}\n\n${event.text}` : event.text), TEXT_CHARS);
				else card.text = tail(card.text + "\n\n", TEXT_CHARS);
				f.streamed = false;
				break;
			case "tool": {
				if (event.parent) return;
				let at = f.stepIds.indexOf(event.id);
				if (at === -1) {
					f.stepIds.push(event.id);
					card.steps.push({ label: redact(event.label).slice(0, 200), kind: event.kind, done: false });
					at = card.steps.length - 1;
				}
				if (event.phase === "end") {
					card.steps[at] = { ...card.steps[at]!, done: true, ok: event.ok ?? true, ...(event.label ? { label: redact(event.label).slice(0, 200) } : {}) };
					// What a command printed: its last lines, as a terminal would show them.
					const lines = event.output ? redact(event.output).split("\n").filter((l) => l.trim()) : [];
					if (lines.length) card.output = [...card.output, ...lines.map((l) => l.slice(0, 300))].slice(-OUTPUT_LINES);
				}
				if (card.steps.length > STEPS) {
					card.steps = card.steps.slice(-STEPS);
					f.stepIds = f.stepIds.slice(-STEPS);
				}
				break;
			}
			default:
				return;
		}
		return this.flush(row.id, f, false);
	}

	/** A turn running past the session's time limit is stopped, as the permission prompt said it would be. */
	private limit(row: ChatRow): void {
		const minutes = row.remoteSession?.timeoutMinutes;
		this.unlimit(row.id);
		if (!minutes) return;
		const timer = setTimeout(() => {
			this.limits.delete(row.id);
			console.log(JSON.stringify({ tag: "remote_session_time_limit", chatId: row.id, minutes }));
			void this.deps.chats.halt(row).catch((err) => console.error(JSON.stringify({ tag: "remote_session_halt_failed", chatId: row.id, error: String(err) })));
		}, minutes * 60_000);
		timer.unref?.();
		this.limits.set(row.id, timer);
	}

	private unlimit(chatId: string): void {
		const timer = this.limits.get(chatId);
		if (timer) clearTimeout(timer);
		this.limits.delete(chatId);
	}

	/** The folder goes with the chat: later turns reuse it, and the card shows it after a reload. */
	private async keepFolder(chatId: string, folder: string): Promise<void> {
		const fresh = await this.deps.chats.byId(chatId);
		if (!fresh?.remoteSession) return;
		const next: ChatRemoteSession = { ...fresh.remoteSession, folder };
		await this.deps.db.update(chat).set({ remoteSession: next }).where(eq(chat.id, chatId));
	}

	/** Rewrites the card now, or once `CARD_EVERY_MS` has passed since the last time. */
	private flush(chatId: string, f: Following, now: boolean): Promise<void> {
		const wait = now ? 0 : Math.max(0, f.lastWrite + CARD_EVERY_MS - Date.now());
		if (wait === 0) {
			if (f.timer) clearTimeout(f.timer);
			f.timer = null;
			return this.write(chatId, f);
		}
		if (!f.timer) {
			f.timer = setTimeout(() => {
				f.timer = null;
				void this.write(chatId, f);
			}, wait);
			f.timer.unref?.();
		}
		return Promise.resolve();
	}

	private write(chatId: string, f: Following): Promise<void> {
		f.lastWrite = Date.now();
		const card = { ...f.card, steps: [...f.card.steps], output: [...f.card.output], updatedAt: new Date().toISOString() };
		const next = f.writing.then(async () => {
			const parent = await this.deps.chats.byId(f.parentId);
			if (!parent) return;
			const [message] = await this.deps.db.select().from(chatMessage).where(eq(chatMessage.id, f.messageId));
			if (!message) return;
			await this.deps.chats.update(parent, f.messageId, { text: message.text, meta: { ...message.meta, remoteSession: card } });
		});
		f.writing = next.catch((err) => console.error(JSON.stringify({ tag: "remote_card_write_failed", chatId, error: String(err) })));
		return f.writing as Promise<void>;
	}

	/** The turn ended: the card says how, with a summary of the reply, and stops following until the next turn. */
	private async onEnd(end: TurnEnd): Promise<void> {
		if (!end.continues) this.unlimit(end.chat.id);
		const f = await this.follow(end.chat);
		this.following.delete(end.chat.id);
		if (!f) return;
		if (f.timer) clearTimeout(f.timer);
		f.timer = null;
		// Carried on by itself after its computer dropped: still running.
		if (end.continues) return void (await this.write(end.chat.id, f));
		const [last] = await this.deps.db.select({ text: chatMessage.text }).from(chatMessage).where(and(eq(chatMessage.chatId, end.chat.id), eq(chatMessage.role, "agent"))).orderBy(desc(chatMessage.seq)).limit(1);
		f.card.state = end.cancelled ? "stopped" : end.error ? "failed" : "done";
		const reply = redact(last?.text ?? "").trim();
		f.card.summary = end.cancelled ? "Stopped." : end.error ? tail(end.error.message, SUMMARY_CHARS) : reply ? (reply.length > SUMMARY_CHARS ? `${reply.slice(0, SUMMARY_CHARS - 1)}…` : reply) : "Done.";
		for (const step of f.card.steps) if (!step.done) Object.assign(step, { done: true, ok: false });
		await this.write(end.chat.id, f);
	}
}
