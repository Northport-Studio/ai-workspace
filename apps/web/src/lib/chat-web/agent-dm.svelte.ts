/**
 * Agent DMs (plan W37): the workspace agent chat of before, now a DM with the agent in Chat. Each one is a chat row
 * of the person's own (no project, doc or block of its own, `scope: "workspace"`) in one of the org's projects, so
 * the old conversations show here unchanged: nothing is copied or moved. The `/[org]/chat/agent/[chat]` page makes
 * this system and hands it to `AgentDm.svelte`: the head (New, Fork, Close, Clear, Second opinion, History), the
 * queue, background turns, the composer with its `/` commands, dictation, compaction, the context meter, screen
 * capture and the agent's cards (questions, errors).
 */
import type { ChatQuestion } from "@yard/shared/chat";
import type { AgentProvider, ChatAttachment } from "@yard/shared/contract";
import { isWorkspacePath } from "@yard/shared/doc";
import { workspaceFileHref } from "#lib/uploads.ts";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { ChatRegistry, type ChatController, type ChatDto } from "#lib/chat/chat.svelte.ts";
import { AttachedThings } from "#lib/chat/attached.svelte.ts";
import { ChatCompaction } from "#lib/chat/compaction.svelte.ts";
import { chatCommands } from "#lib/chat/composer-commands.ts";
import { turnStage } from "#lib/chat/stage.ts";
import { Dictation, appendDictated } from "#lib/chat/dictation.svelte.ts";
import { canCaptureScreen, captureScreen } from "#lib/chat/screen-capture.ts";
import { ComposerState, type ComposerDeps } from "#lib/composer/composer.svelte.ts";
import type { TriggerChar } from "#lib/composer/triggers.ts";
import type { ComposerSuggestion } from "#lib/composer/types.ts";
import { messageBody } from "#lib/items/conversation.svelte.ts";
import type { StartChoice } from "#lib/patterns/start-work.svelte.ts";
import { chatTitleOf } from "#lib/workspace/workspace-chat.svelte.ts";
import type { ChatProject } from "./chat-model.ts";
import { forkText, loadAgentDms, type AgentDmEntry } from "./agent-dm-model.ts";

export { agentDmsOf, forkText, loadAgentDms, type AgentDmEntry } from "./agent-dm-model.ts";

export interface AgentDmDeps {
	me: () => { id: string; name: string } | null;
	projects: () => ChatProject[];
	/** `/[org]/chat/agent/<id>`. */
	href: (chatId: string) => string;
	/** `/[org]/chat`: where Close goes when no agent DM is left. */
	home: () => string;
	goto: (href: string, options?: { replaceState?: boolean }) => void;
	notify: (text: string, tone?: "default" | "error") => void;
	/** The list changed (a chat was started, closed or cleared): the sidebar reads it again. */
	changed?: () => void;
	upload?: ComposerDeps["upload"];
	storage?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
	org?: () => string | null;
	/** The org's slug, for the pages of what a chat is attached to. */
	slug?: () => string | null;
	/** The project a new chat runs in; unset: the open chat's, else the first one. */
	projectId?: () => string | null;
	/** The agent and account for a chat that `agent` answered in last (null: nobody has yet); null: the person's default. */
	choice?: (agent: string | null) => StartChoice | null;
	/** Added under a message as it is sent: what the person is looking at (Ask). */
	about?: () => string;
	/**
	 * The Ask panel: with no chat open the first message makes one, "New" leaves the chat and waits for that message,
	 * and the draft is the panel's, not the chat's.
	 */
	onDemand?: boolean;
}

const MOD_ENTER_KEY = "yard.chat.agent.modEnter";

export class AgentDmSystem {
	readonly fileSrc = (path: string): string | null => this.projectId && isWorkspacePath(path) ? workspaceFileHref(this.projectId, path) : null;
	chatId = $state<string | null>(null);
	projectId = $state<string | null>(null);
	controller = $state.raw<ChatController | null>(null);
	error = $state<string | null>(null);
	/** My agent DMs, for History and the sidebar. */
	history = $state.raw<AgentDmEntry[]>([]);
	busy = $state<"new" | "fork" | "close" | "clear" | "opinion" | "attach" | null>(null);
	/** What the chat was attached to when it was read, up to message `seq`; later ones come with their messages. */
	#attached = $state.raw<{ seq: number; list: ChatAttachment[] }>({ seq: 0, list: [] });
	/** The chat's name as it was read: one not among my own has no row in the history. */
	#title = $state<string | null>(null);
	/** "Attach to a task": its key as typed; null while it is closed. */
	attaching = $state<string | null>(null);
	/** The cards of what it made or is attached to. */
	readonly things: AttachedThings;
	/** Send with ⌘/Ctrl+Enter (Enter makes a new line); kept per browser. */
	modEnter = $state(false);
	/** The Second opinion box: what to ask another agent. */
	opinion = $state<string | null>(null);
	readonly composer: ComposerState;
	readonly dictation: Dictation;
	readonly compaction: ChatCompaction;
	readonly canCapture = canCaptureScreen();
	#registry: ChatRegistry | null = null;
	#registryProject: string | null = null;

