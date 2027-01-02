/**
 * The Insights page: the workspace's stats as cards (`GET /v1/workspaces/{ws}/stats?place=insights`), the databases
 * they ask, and what a card offers: approve, edit, run, fix, and "What the AI may read" per column of that stat.
 *
 * A stat here is the same card a stat block of a board shows, so everything goes through the same routes as on the
 * board; the agent's side (working, what it is doing) is the block's own chat. Kept live by `monitor.changed` and
 * `block-chat.changed` on the workspace channel.
 */
import { SvelteMap, SvelteSet } from "svelte/reactivity";
import type { components } from "@yard/shared/client";
import type { InsightCard, InsightSource } from "@yard/shared/contract";
import type { AccessColumn, ColumnAccess, MenuPoint, StatAnswer, StatProposal, StatShowAs } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { statError } from "#lib/canvas/stat-blocks.svelte.ts";
import { hub } from "#lib/realtime/hub.ts";
import { relativeTime } from "#lib/workspace/time.ts";

type BlockChatState = components["schemas"]["BlockChatState"];

const SHOWN_AS = { stat: "a number", line: "a graph", bar: "a graph", table: "a table" } as const;

/** What the page needs of the workspace it is on. */
export interface InsightsHost {
	workspaceId: string;
	/** The person may change stats and sources (a member, with the workspace ready). */
	canEdit: () => boolean;
	toast: (text: string, tone?: "default" | "error") => void;
	/** "Open its log": the chat of the stat's block. */
	openLog?: (blockId: string, sheetId: string | null, title: string) => void;
}

/** What a stat's card draws (`StatBlock`'s props). */
export interface InsightStatView {
	title: string;
	/** The line under the answer: the tables the query reads, else the database's name. */
	source: string;
	working: { caption: string | null; since?: string } | null;
	proposal: StatProposal | null;
	answer: StatAnswer | null;
	error: string | null;
	draft: string | null;
	busy: boolean;
}

export interface AddStatForm {
	sourceId: string;
	question: string;
	showAs: StatShowAs;
	busy: boolean;
	error: string | null;
}

/** "users", "users and projects", "users, workspaces and projects". */
export const listed = (items: string[]): string => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/** A stat's columns as the "What the AI may read" list shows them. */
export function accessColumns(card: Pick<InsightCard, "columns">): AccessColumn[] {
	return card.columns.map((column) => ({
		name: column.name,
		type: column.type,
		access: column.access,
		detected: column.detected,
		...(column.detected ? {} : column.derived ? { note: "Made from what only people read" } : {}),
	}));
}

/** How wide a stat's card wants to be among the others: a number is narrow, a graph wide, a table takes the row. */
export function cardWidth(card: Pick<InsightCard, "viz" | "status" | "proposal">): "narrow" | "wide" | "full" {
	if (card.proposal || card.status !== "approved") return "wide";
	return card.viz === "stat" ? "narrow" : card.viz === "table" ? "full" : "wide";
}

export class InsightsState {
	stats = $state.raw<InsightCard[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	sources = $state.raw<InsightSource[]>([]);
	sourcesLoaded = $state(false);
	/** The "more" menu of a stat is open, hanging from `anchor`. */
	menu = $state.raw<{ cardId: string; anchor: HTMLElement | null; point?: MenuPoint } | null>(null);
	/** "Add a stat" is open. */
	form = $state.raw<AddStatForm | null>(null);
	/** Queries being edited, by card. */
	readonly drafts = new SvelteMap<string, string>();
	/** Cards with a request under way. */
	readonly busy = new SvelteSet<string>();
	/** What the last action on a card was refused with, until the next one. */
	readonly refused = new SvelteMap<string, string>();
	/** The chats of the stats' blocks, by tab and block. */
	readonly #chats = new SvelteMap<string, BlockChatState>();
	/** Cards whose agent was just asked from here: working until the server's first word. */
	readonly #expected = new SvelteSet<string>();
	#now = $state(Date.now());
	#off: (() => void) | null = null;
	#timer: ReturnType<typeof setInterval> | null = null;

	constructor(readonly host: InsightsHost) {}

	get canEdit(): boolean {
		return this.host.canEdit();
	}

	/** The page has nothing to show yet: no stat, and either no source or one to ask. */
	get empty(): "no-source" | "no-stat" | null {
		if (!this.loaded || !this.sourcesLoaded || this.stats.length) return null;
		return this.sources.length ? "no-stat" : "no-source";
	}

	card(id: string): InsightCard | undefined {
		return this.stats.find((card) => card.id === id);
	}

	#chat(card: InsightCard): BlockChatState | undefined {
		return card.blockId ? this.#chats.get(`${card.sheetId ?? ""}:${card.blockId}`) : undefined;
	}

