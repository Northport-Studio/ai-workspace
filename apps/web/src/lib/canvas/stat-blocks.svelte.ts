/**
 * The stat blocks of one tab. A stat is one question to a database: an agent, in a chat of the block's own, writes one
 * read-only query for it; a person approves the query; the block then shows the answer as a number, a graph or a
 * table. Nothing an agent wrote runs before "Approve and run".
 *
 * The cards (query, what waits for approval, last answer) are read per tab (`GET /v1/workspaces/{ws}/stats?sheet=`)
 * while the tab holds a stat, and kept live by `monitor.changed` (kind `insight-card`) on the workspace channel. The
 * agent's side (working, what it is doing) is `BlockChats`.
 */
import { untrack } from "svelte";
import { SvelteMap, SvelteSet } from "svelte/reactivity";
import { DEFAULT_WIDTH, updateBlock, type Block, type BlockOf } from "@yard/shared/canvas";
import type { InsightCard, InsightSource, InsightViz } from "@yard/shared/contract";
import type { BlockAction, StatAnswer, StatProposal, StatShowAs, StatusTone } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { monitorsOf } from "#lib/monitors/store.svelte.ts";
import { MonitorsViewState } from "#lib/monitors/view.svelte.ts";
import { hub } from "#lib/realtime/hub.ts";
import { relativeTime } from "#lib/workspace/time.ts";
import type { CanvasState } from "./canvas.svelte.ts";
import type { Point } from "./geometry.ts";

const SOURCE_KEY = "yard:stat-source";

/** How often a stat runs by itself, as its menu says it. */
export const STAT_REFRESH: { minutes: number | null; label: string }[] = [
	{ minutes: null, label: "Only when I run it" },
	{ minutes: 60, label: "Every hour" },
	{ minutes: 1440, label: "Every day" },
];

/** Why a question or a query was refused, in words. */
export function statError(err: unknown): string {
	const code = (err as { code?: string }).code;
	if (code === "agent_required" || code === "agent_unsupported" || code === "agent_not_connected") return "Asking needs an agent account. Connect one under Account settings, Agents.";
	if (code === "insight_sql_refused") return "That query was refused: a stat runs one read-only SELECT and nothing else.";
	if (code === "runner_offline") return "The computer is offline, so nothing can be asked or run right now.";
	if (code === "stat_not_approved") return "This stat's query is not approved yet.";
	if (code === "nothing_to_fix") return "There is no error to fix on this stat.";
	return (err as Error).message || "That did not work.";
}

/** The "Add a stat" form, or "Change the question" of one that exists (`blockId`). */
export interface StatFormState {
	blockId: string | null;
	at: Point | undefined;
	sourceId: string;
	question: string;
	showAs: StatShowAs;
	busy: boolean;
	error: string | null;
}

/** What a stat block draws (`StatBlock`'s props). */
export interface StatView {
	title: string;
	database: string;
	loading: boolean;
	missing: boolean;
	working: { caption: string | null; since?: string } | null;
	proposal: StatProposal | null;
	answer: StatAnswer | null;
	error: string | null;
	draft: string | null;
	busy: boolean;
}

const SHOWN_AS: Record<InsightViz, string> = { stat: "a number", line: "a graph", bar: "a graph", table: "a table" };

/** How a stat is drawn: the block's own choice, else what the query's result decided. "Graph" keeps a bar graph a bar graph. */
export function statViz(forced: BlockOf<"stat">["viz"], decided: InsightViz): InsightViz {
	if (!forced) return decided;
	if (forced === "line" && decided === "bar") return "bar";
	return forced;
}

function lastSource(workspaceId: string): string {
	try {
		return localStorage.getItem(`${SOURCE_KEY}:${workspaceId}`) ?? "";
	} catch {
		return "";
	}
}