	constructor(readonly deps: AgentDmDeps) {
		this.composer = new ComposerState({ upload: deps.upload, storage: deps.storage ?? null, suggest: (char, query) => this.suggest(char, query) });
		this.dictation = new Dictation(deps.org ?? (() => null));
		this.compaction = new ChatCompaction({
			toast: deps.notify,
			clear: (id) => this.#clearChat(id),
			controller: (id) => this.#registryFor(this.projectId ?? "").controller(id, null),
			onnext: (id) => deps.goto(deps.href(id), { replaceState: true }),
		});
		this.things = new AttachedThings({
			notify: deps.notify,
			place: () => {
				const p = this.project;
				const slug = deps.slug?.();
				return p && slug ? { project: p.id, org: slug, scope: p.key ?? p.id } : null;
			},
		});
		this.modEnter = deps.storage?.getItem(MOD_ENTER_KEY) === "1";
	}

	/** The items and automations this chat is attached to. */
	readonly attached: ChatAttachment[] = $derived.by(() => {
		const { seq, list } = this.#attached;
		const out = [...list];
		for (const m of this.controller?.messages ?? []) if (m.attached && m.seq > seq && !out.some((a) => a.objectId === m.attached!.objectId)) out.push(m.attached);
		return out;
	});

	/** What is going on while a reply is on its way; null when nothing is. */
	get stage(): string | null {
		const c = this.controller;
		return c ? turnStage({ live: c.live, queue: c.queue, running: c.running }) : this.composer.sending ? "Sending it to the computer" : null;
	}

	get project(): ChatProject | null {
		return this.deps.projects().find((p) => p.id === this.projectId) ?? null;
	}

	get title(): string {
		return this.history.find((h) => h.id === this.chatId)?.title ?? this.#title ?? "Agent";
	}

	get questions(): ChatQuestion[] {
		return (this.controller?.openQuestions?.questions ?? []) as ChatQuestion[];
	}

	/** The `/` commands of this chat; the composer offers them as the first word. */
	get commands() {
		const c = this.controller;
		return chatCommands({
			running: !!c?.running,
			stop: () => void c?.stop(),
			model: () => this.deps.notify("Pick the agent and model in Settings › Agents."),
			attach: () => this.deps.notify("Use the paperclip to attach files."),
			screenshot: this.canCapture ? () => void this.capture() : undefined,
			newChat: () => void this.newChat(),
			newChatSummary: "Start another agent DM",
			fork: () => void this.fork(),
			clear: c?.messages.length ? () => void this.clear() : undefined,
			compact: c?.messages.length ? () => void this.compact() : undefined,
			discard: () => this.composer.clear(),
		});
	}

	suggest(char: TriggerChar, query: string): ComposerSuggestion[] {
		if (char !== "/") return [];
		const q = query.toLowerCase();
		return this.commands.filter((c) => c.name.startsWith(q)).map((c) => ({ id: `cmd:${c.name}`, label: `/${c.name}`, token: `/${c.name} `, icon: "terminal", meta: c.summary }));
	}

	setModEnter(on: boolean): void {
		this.modEnter = on;
		this.deps.storage?.setItem(MOD_ENTER_KEY, on ? "1" : "0");
	}

