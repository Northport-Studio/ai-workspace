/**
 * The Inbox (plan W, W31–W32): the person's threads in the org, a sidebar view and filters over them, the open
 * thread with its messages and internal chat, the selection and its bulk bar, folders, and a new message. Threads
 * change live on the person's topic (`inbox.entry`, `inbox.thread`); the internal chat's messages on
 * `conversation.message`. The page and its parts get this as a prop (`getInbox`); none of them fetch.
 */
import { getContext, setContext } from "svelte";
import type { ConversationMessageDto, InboxFolder, InboxMessage, InboxOffer, InboxReply, InboxStatus, InboxThread } from "@yard/shared/contract";
import { errorText } from "#lib/format/nav.ts";
import { subscribeTopic } from "#lib/realtime/topics.ts";
import { askContext, type AskChip } from "#lib/ask/ask-context.svelte.ts";
import { recall, remember } from "#lib/state/recall.ts";
import { ComposerState } from "#lib/composer/composer.svelte.ts";
import { appComposer } from "#lib/composer/composer-app.ts";
import { messageBody } from "#lib/items/conversation.svelte.ts";
import { sharedBody } from "#lib/chat-web/message-cards.ts";
import { apiInboxClient, type InboxClient } from "./inbox-client.ts";
import { inboxQuery, INBOX_VIEWS, openOffers, snoozeChoices, sortThreads, stepThread, type InboxFilters, type InboxShow, type InboxSort, type SnoozeChoice } from "./inbox-model.ts";

export interface InboxProject {
	id: string;
	key: string | null;
	name: string;
	hue: number;
}

export interface InboxDeps {
	org: () => { id: string; slug: string } | null;
	me: () => { id: string; name: string } | null;
	projects: () => InboxProject[];
	people: () => { id: string; name: string }[];
	goto: (href: string) => void;
	/** `open`: a link the toast offers instead of Undo (the channel a thread was shared to). */
	notify: (text: string, tone?: "default" | "error", undo?: () => void, open?: { label: string; run: () => void }) => void;
	client?: InboxClient;
	/** Listens on the person's topic; tests pass their own. */
	listen?: (userId: string, handler: (name: string, payload: unknown) => void) => () => void;
	now?: () => Date;
}

const defaultListen = (userId: string, handler: (name: string, payload: unknown) => void) =>
	subscribeTopic("user", userId, ["inbox.entry", "inbox.thread", "conversation.message"], (event) => handler(event.name, event.payload));

/** Puts `t` in its place in a newest-first list (or takes it out when `keep` says it no longer belongs). */
export function placeThread(list: readonly InboxThread[], t: InboxThread, keep = true): InboxThread[] {
	const rest = list.filter((x) => x.id !== t.id);
	if (!keep) return rest;
	const at = rest.findIndex((x) => x.lastActivityAt < t.lastActivityAt || (x.lastActivityAt === t.lastActivityAt && x.id < t.id));
	return at < 0 ? [...rest, t] : [...rest.slice(0, at), t, ...rest.slice(at)];
}

/** Whether a thread still belongs in the list's view after a change. */
export function belongs(view: ReturnType<typeof inboxQuery>["view"], t: InboxThread, now: Date): boolean {
	const e = t.entry;
	const snoozed = !!e && ((!!e.snoozedUntil && new Date(e.snoozedUntil) > now) || (!!e.snoozeCondition && !e.snoozedUntil));
	switch (view) {
		case "inbox":
			return !!e && !e.archivedAt && !snoozed;
		case "unread":
			return !!e && !e.readAt && !e.archivedAt && !snoozed;
		case "archived":
			return !!e?.archivedAt;
		case "snoozed":
			return snoozed;
		case "waiting-us":
			return t.status === "waiting_us";
		case "waiting-client":
			return t.status === "waiting_client";
		case "sent":
			// Who wrote in it is not on the thread: a thread stays when it was listed (`put`), a new one waits for a reload.
			return false;
		default:
			return true;
	}
}