export class StatBlocks {
	/** The tab's stats. */
	list = $state.raw<InsightCard[]>([]);
	loaded = $state(false);
	/** Why the stats could not be read. */
	error = $state<string | null>(null);
	/** The workspace's databases. */
	sources = $state.raw<InsightSource[]>([]);
	sourcesLoaded = $state(false);
	/** "Add a stat" or "Change the question" is open. */
	form = $state.raw<StatFormState | null>(null);
	/** "Show as" or the refresh interval of a block is open, hanging from `anchor`. */
	menu = $state.raw<{ blockId: string; kind: "viz" | "refresh"; anchor: HTMLElement | null } | null>(null);
	/** "Connect a database" was asked for: the page shows its dialog. */
	connecting = $state(false);
	/** Queries being edited, by block id. */
	readonly drafts = new SvelteMap<string, string>();
	/** Blocks with a request under way (approve, save, run, fix). */
	readonly busy = new SvelteSet<string>();
	/** What the last action on a block was refused with, until the next one. */
	readonly refused = new SvelteMap<string, string>();
	/** All stats of the tab are being run again. */
	runningAll = $state(false);
	/** Ticks while a block here is working, so "Started 20 seconds ago" moves. */
	#now = $state(Date.now());

	readonly #byId = $derived(new Map(this.list.map((card) => [card.id, card])));
	readonly #byBlock = $derived(new Map(this.list.flatMap((card) => (card.blockId ? [[card.blockId, card] as const] : []))));
	#off: (() => void) | null = null;
	#loading: Promise<void> | null = null;
	readonly #stop: () => void;