	#registryFor(projectId: string): ChatRegistry {
		if (!this.#registry || this.#registryProject !== projectId) {
			this.#registry?.dispose();
			const ws = projectId;
			this.#registry = new ChatRegistry({ workspaceId: () => ws, user: () => this.deps.me() ?? { id: "", name: "" } });
			this.#registryProject = projectId;
		}
		return this.#registry;
	}

	async loadHistory(): Promise<void> {
		const me = this.deps.me()?.id;
		if (!me) return;
		this.history = await loadAgentDms(this.deps.projects(), me);
	}

	/** Opens one chat (the address's). */
	async open(chatId: string): Promise<void> {
		if (this.chatId === chatId && this.controller) return;
		this.chatId = chatId;
		this.error = null;
		if (!this.deps.onDemand) this.composer.setKey(`agent:${chatId}`);
		try {
			const chat = await unwrap(api.GET("/v1/chats/{id}", { params: { path: { id: chatId } } }));
			if (this.chatId !== chatId) return;
			this.#show(chat);
		} catch (err) {
			if (this.chatId === chatId) {
				this.error = errorText(err);
				this.controller = null;
			}
		}
	}

	#show(chat: ChatDto): void {
		this.projectId = chat.workspaceId;
		this.#take(chat);
		const controller = this.#registryFor(chat.workspaceId).controller(chat.id, chat.containerId);
		controller.adopt(chat);
		void controller.loadUsage();
		this.controller = controller;
	}

	#take(chat: ChatDto): void {
		this.#attached = { seq: chat.messages.at(-1)?.seq ?? 0, list: chat.attached };
		this.#title = chat.title;
	}

	async #attach(act: (id: string) => Promise<ChatDto>, done: (chat: ChatDto) => string): Promise<boolean> {
		const id = this.chatId;
		if (!id || this.busy) return false;
		this.busy = "attach";
		try {
			const chat = await act(id);
			if (this.chatId === id) {
				this.controller?.adopt(chat);
				this.#take(chat);
			}
			this.deps.notify(done(chat));
			return true;
		} catch (err) {
			this.deps.notify(errorText(err), "error");
			return false;
		} finally {
			this.busy = null;
		}
	}

	/** Makes a task from this chat: it is that task's chat from then on. */
	toTask(): Promise<boolean> {
		return this.#attach(
			(id) => unwrap(api.POST("/v1/chats/{id}/item", { params: { path: { id } }, body: {} })),
			(chat) => `This chat is now the chat of ${chat.attached.at(-1)?.key ?? "the task"}`,
		);
	}

	/** This chat becomes the chat of a task that exists (`attaching`: its key). */
	async attachTo(): Promise<void> {
		const item = this.attaching?.trim().toUpperCase();
		if (!item) return;
		const ok = await this.#attach(
			(id) => unwrap(api.POST("/v1/chats/{id}/attach", { params: { path: { id } }, body: { item } })),
			() => `This chat is now the chat of ${item}`,
		);
		if (ok) this.attaching = null;
	}

	detach(a: ChatAttachment): Promise<boolean> {
		return this.#attach(
			(id) => unwrap(api.DELETE("/v1/chats/{id}/attach/{object}", { params: { path: { id, object: a.objectId } } })),
			() => `No longer the chat of ${a.key ?? a.title}`,
		);
	}

	/** No chat is open: the next message makes one (`onDemand`). */
	blank(): void {
		this.#attached = { seq: 0, list: [] };
		this.#title = null;
		this.chatId = null;
		this.controller = null;
		this.error = null;
	}

	#picked = $state.raw<{ chatId: string | null; to: StartChoice } | null>(null);

	/** Who a message goes to: what was picked in this chat, else the agent that answers in it, else the person's default. */
	get choice(): StartChoice | null {
		if (this.#picked && this.#picked.chatId === this.chatId) return this.#picked.to;
		return this.deps.choice?.(this.controller?.messages.findLast((m) => m.agent)?.agent?.provider ?? null) ?? null;
	}

	pick(to: StartChoice): void {
		this.#picked = { chatId: this.chatId, to };
	}

	get #agent(): { provider?: AgentProvider; accountId?: string } {
		const choice = this.choice;
		return choice ? { provider: choice.agent as AgentProvider, accountId: choice.accountId } : {};
	}

	/** Send what is in the composer; a `/command` alone runs it instead. */
	async send(): Promise<boolean> {
		if (!this.controller && this.deps.onDemand && this.composer.canSend) await this.#make(this.composer.value);
		const c = this.controller;
		if (!c) return false;
		const text = this.composer.value.trim();
		const command = /^\/([a-z]+)\s*$/.exec(text)?.[1];
		const run = command ? this.commands.find((cmd) => cmd.name === command) : undefined;
		if (run) {
			this.composer.clear();
			run.run?.();
			return true;
		}
		return this.composer.submit(async (msg) => {
			const about = this.deps.about?.();
			const ok = await c.send([messageBody(msg), about].filter(Boolean).join("\n\n"), { attachments: msg.files, ...this.#agent });
			if (!ok) throw new Error(c.problem?.message ?? c.error ?? "The message was not sent.");
			return ok;
		});
	}

	/** A new agent DM in this chat's project (or the first one), opened at once. */
	async newChat(text?: string, options?: { replaceState?: boolean }): Promise<string | null> {
		if (this.deps.onDemand && !text?.trim()) {
			this.blank();
			this.deps.changed?.();
			return null;
		}
		const id = await this.#make(text ?? "New chat", text);
		if (id) this.deps.goto(this.deps.href(id), options);
		return id;
	}

	/** Makes a chat titled from `title` and shows it, its first message `text` when given. */
	async #make(title: string, text?: string): Promise<string | null> {
		const ws = this.deps.projectId?.() ?? this.projectId ?? this.deps.projects()[0]?.id;
		if (!ws) {
			this.deps.notify("Make a project first: an agent DM runs in one.", "error");
			return null;
		}
		this.busy = "new";
		try {
			const made = await unwrap(api.POST("/v1/projects/{ws}/chats", { params: { path: { ws } }, body: { title: chatTitleOf(title) } }));
			if (this.deps.onDemand) {
				this.chatId = made.id;
				this.#show(made);
			}
			if (text?.trim()) await this.#registryFor(ws).controller(made.id, null).send(text, this.#agent);
			this.deps.changed?.();
			return made.id;
		} catch (err) {
			this.deps.notify(errorText(err), "error");
			return null;
		} finally {
			this.busy = null;
		}
	}

	/** Fork: a new agent DM that starts from what was said here, with the composer's text as its first ask. */
	async fork(): Promise<void> {
		const c = this.controller;
		if (!c) return;
		const next = this.composer.value;
		const id = await this.newChat(forkText(c.messages, next));
		if (id) this.composer.clear();
	}

	async close(): Promise<void> {
		const id = this.chatId;
		if (!id) return;
		this.busy = "close";
		try {
			await unwrap(api.DELETE("/v1/chats/{id}", { params: { path: { id } } }));
			this.#registry?.forget(id);
			this.history = this.history.filter((h) => h.id !== id);
			this.deps.changed?.();
			const next = this.history[0];
			this.deps.goto(next ? this.deps.href(next.id) : this.deps.home(), { replaceState: true });
		} catch (err) {
			this.deps.notify(errorText(err), "error");
		} finally {
			this.busy = null;
		}
	}

	async #clearChat(id: string): Promise<string | false> {
		try {
			const fresh = await unwrap(api.POST("/v1/chats/{id}/clear", { params: { path: { id } } }));
			this.#registry?.forget(id);
			this.deps.changed?.();
			return fresh.id;
		} catch (err) {
			this.deps.notify(errorText(err), "error");
			return false;
		}
	}

	/** Clear: this chat is closed (its messages are kept) and an empty one takes its place. */
	async clear(): Promise<void> {
		const id = this.chatId;
		if (!id) return;
		this.busy = "clear";
		const next = await this.#clearChat(id);
		this.busy = null;
		if (next) this.deps.goto(this.deps.href(next), { replaceState: true });
	}

	async compact(): Promise<void> {
		if (this.controller) await this.compaction.compact(this.controller);
	}

	/** Second opinion: another agent answers the question from this chat's context; it shows in the chat. */
	async secondOpinion(): Promise<void> {
		const id = this.chatId;
		const text = this.opinion?.trim();
		if (!id || !text) return;
		this.busy = "opinion";
		try {
			const sourceSeq = this.controller?.messages.at(-1)?.seq;
			await unwrap(api.POST("/v1/chats/{id}/second-opinions", { params: { path: { id } }, body: { text, ...(sourceSeq ? { sourceSeq } : {}) } }));
			this.opinion = null;
			this.deps.notify("Asked for a second opinion");
		} catch (err) {
			this.deps.notify(errorText(err), "error");
		} finally {
			this.busy = null;
		}
	}

	async capture(): Promise<void> {
		const file = await captureScreen();
		if (file) this.composer.addFiles([file]);
	}

	dictate(): void {
		this.dictation.toggle((phrase) => this.composer.input(appendDictated(this.composer.value, phrase)));
	}

	dispose(): void {
		this.things.dispose();
		this.dictation.stop();
		this.#registry?.dispose();
		this.#registry = null;
	}
}