/** The open thread's internal chat (a conversation of kind `inbox`): team and agents, never the sender. */
export class ThreadChat {
	conversationId = $state<string | null>(null);
	messages = $state.raw<ConversationMessageDto[]>([]);
	draft = $state("");
	sending = $state(false);
	error = $state<string | null>(null);
	/** The agent the composer's picker added to this chat (an account id); it answers when @-named. */
	agent = $state<string | null>(null);
	#added = new Set<string>();

	constructor(
		readonly threadId: string,
		private readonly client: InboxClient,
	) {}

	/** Picks the chat's agent: added to the conversation with the next message. */
	pickAgent(accountId: string): void {
		this.agent = accountId;
	}

	async load(conversationId: string | null): Promise<void> {
		this.conversationId = conversationId;
		if (!conversationId) return;
		try {
			this.messages = await this.client.messages(conversationId);
		} catch (err) {
			this.error = errorText(err);
		}
	}

	/** Makes the chat on first use: its id, for the composer's uploads. */
	async ensure(): Promise<string> {
		if (!this.conversationId) this.conversationId = (await this.client.chat(this.threadId)).conversationId;
		return this.conversationId;
	}

	async send(text = this.draft, attachments: string[] = []): Promise<boolean> {
		if ((!text.trim() && !attachments.length) || this.sending) return false;
		this.sending = true;
		try {
			const id = await this.ensure();
			if (this.agent && !this.#added.has(this.agent)) {
				await this.client.addAgent(id, this.agent).catch(() => {});
				this.#added.add(this.agent);
			}
			const sent = await this.client.post(id, text.trim(), attachments);
			this.received(sent);
			this.draft = "";
			this.error = null;
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.sending = false;
		}
	}

	received(m: ConversationMessageDto): void {
		if (m.conversationId !== this.conversationId) return;
		const rest = this.messages.filter((x) => x.id !== m.id);
		this.messages = [...rest, m].sort((a, b) => a.seq - b.seq);
	}
}

type InboxList = Awaited<ReturnType<InboxClient["list"]>>;

export type NewMessageTo = { kind: "agent"; accountId: string } | { kind: "people"; ids: string[] };

export class InboxSystem {
	readonly deps: InboxDeps;
	readonly client: InboxClient;

	filters = $state<InboxFilters>({ view: "", show: "all", project: null, folder: null, search: "" });
	threads = $state.raw<InboxThread[]>([]);
	unread = $state(0);
	nextCursor = $state<string | null>(null);
	loading = $state(false);
	loaded = $state(false);
	error = $state<string | null>(null);
	invalid = $state.raw<string[]>([]);
	folders = $state.raw<InboxFolder[]>([]);
	agents = $state.raw<{ accountId: string; provider: string; label: string }[]>([]);

	selected = $state.raw<Set<string>>(new Set());
	currentId = $state<string | null>(null);
	messages = $state.raw<InboxMessage[]>([]);
	detailLoading = $state(false);
	chat = $state.raw<ThreadChat | null>(null);
	/** The reply box under the letters is open (mail threads). */
	replying = $state(false);
	replyDraft = $state("");
	/** How the reply box sends: to the sender, to all, tomorrow 08:00, or once the item's tests pass. */
	replyMode = $state<"reply" | "all" | "tomorrow" | "tests">("reply");
	busy = $state(false);
	/** The list's order (the toolbar's sort menu). */
	sort = $state<InboxSort>("newest");
	/** How many unread threads each view and folder has (the phone's folders sheet); `+` past a page. */
	counts = $state.raw<Record<string, string>>({});
	/** The item the open thread is about, for its Issue status field. */
	issue = $state.raw<Awaited<ReturnType<InboxClient["item"]>>>(null);

	/** The thread chat's composer: uploads go to the thread's project (the chat's workspace). */
	readonly composer: ComposerState;
	/** New message's composer: its files go to the org's first project (the DM does not exist until it sends). */
	readonly draft: ComposerState;