	titleOf(card: InsightCard): string {
		return (card.status === "proposed" ? card.proposal?.title : card.title) || card.askedQuestion || card.question || "Stat";
	}

	view(card: InsightCard): InsightStatView {
		const chat = this.#chat(card);
		const working = !!chat?.working || this.#expected.has(card.id);
		const approved = card.status === "approved";
		const stopped = !working && chat?.status === "error" && !card.proposal ? "The agent stopped with an error before it had a query. Its log says why." : null;
		const failed = approved ? (card.error ?? card.latest?.error ?? null) : null;
		return {
			title: this.titleOf(card),
			source: card.tables.length ? listed(card.tables) : card.sourceName,
			working: working ? { caption: chat?.caption ?? null } : null,
			proposal: card.proposal ? { sql: card.proposal.sql, shownAs: `${SHOWN_AS[card.proposal.viz]} (chosen from the result)` } : null,
			answer: approved ? { viz: card.viz, mapping: card.mapping, result: card.latest?.result ?? null, trend: card.trend, ran: card.latest ? relativeTime(card.latest.takenAt, this.#now) : undefined, locked: card.columns.filter((column) => column.access === "people").map((column) => column.name) } : null,
			error: this.refused.get(card.id) ?? stopped ?? failed,
			draft: this.drafts.get(card.id) ?? null,
			busy: this.busy.has(card.id),
		};
	}

	// ── What a card offers ─────────────────────────────────────────────

	async approve(card: InsightCard, sql?: string): Promise<boolean> {
		return this.#act(card.id, async () => this.#put(await unwrap(api.POST("/v1/insights/cards/{id}/approve", { params: { path: { id: card.id } }, body: sql ? { sql } : {} }))));
	}

	/** "Edit the query": the card shows the query in a field. */
	edit(card: InsightCard): void {
		if (!this.canEdit) return;
		this.refused.delete(card.id);
		this.drafts.set(card.id, card.proposal?.sql ?? card.sql);
	}

	setDraft(cardId: string, sql: string): void {
		if (this.drafts.has(cardId)) this.drafts.set(cardId, sql);
	}

	cancelEdit(cardId: string): void {
		this.drafts.delete(cardId);
		this.refused.delete(cardId);
	}

	/** Saving an edited query approves it: it runs at once. */
	async saveDraft(card: InsightCard): Promise<void> {
		const sql = this.drafts.get(card.id)?.trim();
		if (!sql) return;
		const ok = card.proposal ? await this.approve(card, sql) : await this.#act(card.id, async () => this.#put(await unwrap(api.PATCH("/v1/insights/cards/{id}", { params: { path: { id: card.id } }, body: { sql } }))));
		if (ok) this.drafts.delete(card.id);
	}

	/** "Run again": the approved query, now. */
	async run(card: InsightCard): Promise<void> {
		await this.#act(card.id, async () => this.#put(await unwrap(api.POST("/v1/insights/cards/{id}/run", { params: { path: { id: card.id } } }))));
	}

	/** How often the stat runs by itself; null: only when somebody runs it. */
	async setRefresh(card: InsightCard, minutes: number | null): Promise<void> {
		await this.#act(card.id, async () => this.#put(await unwrap(api.PATCH("/v1/insights/cards/{id}", { params: { path: { id: card.id } }, body: { refreshMinutes: minutes as 60 | 1440 | null } }))));
	}

	/** The stat whose delete is being asked about. */
	deleting = $state.raw<InsightCard | null>(null);
	async remove(card: InsightCard): Promise<void> {
		this.deleting = null;
		await this.#act(card.id, async () => {
			await unwrap(api.DELETE("/v1/insights/cards/{id}", { params: { path: { id: card.id } } }));
			this.stats = this.stats.filter((entry) => entry.id !== card.id);
		});
	}