	constructor(private readonly canvas: CanvasState) {
		this.#stop = $effect.root(() => {
			// Read and followed only while the tab holds a stat; a project's canvas has none.
			$effect(() => {
				const wanted = !canvas.host.container && !!canvas.host.workspaceId && canvas.blocks.some((block) => block.type === "stat");
				if (!wanted) return;
				untrack(() => this.#listen());
				return () => untrack(() => this.#unlisten());
			});
			$effect(() => {
				// "Connect a database" closed, with a database or without one: the form reads the list again and takes the new one.
				if (!this.connecting || this.database.dialog) return;
				untrack(() => void this.connected(this.database.connected));
			});
			$effect(() => {
				if (!canvas.blocks.some((block) => block.type === "stat" && canvas.blockChats.working(block.id))) return;
				const timer = setInterval(() => (this.#now = Date.now()), 5_000);
				return () => clearInterval(timer);
			});
		});
	}

	get #ws(): string {
		return this.canvas.host.workspaceId;
	}

	readonly #database = $derived(new MonitorsViewState(monitorsOf(this.#ws), (text, tone) => this.canvas.host.toast(text, tone)));
	/** "Connect a database": the dialogs of the workspace's Monitors view, which seal the address. */
	get database(): MonitorsViewState {
		return this.#database;
	}

	get sheetId(): string | null {
		return this.canvas.blockChats.sheetId;
	}

	get canEdit(): boolean {
		return !this.canvas.readOnly;
	}

	/** The card a stat block shows, once it is known. */
	cardOf(block: BlockOf<"stat">): InsightCard | undefined {
		return (block.cardId ? this.#byId.get(block.cardId) : undefined) ?? this.#byBlock.get(block.id);
	}

	sourceName(id: string | undefined | null): string {
		return this.sources.find((source) => source.id === id)?.name ?? "";
	}

	titleOf(block: BlockOf<"stat">): string {
		const card = this.cardOf(block);
		return (card?.status === "proposed" ? card.proposal?.title : card?.title) || block.title || card?.askedQuestion || block.question || "Stat";
	}

	/** What the block draws. */
	view(block: BlockOf<"stat">): StatView {
		const card = this.cardOf(block);
		const chats = this.canvas.blockChats;
		const working = chats.working(block.id);
		const chat = chats.of(block.id);
		const since = chats.since(block.id);
		const approved = !!card && card.status === "approved";
		const refused = this.refused.get(block.id) ?? null;
		// A turn that ended with an error and left no query: the block says so, and the log says why.
		const stopped = !working && chat?.status === "error" && !card?.proposal ? "The agent stopped with an error before it had a query. Its log says why." : null;
		const failed = approved ? (card.error ?? card.latest?.error ?? null) : null;
		return {
			title: this.titleOf(block),
			database: this.sourceName(card?.sourceId ?? block.sourceId),
			loading: !card && !working && !this.loaded && !this.error,
			missing: !card && !working && this.loaded && !!block.cardId,
			working: working ? { caption: chat?.caption ?? null, since: since ? this.#ago(since) : undefined } : null,
			proposal: card?.proposal ? { sql: card.proposal.sql, shownAs: block.viz ? SHOWN_AS[statViz(block.viz, card.proposal.viz)] : `${SHOWN_AS[card.proposal.viz]} (chosen from the result)` } : null,
			answer: approved ? { viz: statViz(block.viz, card.viz), mapping: card.mapping, result: card.latest?.result ?? null, trend: card.trend, ran: card.latest ? relativeTime(card.latest.takenAt, this.#now) : undefined } : null,
			error: refused ?? stopped ?? failed ?? (!card && !working && this.error ? `The stat could not be read: ${this.error}` : null),
			draft: this.drafts.get(block.id) ?? null,
			busy: this.busy.has(block.id),
		};
	}

	#ago(at: number): string {
		const seconds = Math.max(0, Math.round((this.#now - at) / 1000));
		if (seconds < 10) return "just now";
		if (seconds < 60) return `${Math.floor(seconds / 10) * 10} seconds ago`;
		const minutes = Math.floor(seconds / 60);
		return `${minutes} ${minutes === 1 ? "minute" : "minutes"} ago`;
	}

	/**
	 * The state word of a block of this tab, for a list row or an outline: a stat's "Working", "Approve" (a query waits)
	 * or "Error"; for any other block with a chat of its own, what `BlockChats.blockState` says. Undefined: nothing to say.
	 */
	blockState(blockId: string): { label: string; tone: StatusTone } | undefined {
		const chat = this.canvas.blockChats.blockState(blockId);
		if (chat?.label === "Working") return chat;
		const block = this.canvas.byId.get(blockId);
		if (block?.type !== "stat") return chat;
		const card = this.cardOf(block);
		if (card?.proposal) return { label: "Approve", tone: "warn" };
		if (this.refused.has(blockId) || card?.error || card?.latest?.error) return { label: "Error", tone: "danger" };
		return chat;
	}

	// ── The form: "Add", then "Stat"; "Change the question" ───────────────

	/** "Add", then "Stat": the form, with the database used last. */
	ask(at?: Point): void {
		if (this.canvas.readOnly) return this.canvas.refused();
		void this.loadSources();
		const last = lastSource(this.#ws);
		this.form = { blockId: null, at, sourceId: this.sources.some((source) => source.id === last) ? last : (this.sources[0]?.id ?? last), question: "", showAs: "", busy: false, error: null };
	}

	/** "Change the question" on a stat: the same form, with its question. */
	changeQuestion(block: BlockOf<"stat">): void {
		if (this.canvas.readOnly) return this.canvas.refused();
		void this.loadSources();
		const card = this.cardOf(block);
		this.form = { blockId: block.id, at: undefined, sourceId: card?.sourceId ?? block.sourceId ?? "", question: card?.askedQuestion ?? card?.question ?? block.question, showAs: (block.viz === "bar" ? "line" : (block.viz ?? "")) as StatShowAs, busy: false, error: null };
	}

	setForm(change: Partial<Pick<StatFormState, "sourceId" | "question" | "showAs">>): void {
		if (this.form) this.form = { ...this.form, ...change, error: null };
	}

	closeForm(): void {
		if (!this.form?.busy) this.form = null;
	}

	/** "Connect a database" in the form: the dialog of the Monitors view; the new database is then the form's. */
	connect(): void {
		this.connecting = true;
		this.database.open("source");
	}

	async connected(sourceId: string | null): Promise<void> {
		this.connecting = false;
		await this.loadSources(true);
		if (sourceId && this.form) this.form = { ...this.form, sourceId };
	}

	/** "Ask": a new stat appears at once, working; an existing one keeps its answer until the new query is approved. */
	async submit(): Promise<void> {
		const form = this.form;
		if (!form || form.busy) return;
		const question = form.question.trim();
		if (question.length < 3) return;
		const viz = form.showAs || undefined;
		const chats = this.canvas.blockChats;
		this.form = { ...form, busy: true, error: null };
		if (form.blockId) {
			const block = this.canvas.byId.get(form.blockId);
			if (block?.type !== "stat") return void (this.form = null);
			const card = this.cardOf(block);
			chats.expect(block.id);
			this.refused.delete(block.id);
			try {
				if ((block.viz ?? "") !== (viz ?? "") && !(block.viz === "bar" && viz === "line")) this.setViz(block, viz);
				// A stat that never got a card (its first question failed) is asked as a new one, for the same block.
				if (card) this.#put((await unwrap(api.POST("/v1/insights/cards/{id}/ask", { params: { path: { id: card.id } }, body: { question } }))).card);
				else this.#put((await unwrap(api.POST("/v1/workspaces/{ws}/stats", { params: { path: { ws: this.#ws } }, body: { sheetId: this.sheetId, blockId: block.id, sourceId: form.sourceId, question, ...(viz ? { viz } : {}) } }))).card);
				this.form = null;
			} catch (err) {
				chats.unexpect(block.id);
				if (this.form) this.form = { ...this.form, busy: false, error: statError(err) };
			}
			return;
		}
		if (!this.sources.some((source) => source.id === form.sourceId)) return void (this.form = { ...form, busy: false, error: "Pick a database first." });
		const block = this.canvas.addMonitorBlock({ type: "stat", x: 0, y: 0, w: DEFAULT_WIDTH.stat, title: "", sourceId: form.sourceId, question, ...(viz ? { viz } : {}) }, form.at);
		if (!block) return void (this.form = { ...form, busy: false, error: "The stat could not be put on this tab." });
		chats.expect(block.id);
		try {
			localStorage.setItem(`${SOURCE_KEY}:${this.#ws}`, form.sourceId);
		} catch {
			// The form then starts with the first database next time.
		}
		try {
			const body = { sheetId: this.sheetId, blockId: block.id, sourceId: form.sourceId, question, ...(viz ? { viz } : {}) };
			const post = () => unwrap(api.POST("/v1/workspaces/{ws}/stats", { params: { path: { ws: this.#ws } }, body }));
			// A database whose tables were never read: they are read now (on the runner), then the question is asked.
			if (this.sources.find((source) => source.id === form.sourceId)?.tables.length === 0) await this.#readTables(form.sourceId);
			const made = await post().catch(async (err) => {
				if ((err as { code?: string }).code !== "source_not_introspected") throw err;
				await this.#readTables(form.sourceId);
				return post();
			});
			this.#put(made.card);
			this.form = null;
		} catch (err) {
			// Nothing was asked: the block that was drawn for it goes again, and the form says why.
			chats.unexpect(block.id);
			this.canvas.deleteBlocks([block.id]);
			if (this.form) this.form = { ...this.form, busy: false, error: statError(err) };
		}
	}

	// ── What a block offers ────────────────────────────────────────────

	/** "Approve and run": the proposed query becomes the stat's query and runs, read-only. */
	async approve(block: BlockOf<"stat">, sql?: string): Promise<boolean> {
		const card = this.cardOf(block);
		if (!card) return false;
		return this.#act(block.id, async () => this.#put(await unwrap(api.POST("/v1/insights/cards/{id}/approve", { params: { path: { id: card.id } }, body: sql ? { sql } : {} }))));
	}

	/** "Edit the query": the block shows the query in a field. */
	edit(block: BlockOf<"stat">): void {
		if (this.canvas.readOnly) return this.canvas.refused();
		const card = this.cardOf(block);
		if (!card) return;
		this.refused.delete(block.id);
		this.drafts.set(block.id, card.proposal?.sql ?? card.sql);
	}

	setDraft(blockId: string, sql: string): void {
		if (this.drafts.has(blockId)) this.drafts.set(blockId, sql);
	}

	cancelEdit(blockId: string): void {
		this.drafts.delete(blockId);
		this.refused.delete(blockId);
	}

	/** Saving an edited query approves it: it runs at once. */
	async saveDraft(block: BlockOf<"stat">): Promise<void> {
		const card = this.cardOf(block);
		const sql = this.drafts.get(block.id)?.trim();
		if (!card || !sql) return;
		const ok = card.proposal ? await this.approve(block, sql) : await this.#act(block.id, async () => this.#put(await unwrap(api.PATCH("/v1/insights/cards/{id}", { params: { path: { id: card.id } }, body: { sql } }))));
		if (ok) this.drafts.delete(block.id);
	}

	/** "Run again". */
	async run(block: BlockOf<"stat">): Promise<void> {
		const card = this.cardOf(block);
		if (!card) return;
		await this.#act(block.id, async () => this.#put(await unwrap(api.POST("/v1/insights/cards/{id}/run", { params: { path: { id: card.id } } }))));
	}

	/** "Run all stats again" in the tab's menu: every approved stat of the tab, now. */
	async runAll(): Promise<void> {
		if (this.runningAll) return;
		this.runningAll = true;
		try {
			const { stats } = await unwrap(api.POST("/v1/workspaces/{ws}/stats/run", { params: { path: { ws: this.#ws } }, body: { sheetId: this.sheetId } }));
			this.list = stats;
			const failed = stats.filter((card) => card.error).length;
			this.canvas.host.toast(failed ? `${failed} ${failed === 1 ? "stat" : "stats"} failed. Each says why on its block.` : "The stats of this tab were run again.", failed ? "error" : "default");
		} catch (err) {
			this.canvas.host.toast(`The stats could not be run: ${statError(err)}`, "error");
		} finally {
			this.runningAll = false;
		}
	}

	/** "Ask the agent to fix it": the error goes into the block's chat as a turn. */
	async fix(block: BlockOf<"stat">): Promise<void> {
		const card = this.cardOf(block);
		if (!card) return this.changeQuestion(block);
		const chats = this.canvas.blockChats;
		chats.expect(block.id);
		const ok = await this.#act(block.id, async () => this.#put((await unwrap(api.POST("/v1/insights/cards/{id}/fix", { params: { path: { id: card.id } }, body: {} }))).card));
		if (!ok) chats.unexpect(block.id);
	}

	/** "Show as": only how the block draws its answer; nothing runs. One undo step. */
	setViz(block: BlockOf<"stat">, viz: BlockOf<"stat">["viz"]): void {
		if (this.canvas.readOnly) return this.canvas.refused();
		this.canvas.editEdges((doc, origin) => void updateBlock(doc, block.id, { viz } as Partial<Block>, origin), "show as");
	}

	async setRefresh(block: BlockOf<"stat">, minutes: number | null): Promise<void> {
		const card = this.cardOf(block);
		if (!card) return;
		await this.#act(block.id, async () => this.#put(await unwrap(api.PATCH("/v1/insights/cards/{id}", { params: { path: { id: card.id } }, body: { refreshMinutes: minutes as 60 | 1440 | null } }))));
	}

	openLog(block: BlockOf<"stat">): void {
		this.canvas.blockChats.openLog(block);
	}

	/** The stats the chosen blocks stand for go with their blocks (a block alone does not take its card along). */
	deleteCards(blocks: readonly Block[]): void {
		for (const block of blocks) {
			if (block.type !== "stat") continue;
			const card = this.cardOf(block);
			this.drafts.delete(block.id);
			this.refused.delete(block.id);
			if (!card) continue;
			this.list = this.list.filter((entry) => entry.id !== card.id);
			void unwrap(api.DELETE("/v1/insights/cards/{id}", { params: { path: { id: card.id } } })).catch(() => {});
		}
	}

	/** The entries of a stat block's bar and menu, around the ones every block has. */
	actions(block: BlockOf<"stat">, common: { ask: BlockAction; more: BlockAction[]; del: BlockAction[] }): BlockAction[] {
		const card = this.cardOf(block);
		const edit = this.canEdit;
		const approved = card?.status === "approved";
		const own: BlockAction[] = edit
			? [
					{ id: "stat-question", label: "Change the question", overflow: true },
					...(card ? [{ id: "stat-query", label: "Edit the query", overflow: true } satisfies BlockAction] : []),
					{ id: "stat-viz", label: "Show as", menu: true, overflow: true, expanded: this.menu?.blockId === block.id && this.menu.kind === "viz" },
					...(approved ? [{ id: "stat-run", label: "Run again", icon: "play" } satisfies BlockAction, { id: "stat-refresh", label: "Refresh", menu: true, overflow: true, expanded: this.menu?.blockId === block.id && this.menu.kind === "refresh" } satisfies BlockAction] : []),
				]
			: [];
		return [...own.filter((action) => !action.overflow), common.ask, ...own.filter((action) => action.overflow), { id: "stat-log", label: "Open its log", overflow: true }, ...common.more, ...common.del];
	}

	/** Runs one of `actions`. False: the action is not a stat's own. */
	runAction(block: BlockOf<"stat">, action: string, anchor?: HTMLElement | null): boolean {
		switch (action) {
			case "stat-question":
				this.changeQuestion(block);
				return true;
			case "stat-query":
				this.edit(block);
				return true;
			case "stat-run":
				void this.run(block);
				return true;
			case "stat-log":
				this.openLog(block);
				return true;
			case "stat-viz":
			case "stat-refresh":
				this.menu = { blockId: block.id, kind: action === "stat-viz" ? "viz" : "refresh", anchor: anchor ?? null };
				return true;
		}
		return false;
	}

	// ── Reading ────────────────────────────────────────────────────────

	async #act(blockId: string, work: () => Promise<void>): Promise<boolean> {
		if (this.canvas.readOnly) {
			this.canvas.refused();
			return false;
		}
		if (this.busy.has(blockId)) return false;
		this.busy.add(blockId);
		this.refused.delete(blockId);
		try {
			await work();
			return true;
		} catch (err) {
			this.refused.set(blockId, statError(err));
			return false;
		} finally {
			this.busy.delete(blockId);
		}
	}

	#put(card: InsightCard): void {
		this.list = [...this.list.filter((entry) => entry.id !== card.id), card];
	}

	load(): Promise<void> {
		this.#loading ??= this.#fetch().finally(() => (this.#loading = null));
		return this.#loading;
	}

	async #fetch(): Promise<void> {
		try {
			this.list = (await unwrap(api.GET("/v1/workspaces/{ws}/stats", { params: { path: { ws: this.#ws }, query: { sheet: this.sheetId ?? "first" } } }))).stats;
			this.error = null;
		} catch (err) {
			this.error = (err as Error).message || "The request failed.";
		} finally {
			this.loaded = true;
		}
	}

	async loadSources(again = false): Promise<void> {
		if (this.sourcesLoaded && !again) return;
		try {
			this.sources = (await unwrap(api.GET("/v1/workspaces/{ws}/insights/sources", { params: { path: { ws: this.#ws } } }))).sources as InsightSource[];
			if (this.form && !this.form.blockId && !this.sources.some((source) => source.id === this.form!.sourceId)) this.form = { ...this.form, sourceId: this.sources[0]?.id ?? "" };
		} catch {
			// The form says there is no database to pick.
		} finally {
			this.sourcesLoaded = true;
		}
	}

	/** Reads a database's tables and columns, so the agent knows what it may query. Throws with a readable message. */
	async #readTables(sourceId: string): Promise<void> {
		try {
			const source = (await unwrap(api.POST("/v1/insights/sources/{id}/introspect", { params: { path: { id: sourceId } } }))) as InsightSource;
			this.sources = this.sources.map((entry) => (entry.id === source.id ? source : entry));
		} catch (err) {
			throw new Error(`The tables of ${this.sourceName(sourceId) || "the database"} could not be read: ${(err as Error).message || "the computer did not answer"}`);
		}
	}

	async #one(id: string): Promise<void> {
		try {
			const card = await unwrap(api.GET("/v1/insights/cards/{id}", { params: { path: { id } } }));
			if ((card.sheetId ?? null) === this.sheetId) this.#put(card);
		} catch (err) {
			if ((err as { status?: number }).status === 404) this.list = this.list.filter((entry) => entry.id !== id);
		}
	}

	#listen(): void {
		if (this.#off) return;
		void this.loadSources();
		this.#off = hub.subscribe(
			`ws:${this.#ws}`,
			(event) => {
				if (event.name !== "monitor.changed") return;
				const change = event.payload as { kind?: string; id?: string };
				if (change.kind === "insight-card" && change.id) void this.#one(change.id);
				else if (change.kind === "insight-source") void this.loadSources(true);
			},
			// On every (re)subscription: what changed meanwhile was not heard.
			{ onReady: () => void this.load() },
		);
	}

	#unlisten(): void {
		this.#off?.();
		this.#off = null;
	}

	destroy(): void {
		this.#stop();
		this.#unlisten();
	}
}