	#seq = 0;

	constructor(deps: InboxDeps) {
		this.deps = deps;
		this.client = deps.client ?? apiInboxClient;
		this.composer = new ComposerState(appComposer({ workspace: () => this.workspaceOf(this.current), conversation: () => this.chat?.conversationId ?? null }));
		this.draft = new ComposerState(appComposer({ workspace: () => this.workspaceOf(null) }));
	}

	/** Where a thread's files go: its project, else the org's first (as the API puts its chat). */
	workspaceOf(t: InboxThread | null): string | null {
		return t?.projectId ?? this.deps.projects()[0]?.id ?? null;
	}

	/** Sends the chat composer's message (its text, files and linked objects). */
	async sendChat(): Promise<boolean> {
		const chat = this.chat;
		if (!chat) return false;
		return this.composer.submit(async (msg) => {
			if (!(await chat.send(messageBody(msg), msg.files))) throw new Error(chat.error ?? "Could not send");
		});
	}

	get now(): Date {
		return this.deps.now?.() ?? new Date();
	}

	get current(): InboxThread | null {
		return this.threads.find((t) => t.id === this.currentId) ?? this.#detached;
	}
	/** The open thread when it has left the list (archived from the pane): still shown until another opens. */
	#detached = $state.raw<InboxThread | null>(null);

	get query() {
		return inboxQuery(this.filters);
	}

	/** The threads in the list's order. */
	get list(): InboxThread[] {
		return sortThreads(this.threads, this.sort);
	}

	/** Reads the unread count of every view (`views` key: the view's id) and folder (`folder:<id>`). */
	async loadCounts(): Promise<void> {
		const org = this.deps.org();
		if (!org) return;
		const count = async (key: string, filters: Partial<InboxFilters>) => {
			try {
				const q = inboxQuery({ view: "", show: "unread", project: null, folder: null, search: "", ...filters });
				const list = await this.client.list(org.id, { ...q, view: q.view === "inbox" ? "unread" : q.view });
				const n = list.threads.filter((t) => !t.entry?.readAt).length;
				return [key, n ? `${n}${list.nextCursor ? "+" : ""}` : ""] as const;
			} catch {
				return [key, ""] as const;
			}
		};
		const all = await Promise.all([...INBOX_VIEWS.map((v) => count(v.id, { view: v.id })), ...this.folders.map((f) => count(`folder:${f.id}`, { folder: f.id }))]);
		this.counts = Object.fromEntries(all);
	}

	projectOf(id: string | null): InboxProject | null {
		return id ? (this.deps.projects().find((p) => p.id === id) ?? null) : null;
	}

	personName(id: string | null): string | null {
		return id ? (this.deps.people().find((p) => p.id === id)?.name ?? null) : null;
	}

	/** Loads the list, the folders and the agents; follows the person's topic. Returns the stop. */
	start(): () => void {
		void this.load();
		void this.loadFolders();
		void this.client.agents().then((a) => (this.agents = a), () => {});
		const me = this.deps.me();
		if (!me) return () => {};
		return (this.deps.listen ?? defaultListen)(me.id, (name, payload) => this.event(name, payload));
	}

	event(name: string, payload: unknown): void {
		const org = this.deps.org();
		if (name === "conversation.message") {
			this.chat?.received(payload as ConversationMessageDto);
			return;
		}
		const p = payload as { orgId?: string; threadId?: string; entry?: InboxThread };
		if (!org || p.orgId !== org.id) return;
		if (name === "inbox.entry" && p.entry && typeof p.entry === "object" && "id" in p.entry) this.put(p.entry);
		else void this.load(true);
	}