	/** "Ask the agent to fix it": the error goes into the block's chat as a turn. */
	async fix(card: InsightCard): Promise<void> {
		this.#expected.add(card.id);
		await this.#act(card.id, async () => this.#put((await unwrap(api.POST("/v1/insights/cards/{id}/fix", { params: { path: { id: card.id } }, body: {} }))).card));
		this.#expected.delete(card.id);
	}

	async stop(card: InsightCard): Promise<void> {
		const chat = this.#chat(card);
		if (!chat) return;
		try {
			await unwrap(api.POST("/v1/chats/{id}/cancel", { params: { path: { id: chat.chatId } } }));
		} catch (err) {
			this.host.toast(`The agent could not be stopped: ${(err as Error).message}`, "error");
		}
	}

	openLog(card: InsightCard): void {
		if (!card.blockId || !this.host.openLog) return this.host.toast("This stat's log cannot be opened here.");
		this.host.openLog(card.blockId, card.sheetId, this.titleOf(card));
	}

	/**
	 * "What the AI may read", one column of one stat: applies at once. The card shows the choice before the server
	 * answers, and goes back to what it was when the change is refused.
	 */
	async setAccess(card: InsightCard, column: string, access: ColumnAccess): Promise<void> {
		if (!this.canEdit) return;
		const before = card;
		this.#put({ ...card, columns: card.columns.map((entry) => (entry.name === column ? { ...entry, access, own: true } : entry)) });
		try {
			this.#put(await unwrap(api.PATCH("/v1/insights/cards/{id}/columns", { params: { path: { id: card.id } }, body: { columns: { [column]: access } } })));
		} catch (err) {
			this.#put(before);
			this.host.toast(`"${column}" was not changed: ${statError(err)}`, "error");
		}
	}

	// ── Add a stat ─────────────────────────────────────────────────────

	ask(): void {
		if (!this.canEdit) return this.host.toast("Viewers cannot add stats.");
		this.form = { sourceId: this.sources[0]?.id ?? "", question: "", showAs: "", busy: false, error: null };
	}

	setForm(change: Partial<Pick<AddStatForm, "sourceId" | "question" | "showAs">>): void {
		if (this.form) this.form = { ...this.form, ...change, error: null };
	}