	/** A thread as it is now: in its place, out of the list when it left the view. */
	put(next: InboxThread): void {
		const was = this.threads.find((x) => x.id === next.id);
		// Events carry the thread without its run (lists add it): keep the one listed.
		const t = next.run === undefined && was?.run !== undefined ? { ...next, run: was.run } : next;
		const keep = (belongs(this.query.view, t, this.now) || (this.query.view === "sent" && !!was)) && (!this.filters.project || t.projectId === this.filters.project) && (!this.filters.folder || t.entry?.folderId === this.filters.folder);
		this.threads = placeThread(this.threads, t, keep || (!!was && t.id === this.currentId));
		if (t.id === this.currentId) this.#detached = t;
		if (was && !!was.entry && !was.entry.readAt && (!t.entry || !!t.entry.readAt)) this.unread = Math.max(0, this.unread - 1);
		if (!was && t.entry && !t.entry.readAt && !t.entry.archivedAt) this.unread += 1;
	}

	async load(quiet = false): Promise<void> {
		const org = this.deps.org();
		if (!org) return;
		const seq = ++this.#seq;
		const key = `inbox.list.${org.id}.${JSON.stringify(this.query)}`;
		// A view seen before shows what it had at once, and is read again behind it.
		const had = quiet ? undefined : recall<InboxList>(key);
		if (had) this.#take(had);
		else if (!quiet) this.loading = true;
		try {
			const list = await this.client.list(org.id, this.query);
			if (seq !== this.#seq) return;
			this.#take(remember(key, list));
			this.error = null;
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) {
				this.loading = false;
				this.loaded = true;
			}
		}
	}