	/** The question goes to a new stat's own agent, which writes the query; it waits here for approval. */
	async submit(): Promise<void> {
		const form = this.form;
		if (!form || form.busy) return;
		const question = form.question.trim();
		if (question.length < 3) return;
		if (!this.sources.some((source) => source.id === form.sourceId)) return void (this.form = { ...form, error: "Pick a database first." });
		this.form = { ...form, busy: true, error: null };
		const viz = form.showAs || undefined;
		const post = () => unwrap(api.POST("/v1/workspaces/{ws}/stats", { params: { path: { ws: this.host.workspaceId } }, body: { place: "insights", sourceId: form.sourceId, question, ...(viz ? { viz } : {}) } }));
		try {
			// A database whose tables were never read: they are read now (on the runner), then the question is asked.
			if (this.sources.find((source) => source.id === form.sourceId)?.tables.length === 0) await this.readTables(form.sourceId);
			const made = await post().catch(async (err) => {
				if ((err as { code?: string }).code !== "source_not_introspected") throw err;
				await this.readTables(form.sourceId);
				return post();
			});
			this.#expected.add(made.card.id);
			setTimeout(() => this.#expected.delete(made.card.id), 15_000);
			this.#put(made.card);
			this.form = null;
			void this.load();
		} catch (err) {
			if (this.form) this.form = { ...this.form, busy: false, error: statError(err) };
		}
	}

	async readTables(sourceId: string): Promise<void> {
		try {
			const source = (await unwrap(api.POST("/v1/insights/sources/{id}/introspect", { params: { path: { id: sourceId } } }))) as InsightSource;
			this.sources = this.sources.map((entry) => (entry.id === source.id ? source : entry));
		} catch (err) {
			throw new Error(`The tables of ${this.sources.find((source) => source.id === sourceId)?.name || "the database"} could not be read: ${(err as Error).message || "the computer did not answer"}`);
		}
	}

	// ── Reading and following ──────────────────────────────────────────

	async load(): Promise<void> {
		try {
			const found = await unwrap(api.GET("/v1/workspaces/{ws}/stats", { params: { path: { ws: this.host.workspaceId }, query: { place: "insights" } } }));
			this.stats = found.stats;
			this.error = null;
		} catch (err) {
			this.error = (err as Error).message || "The request failed.";
		} finally {
			this.loaded = true;
		}
	}

	async loadSources(): Promise<void> {
		try {
			this.sources = (await unwrap(api.GET("/v1/workspaces/{ws}/insights/sources", { params: { path: { ws: this.host.workspaceId } } }))).sources as InsightSource[];
			if (this.form && !this.sources.some((source) => source.id === this.form!.sourceId)) this.form = { ...this.form, sourceId: this.sources[0]?.id ?? "" };
		} catch {
			// The page then says there is no source; the next change on the channel reads them again.
		} finally {
			this.sourcesLoaded = true;
		}
	}

	#chatsTimer: ReturnType<typeof setTimeout> | null = null;

	#loadChatsSoon(): void {
		if (this.#chatsTimer) return;
		this.#chatsTimer = setTimeout(() => {
			this.#chatsTimer = null;
			void this.#loadChats();
		}, 250);
	}

	async #loadChats(): Promise<void> {
		try {
			const { chats } = await unwrap(api.GET("/v1/workspaces/{ws}/block-chats", { params: { path: { ws: this.host.workspaceId } } }));
			this.#chats.clear();
			for (const chat of chats) this.#chats.set(`${chat.sheetId ?? ""}:${chat.blockId}`, chat);
		} catch {
			// The cards then say nothing of their agents; the next change on the channel is still heard.
		}
	}

	async #one(id: string): Promise<void> {
		// A stat that is not on this page (another board's, when the page shows the "Stats" board) stays off it: the list decides.
		if (!this.card(id)) return void this.load();
		try {
			this.#put(await unwrap(api.GET("/v1/insights/cards/{id}", { params: { path: { id } } })));
		} catch (err) {
			if ((err as { status?: number }).status === 404) this.stats = this.stats.filter((entry) => entry.id !== id);
		}
	}

	/** Reads everything and follows the workspace's channel. Returns what stops it. */
	start(): () => void {
		this.#off?.();
		void this.loadSources();
		this.#off = hub.subscribe(
			`ws:${this.host.workspaceId}`,
			(event) => {
				if (event.name === "monitor.changed") {
					const change = event.payload as { kind?: string; id?: string };
					if (change.kind === "insight-card" && change.id) void this.#one(change.id);
					// A source's field access changed: every stat's columns follow it.
					else if (change.kind === "insight-source") void Promise.all([this.loadSources(), this.load()]);
					else if (change.kind === "insight-board") void this.load();
				} else if (event.name === "block-chat.changed") {
					const state = event.payload as BlockChatState & { closed?: boolean };
					const key = `${state.sheetId ?? ""}:${state.blockId}`;
					if (state.closed) this.#chats.delete(key);
					else {
						// The notice has no text (the workspace channel never carries any): what the agent does is read from the list.
						const before = this.#chats.get(key);
						this.#chats.set(key, { ...state, title: before?.title ?? null, caption: before?.caption ?? null, questions: before?.questions ?? [] });
						this.#loadChatsSoon();
					}
					const card = this.stats.find((entry) => entry.blockId === state.blockId && (entry.sheetId ?? null) === (state.sheetId ?? null));
					if (card) this.#expected.delete(card.id);
				}
			},
			// On every (re)subscription: what changed meanwhile was not heard.
			{ onReady: () => void Promise.all([this.load(), this.#loadChats()]) },
		);
		this.#timer = setInterval(() => (this.#now = Date.now()), 30_000);
		return () => {
			this.#off?.();
			this.#off = null;
			if (this.#timer) clearInterval(this.#timer);
			this.#timer = null;
			if (this.#chatsTimer) clearTimeout(this.#chatsTimer);
			this.#chatsTimer = null;
		};
	}

	async #act(cardId: string, work: () => Promise<void>): Promise<boolean> {
		if (!this.canEdit || this.busy.has(cardId)) return false;
		this.busy.add(cardId);
		this.refused.delete(cardId);
		try {
			await work();
			return true;
		} catch (err) {
			this.refused.set(cardId, statError(err));
			return false;
		} finally {
			this.busy.delete(cardId);
		}
	}

	#put(card: InsightCard): void {
		this.stats = this.stats.some((entry) => entry.id === card.id) ? this.stats.map((entry) => (entry.id === card.id ? card : entry)) : [...this.stats, card];
	}
}