	#take(list: InboxList): void {
		this.threads = list.threads;
		this.unread = list.unread;
		this.nextCursor = list.nextCursor;
		this.invalid = list.invalid;
		this.loaded = true;
	}

	async more(): Promise<void> {
		const org = this.deps.org();
		if (!org || !this.nextCursor || this.loading) return;
		this.loading = true;
		try {
			const list = await this.client.list(org.id, { ...this.query, cursor: this.nextCursor });
			this.threads = [...this.threads, ...list.threads.filter((t) => !this.threads.some((x) => x.id === t.id))];
			this.nextCursor = list.nextCursor;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loading = false;
		}
	}

	/** Changes the view or a filter and reads the list again; the selection goes. */
	setFilters(change: Partial<InboxFilters>): void {
		const next = { ...this.filters, ...change };
		if (JSON.stringify(next) === JSON.stringify(this.filters)) return;
		this.filters = next;
		this.selected = new Set();
		void this.load();
	}

	setShow(show: InboxShow): void {
		this.setFilters({ show });
	}

	// ---- the open thread ----

	/** Opens a thread (reads it when it was unread); null closes. */
	async open(id: string | null): Promise<void> {
		if (id === this.currentId) return;
		this.currentId = id;
		const key = `inbox.thread.${id}`;
		const had = id ? recall<Awaited<ReturnType<InboxClient["get"]>>>(key) : undefined;
		this.#detached = had?.thread ?? null;
		this.messages = had?.messages ?? [];
		this.replying = false;
		this.replyDraft = "";
		this.replyMode = "reply";
		this.chat = null;
		this.issue = null;
		this.composer.clear();
		if (!id) {
			askContext.clear("inbox.thread");
			return;
		}
		this.detailLoading = true;
		try {
			const detail = remember(key, await this.client.get(id));
			if (this.currentId !== id) return;
			this.#detached = detail.thread;
			this.messages = detail.messages;
			const chat = new ThreadChat(id, this.client);
			this.chat = chat;
			void chat.load(detail.thread.conversationId);
			void this.#loadIssue(detail.thread);
			this.#registerAsk(detail.thread);
			if (detail.thread.entry && !detail.thread.entry.readAt) void this.mark(id, "read");
		} catch (err) {
			this.error = errorText(err);
		} finally {
			if (this.currentId === id) this.detailLoading = false;
		}
	}

	async #loadIssue(t: InboxThread): Promise<void> {
		const org = this.deps.org();
		if (!org || !t.aboutItemId) return;
		try {
			const item = await this.client.item(org.id, t.aboutItemId);
			if (this.currentId === t.id) this.issue = item;
		} catch {
			// The field stays out; the About chip still links it.
		}
	}

	/** "Looking at": the thread, the item it is about and what it links. */
	#registerAsk(t: InboxThread): void {
		const chips: AskChip[] = [{ ref: `inbox:${t.id}`, label: t.subject, icon: "inbox" }];
		for (const l of t.links.slice(0, 4)) chips.push({ ref: l, label: l.split(":")[1] ?? l, icon: "link" as const });
		askContext.set("inbox.thread", chips);
	}

	close(): void {
		void this.open(null);
	}

	/** J / K: the next or previous thread of the list. */
	step(by: 1 | -1): void {
		const next = stepThread(this.list, this.currentId, by);
		if (next) void this.open(next.id);
	}

	// ---- per-copy actions ----

	async mark(id: string, action: "read" | "unread"): Promise<void> {
		const t = this.threads.find((x) => x.id === id) ?? (this.current?.id === id ? this.current : null);
		if (t?.entry) this.put({ ...t, entry: { ...t.entry, readAt: action === "read" ? this.now.toISOString() : null } });
		try {
			await this.client.entry(id, action);
		} catch (err) {
			this.deps.notify(`Could not mark it ${action}: ${errorText(err)}`, "error");
		}
	}

	async archive(id: string): Promise<void> {
		const t = this.threads.find((x) => x.id === id);
		const next = this.#afterLeaving(id);
		if (t?.entry) this.put({ ...t, entry: { ...t.entry, archivedAt: this.now.toISOString(), readAt: t.entry.readAt ?? this.now.toISOString() } });
		try {
			await this.client.entry(id, "archive");
			this.deps.notify(`Archived “${t?.subject ?? "the thread"}”`, "default", () => void this.unarchive(id));
			if (next !== undefined) void this.open(next);
		} catch (err) {
			this.deps.notify(`Could not archive: ${errorText(err)}`, "error");
			void this.load(true);
		}
	}

	async unarchive(id: string): Promise<void> {
		try {
			await this.client.entry(id, "unarchive");
			void this.load(true);
		} catch (err) {
			this.deps.notify(`Could not move it back: ${errorText(err)}`, "error");
		}
	}

	/** The thread to open after `id` leaves the list: the next one, else the previous; undefined when `id` is not open. */
	#afterLeaving(id: string): string | null | undefined {
		if (this.currentId !== id) return undefined;
		return (stepThread(this.threads, id, 1) ?? stepThread(this.threads, id, -1))?.id ?? null;
	}

	snoozeChoices(id: string): SnoozeChoice[] {
		const t = this.threads.find((x) => x.id === id) ?? this.current;
		return snoozeChoices(this.now, t?.aboutItemId ?? null);
	}

	async snooze(id: string, choice: SnoozeChoice): Promise<void> {
		const next = this.#afterLeaving(id);
		try {
			await this.client.snooze(id, choice.until ? { until: choice.until } : { condition: choice.condition! });
			this.threads = this.threads.filter((t) => t.id !== id || this.query.view === "snoozed" || this.query.view === "all");
			this.deps.notify(`Snoozed: ${choice.label.toLowerCase()}`, "default", () => void this.unsnooze(id));
			if (next !== undefined) void this.open(next);
		} catch (err) {
			this.deps.notify(`Could not snooze: ${errorText(err)}`, "error");
		}
	}

	async unsnooze(id: string): Promise<void> {
		try {
			await this.client.entry(id, "unsnooze");
			void this.load(true);
		} catch (err) {
			this.deps.notify(`Could not wake it: ${errorText(err)}`, "error");
		}
	}

	async file(id: string, folderId: string | null): Promise<void> {
		try {
			await this.client.file(id, folderId);
			const name = this.folders.find((f) => f.id === folderId)?.name;
			this.deps.notify(folderId ? `Filed in ${name ?? "the folder"}` : "Back in the inbox");
			void this.load(true);
		} catch (err) {
			this.deps.notify(`Could not file it: ${errorText(err)}`, "error");
		}
	}

	async markAllRead(): Promise<void> {
		const ids = this.threads.filter((t) => t.entry && !t.entry.readAt).map((t) => t.id);
		if (!ids.length) return;
		await this.#bulk(ids, "read", `Marked ${ids.length} as read`, () => void this.client.bulk({ threadIds: ids, action: "unread" }).then(() => this.load(true)));
	}

	// ---- the selection ----

	toggle(id: string): void {
		const next = new Set(this.selected);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		this.selected = next;
	}

	selectAll(on: boolean): void {
		this.selected = on ? new Set(this.threads.map((t) => t.id)) : new Set();
	}

	clearSelection(): void {
		this.selected = new Set();
	}

	get allSelected(): boolean {
		return this.threads.length > 0 && this.threads.every((t) => this.selected.has(t.id));
	}

	async bulkAction(action: "archive" | "read" | "unread" | "snooze" | "delete" | "done"): Promise<void> {
		const ids = [...this.selected];
		if (!ids.length) return;
		const n = ids.length;
		if (action === "snooze") {
			const until = snoozeChoices(this.now, null).find((c) => c.id === "tomorrow")!.until!;
			await this.#bulk(ids, "snooze", `Snoozed ${n} until tomorrow`, undefined, { snooze: { until } });
		} else if (action === "done") await this.#bulk(ids, "status", `Marked ${n} done`, undefined, { status: "done" });
		else if (action === "delete") await this.#bulk(ids, "delete", `Deleted ${n} from your inbox`);
		else await this.#bulk(ids, action, `${action === "archive" ? "Archived" : action === "read" ? "Marked as read:" : "Marked unread:"} ${n}`, action === "archive" ? () => void this.client.bulk({ threadIds: ids, action: "unarchive" }).then(() => this.load(true)) : undefined);
		this.selected = new Set();
	}

	async #bulk(ids: string[], action: "read" | "unread" | "archive" | "snooze" | "delete" | "status", text: string, undo?: () => void, extra: { snooze?: { until: string }; status?: InboxStatus } = {}): Promise<void> {
		this.busy = true;
		try {
			await this.client.bulk({ threadIds: ids, action, ...extra });
			this.deps.notify(text, "default", undo);
			await this.load(true);
		} catch (err) {
			this.deps.notify(`Could not do that: ${errorText(err)}`, "error");
		} finally {
			this.busy = false;
		}
	}

	// ---- the shared thread ----

	async setStatus(id: string, status: InboxStatus): Promise<void> {
		await this.#patch(id, { status });
	}

	async setOwner(id: string, ownerId: string | null): Promise<void> {
		await this.#patch(id, { ownerId });
	}

	async #patch(id: string, body: Parameters<InboxClient["patch"]>[1]): Promise<void> {
		try {
			this.put(await this.client.patch(id, body));
		} catch (err) {
			this.deps.notify(`Could not change it: ${errorText(err)}`, "error");
		}
	}

	/** Done: the thread's status, and the person's copy archived. */
	async done(id: string): Promise<void> {
		await this.#patch(id, { status: "done" });
		await this.archive(id);
	}

	/** Takes an offer inline (Approve, an answer, Retry, Confirm); `open` follows its ref. */
	async take(id: string, offer: InboxOffer, answer?: string): Promise<void> {
		if (offer.kind === "open") {
			if (offer.ref) this.deps.goto(this.hrefOf(offer.ref));
			return;
		}
		this.busy = true;
		try {
			const t = await this.client.offer(id, offer.id, answer);
			this.put(t);
			this.deps.notify(offer.kind === "answer" ? `Answered: ${answer ?? offer.label}` : `${offer.label}: done`);
		} catch (err) {
			this.deps.notify(`Could not ${offer.label.toLowerCase()}: ${errorText(err)}`, "error");
		} finally {
			this.busy = false;
		}
	}

	openOffers(t: InboxThread): InboxOffer[] {
		return openOffers(t);
	}

	/** The addresses of the last letter: Reply all answers them all (less our own). */
	replyAll(): { to: string[]; cc: string[] } {
		const last = this.messages.findLast((m) => m.kind === "mail_in");
		if (!last) return { to: [], cc: [] };
		// Our own addresses (what we sent from, and what the letter came in to when it is ours) stay out.
		const ours = new Set(this.messages.filter((m) => m.kind === "mail_out" && m.fromAddr).map((m) => m.fromAddr!.toLowerCase()));
		const theirs = (list: readonly string[]) => [...new Set(list)].filter((a) => !ours.has(a.toLowerCase()));
		const to = theirs([...(last.fromAddr ? [last.fromAddr] : []), ...last.toAddrs]);
		return { to, cc: theirs(last.ccAddrs).filter((a) => !to.includes(a)) };
	}

	/**
	 * Sends the reply: to the last sender, or everyone on the last letter (`all`); now, at a time, or once the item's
	 * tests pass (`schedule`).
	 */
	async reply(opts: { all?: boolean; schedule?: InboxReply["schedule"]; body?: string } = {}): Promise<boolean> {
		const t = this.current;
		const body = opts.body ?? this.replyDraft;
		if (!t || !body.trim()) return false;
		this.busy = true;
		try {
			const m = await this.client.reply(t.id, { body, ...(opts.all ? this.replyAll() : {}), ...(opts.schedule ? { schedule: opts.schedule } : {}) });
			this.messages = [...this.messages, m];
			this.replyDraft = "";
			this.replying = false;
			this.deps.notify(opts.schedule?.condition ? "Reply goes once the tests pass" : opts.schedule?.at ? "Reply scheduled" : "Reply sent");
			return true;
		} catch (err) {
			this.deps.notify(`Could not send: ${errorText(err)}`, "error");
			return false;
		} finally {
			this.busy = false;
		}
	}

	/** Deletes the thread from the person's inbox (the bulk route's `delete`). */
	async remove(id: string): Promise<void> {
		await this.#bulk([id], "delete", "Deleted from your inbox");
		if (this.currentId === id) void this.open(null);
	}

	/** Share to chat: the org's channels to pick from (empty when they cannot be read). */
	async shareChannels(): Promise<{ id: string; name: string }[]> {
		const org = this.deps.org();
		if (!org) return [];
		try {
			return (await this.client.channels(org.id)).map((c) => ({ id: c.id, name: c.name }));
		} catch (err) {
			this.deps.notify(`Could not list channels: ${errorText(err)}`, "error");
			return [];
		}
	}

	/** Posts the thread into a channel as a "Shared from Inbox" card (`sharedBody`), and offers to open the channel. */
	async shareToChat(id: string, channel: { id: string; name: string }, note?: string): Promise<boolean> {
		const org = this.deps.org();
		const t = this.threads.find((x) => x.id === id) ?? (this.current?.id === id ? this.current : null);
		if (!org || !t) return false;
		const first = this.messages.find((m) => m.kind === "mail_in");
		const from = first?.fromName ?? first?.fromAddr ?? null;
		try {
			await this.client.post(channel.id, sharedBody({ thread: t.id, title: t.subject, from, summary: t.preview, note }));
			const href = `/${org.slug}/chat/${channel.id}`;
			this.deps.notify(`Shared to #${channel.name}`, "default", undefined, { label: "Open", run: () => this.deps.goto(href) });
			return true;
		} catch (err) {
			this.deps.notify(`Could not share it: ${errorText(err)}`, "error");
			return false;
		}
	}

	async toItem(id: string): Promise<void> {
		try {
			const made = await this.client.toItem(id);
			this.put(made.thread);
			this.deps.notify(`Made ${made.key}`);
		} catch (err) {
			this.deps.notify(`Could not make an item: ${errorText(err)}`, "error");
		}
	}

	async link(id: string, add: string[], remove: string[] = []): Promise<void> {
		try {
			const t = await this.client.links(id, add, remove);
			this.put(t);
			if (t.id === this.currentId) this.#registerAsk(t);
		} catch (err) {
			this.deps.notify(`Could not link it: ${errorText(err)}`, "error");
		}
	}

	/** A Yard page for an entity key. */
	hrefOf(ref: string): string {
		const org = this.deps.org()?.slug ?? "";
		const [kind, id] = ref.split(":");
		if (kind === "item") return `/${org}/items/${id}`;
		if (kind === "run") return `/${org}/runs/${id}`;
		if (kind === "conversation") return `/${org}/chat/${id}`;
		if (ref.startsWith("/")) return ref;
		return `/${org}/inbox`;
	}

	// ---- folders ----

	async loadFolders(): Promise<void> {
		const org = this.deps.org();
		if (!org) return;
		try {
			this.folders = await this.client.folders(org.id);
		} catch {
			this.folders = [];
		}
	}

	async addFolder(name: string, shared = false): Promise<InboxFolder | null> {
		const org = this.deps.org();
		if (!org || !name.trim()) return null;
		try {
			const f = await this.client.addFolder(org.id, name.trim(), shared);
			this.folders = [...this.folders, f];
			return f;
		} catch (err) {
			this.deps.notify(`Could not make the folder: ${errorText(err)}`, "error");
			return null;
		}
	}

	async renameFolder(id: string, name: string): Promise<void> {
		try {
			const f = await this.client.patchFolder(id, { name });
			this.folders = this.folders.map((x) => (x.id === id ? f : x));
		} catch (err) {
			this.deps.notify(`Could not rename it: ${errorText(err)}`, "error");
		}
	}

	/** Moves a folder one up or down. */
	async moveFolder(id: string, by: 1 | -1): Promise<void> {
		const list = [...this.folders];
		const at = list.findIndex((f) => f.id === id);
		const to = at + by;
		if (at < 0 || to < 0 || to >= list.length) return;
		[list[at], list[to]] = [list[to]!, list[at]!];
		this.folders = list.map((f, i) => ({ ...f, position: i }));
		try {
			await Promise.all(this.folders.map((f, i) => (f.position === i && (i === at || i === to) ? this.client.patchFolder(f.id, { position: i }) : null)));
		} catch (err) {
			this.deps.notify(`Could not move it: ${errorText(err)}`, "error");
		}
	}

	async removeFolder(id: string): Promise<void> {
		try {
			await this.client.removeFolder(id);
			this.folders = this.folders.filter((f) => f.id !== id);
			if (this.filters.folder === id) this.setFilters({ folder: null });
		} catch (err) {
			this.deps.notify(`Could not delete it: ${errorText(err)}`, "error");
		}
	}

	// ---- new message ----

	/** A message to an agent (its DM) or to people (a DM with them); opens it in Chat. */
	/** Sends New message's composer to `to`. */
	async sendDraft(to: NewMessageTo): Promise<boolean> {
		return this.draft.submit(async (msg) => {
			if (!(await this.newMessage(to, messageBody(msg), msg.files))) throw new Error("Could not send");
		});
	}

	async newMessage(to: NewMessageTo, text: string, attachments: string[] = []): Promise<boolean> {
		const org = this.deps.org();
		if (!org || (!text.trim() && !attachments.length)) return false;
		this.busy = true;
		try {
			const conv = await this.client.dm(org.id, to.kind === "people" ? to.ids : []);
			if (to.kind === "agent") await this.client.addAgent(conv.id, to.accountId);
			await this.client.post(conv.id, text.trim(), attachments);
			this.deps.goto(`/${org.slug}/chat/${conv.id}`);
			return true;
		} catch (err) {
			this.deps.notify(`Could not send: ${errorText(err)}`, "error");
			return false;
		} finally {
			this.busy = false;
		}
	}
}

const KEY = Symbol("inbox");
export const setInbox = (s: InboxSystem): InboxSystem => setContext(KEY, s);
export const getInbox = (): InboxSystem => getContext<InboxSystem>(KEY);
