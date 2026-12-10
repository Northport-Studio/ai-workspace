/**
 * The Running page: everything agents left running in the workspace (dev servers in projects, the workspace's own
 * apps, the previews of open projects) with Open and Stop, the computers and what works on each, and the log panel of
 * the selected item. Reads only routes that exist: a project's background processes come with the project, apps from
 * `/apps/view`, computers from the runners routes.
 */
import type { components } from "@yard/shared/client";
import type { WorkspaceApps } from "@yard/shared/contract";
import type { AppLogLine } from "@yard/shared/protocol";
import { encode } from "uqr";
import { api, unwrap } from "@yard/web/lib/api.ts";
import { appsApi } from "@yard/web/lib/apps/client.ts";
import { computerRows, type ComputerRow } from "@yard/web/lib/computers/computers.ts";
import { errorText } from "@yard/web/lib/format/nav.ts";
import { WorkspaceRunnersState } from "@yard/web/lib/runners/workspace-runners.svelte.ts";
import { RunnersState } from "@yard/web/lib/state/runners.svelte.ts";
import type { WorkspaceSession } from "@yard/web/lib/state/workspace.svelte.ts";
import { appItems, askAboutLog, computerDetail, serverItems, type RunningItem } from "@yard/web/lib/running/running.ts";

type RunnerBusy = components["schemas"]["RunnerBusy"];


export type RunningTab = "output" | "terminal" | "shell";
export interface RunningTabInfo {
	id: RunningTab;
	label: string;
	/** Why it shows nothing for this item; null when it does. */
	unavailable: string | null;
}

const POLL_MS = 10_000;
const LOG_POLL_MS = 2_000;
const MAX_LINES = 2_000;

export class RunningState {
	view = $state.raw<WorkspaceApps | null>(null);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** What runs on each computer the viewer manages. */
	busy = $state.raw<Record<string, RunnerBusy>>({});
	/** `RunningItem.key` of the item whose log panel shows; null: the first one. */
	selectedKey = $state<string | null>(null);
	tab = $state<RunningTab>("output");
	/** The keys being stopped, and "idle" while Stop all idle runs. */
	stopping = $state.raw<string[]>([]);
	stoppingIdle = $state(false);
	restarting = $state(false);
	opening = $state<string | null>(null);
	logLines = $state.raw<AppLogLine[]>([]);
	logsLoading = $state(false);
	logsError = $state<string | null>(null);
	/** "Open on phone" is showing its QR code. */
	phoneOpen = $state(false);
	/** Bumped every minute, so "up 12 min" moves. */
	now = $state(Date.now());

	readonly runners: RunnersState;
	readonly here: WorkspaceRunnersState;
	#logsOf: string | null = null;
	#logTimer: ReturnType<typeof setInterval> | null = null;

	constructor(private readonly session: WorkspaceSession) {
		this.runners = new RunnersState(() => session.workspace?.orgId);
		this.here = new WorkspaceRunnersState(() => session.workspace?.id);
	}

	get #ws(): string {
		return this.session.workspace!.id;
	}

	/** The computer the workspace and its projects run on. */
	get homeName(): string | null {
		return this.session.workspace?.runner?.name ?? null;
	}

	get servers(): RunningItem[] {
		const home = this.homeName;
		return serverItems(this.session.containers, () => home, this.now);
	}

	get items(): RunningItem[] {
		return [...this.servers, ...appItems(this.view, this.now)];
	}

	get count(): number {
		return this.items.length;
	}

	get idle(): RunningItem[] {
		return this.items.filter((item) => item.idle);
	}

	get selected(): RunningItem | null {
		const items = this.items;
		return items.find((item) => item.key === this.selectedKey) ?? items[0] ?? null;
	}

	get canEdit(): boolean {
		return this.session.canEdit;
	}

	// ── Computers ─────────────────────────────────────────────────────
	get computers(): (ComputerRow & { detail: string })[] {
		return computerRows(this.runners.runners, this.here.data, { admin: false }).map((row) => {
			const work = this.busy[row.id];
			const agents = work ? work.work.filter((item) => item.kind === "turn").length : null;
			return { ...row, detail: computerDetail(row, agents) };
		});
	}

	get onlineCount(): number {
		return this.computers.filter((row) => row.online).length;
	}

	async #readBusy(row: ComputerRow): Promise<void> {
		if (!row.manages || !row.online) return;
		const orgId = this.session.workspace?.orgId;
		try {
			const read = row.kind === "personal" ? await unwrap(api.GET("/v1/me/runners/{id}/busy", { params: { path: { id: row.id } } })) : await unwrap(api.GET("/v1/orgs/{org}/runners/{id}/busy", { params: { path: { org: orgId!, id: row.id } } }));
			this.busy = { ...this.busy, [row.id]: read };
		} catch {
			// Unknown: the row leaves the count of agents out.
		}
	}

	// ── Loading ───────────────────────────────────────────────────────
	async load(): Promise<void> {
		const id = this.session.workspace?.id;
		if (!id) return;
		try {
			// The generated client types `AppInstance` as nullable everywhere; the contract says what the route answers.
			this.view = (await appsApi.workspaceView(id)) as WorkspaceApps;
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	async loadComputers(): Promise<void> {
		await Promise.all([this.runners.load(), this.here.load()]);
		await Promise.all(computerRows(this.runners.runners, this.here.data, { admin: false }).map((row) => this.#readBusy(row)));
	}

	/** Keeps the page fresh while it is open. Returns the stop function (what an `$effect` returns). */
	start(): () => void {
		void this.load();
		void this.loadComputers();
		const timer = setInterval(() => {
			this.now = Date.now();
			if (document.visibilityState === "visible") void this.load();
		}, POLL_MS);
		const computers = setInterval(() => {
			if (document.visibilityState === "visible") void this.loadComputers();
		}, 30_000);
		return () => {
			clearInterval(timer);
			clearInterval(computers);
			this.#stopLogs();
		};
	}

	// ── Selecting and the log panel ───────────────────────────────────
	select(key: string): void {
		this.selectedKey = key;
		this.phoneOpen = false;
		const item = this.selected;
		if (item && this.tabInfo(item).find((tab) => tab.id === this.tab)?.unavailable) this.tab = this.firstTab(item);
	}

	/** The panel's tabs for an item, each with why it shows nothing when it does not. */
	tabInfo(item: RunningItem): RunningTabInfo[] {
		if (item.kind === "server")
			return [
				{ id: "output", label: "Output", unavailable: "Yard does not keep a dev server's output yet: open its project's chat to see what the agent saw." },
				{ id: "terminal", label: "Terminal", unavailable: this.canEdit ? null : "Terminals need edit access to this workspace." },
				{ id: "shell", label: "Agent's shell", unavailable: "The agent's own shell is not shared live; its commands are in the project's chat." },
			];
		return [
			{ id: "output", label: "Output", unavailable: null },
			{ id: "terminal", label: "Terminal", unavailable: item.database ? "A database has no shell here; use the database view of Apps." : this.canEdit ? null : "Terminals need edit access to this workspace." },
			{ id: "shell", label: "Agent's shell", unavailable: "Apps run without an agent, so there is no agent's shell." },
		];
	}

	firstTab(item: RunningItem): RunningTab {
		return this.tabInfo(item).find((tab) => !tab.unavailable)?.id ?? "output";
	}

	/** Reads the selected app's log while the Output tab shows it. Call from an `$effect` on `selected` and `tab`. */
	follow(item: RunningItem | null, tab: RunningTab): () => void {
		if (!item || item.kind !== "app" || tab !== "output") {
			this.#stopLogs();
			return () => {};
		}
		if (this.#logsOf !== item.key) {
			this.#stopLogs();
			this.#logsOf = item.key;
			this.logLines = [];
			this.logsError = null;
			this.logsLoading = true;
			void this.#readLogs(item);
			this.#logTimer = setInterval(() => void this.#readLogs(item), LOG_POLL_MS);
		}
		return () => {};
	}

	#stopLogs(): void {
		if (this.#logTimer) clearInterval(this.#logTimer);
		this.#logTimer = null;
		this.#logsOf = null;
	}

	async #readLogs(item: Extract<RunningItem, { kind: "app" }>): Promise<void> {
		try {
			const since = this.logLines.at(-1)?.seq ?? 0;
			const { lines } = item.containerId ? await appsApi.logs(item.containerId, item.repo, item.name, since) : await appsApi.workspaceLogs(this.#ws, item.repo, item.name, since);
			if (this.#logsOf !== item.key) return;
			const fresh = lines.filter((line) => line.seq > since);
			if (fresh.length) this.logLines = [...this.logLines, ...fresh].slice(-MAX_LINES);
			this.logsError = null;
		} catch (err) {
			if (this.#logsOf === item.key) this.logsError = errorText(err);
		} finally {
			if (this.#logsOf === item.key) this.logsLoading = false;
		}
	}

	/** The id of the shell the Terminal tab attaches to: an app's own container; for a dev server, its project's box. */
	terminalId(item: RunningItem): (() => Promise<string>) | undefined {
		if (item.kind !== "app") return undefined;
		return async () => (item.containerId ? await appsApi.terminal(item.containerId, item.repo, item.name) : await appsApi.workspaceTerminal(this.#ws, item.repo, item.name)).id;
	}

	// ── Open, Stop, Restart ───────────────────────────────────────────
	/** Opens an item in a new tab: an app at its address, a dev server's port behind Yard's sign-in. */
	async open(item: RunningItem): Promise<void> {
		if (item.kind === "app") {
			if (item.url) window.open(item.url, "_blank", "noopener");
			return;
		}
		if (item.port === null) return;
		// Opened at once, while the click still counts, and sent on when the signed address is there.
		const tab = window.open("", "_blank");
		this.opening = item.key;
		try {
			const url = await this.signedUrl(item);
			if (tab) {
				tab.opener = null;
				tab.location.replace(url);
			} else window.open(url, "_blank", "noopener");
		} catch (err) {
			tab?.close();
			this.session.toast((err as { status?: number }).status === 409 ? "Previews are not set up on this Yard." : errorText(err), "error");
		} finally {
			this.opening = null;
		}
	}

	async signedUrl(item: Extract<RunningItem, { kind: "server" }>): Promise<string> {
		const res = await unwrap(api.POST("/v1/containers/{id}/previews/{port}/open", { params: { path: { id: item.containerId, port: item.port! } }, body: { path: "/" } }));
		return res.redirect;
	}

	canOpen(item: RunningItem): boolean {
		return item.kind === "app" ? !!item.url && !item.database : item.port !== null;
	}

	async #stopOne(item: RunningItem): Promise<void> {
		if (item.kind === "server") await unwrap(api.POST("/v1/chats/{id}/background/{processId}/stop", { params: { path: { id: item.chatId, processId: item.processId } } }));
		else if (item.containerId) await appsApi.action(item.containerId, item.repo, item.name, "stop");
		else await appsApi.workspaceAction(this.#ws, item.repo, item.name, "stop");
	}

	async stop(item: RunningItem): Promise<void> {
		this.stopping = [...this.stopping, item.key];
		try {
			await this.#stopOne(item);
			this.session.toast(`Stopped ${item.title}`);
		} catch (err) {
			this.session.toast(errorText(err), "error");
		} finally {
			this.stopping = this.stopping.filter((key) => key !== item.key);
		}
		await this.load();
	}

	/** Stops every idle item: dev servers nobody touched for an hour while their agent rests, and sleeping apps. */
	async stopIdle(): Promise<void> {
		const idle = this.idle;
		if (!idle.length) return;
		this.stoppingIdle = true;
		this.stopping = [...this.stopping, ...idle.map((item) => item.key)];
		const results = await Promise.allSettled(idle.map((item) => this.#stopOne(item)));
		const failed = results.filter((result) => result.status === "rejected").length;
		this.stopping = this.stopping.filter((key) => !idle.some((item) => item.key === key));
		this.stoppingIdle = false;
		const stopped = idle.length - failed;
		this.session.toast(failed ? `Stopped ${stopped} of ${idle.length}; ${failed} could not be stopped` : stopped === 1 ? "Stopped 1 idle item" : `Stopped ${stopped} idle items`, failed ? "error" : undefined);
		await this.load();
	}

	canRestart(item: RunningItem): boolean {
		return item.kind === "app" && this.canEdit;
	}

	async restart(item: RunningItem): Promise<void> {
		if (item.kind !== "app") return;
		this.restarting = true;
		try {
			if (item.containerId) await appsApi.action(item.containerId, item.repo, item.name, "restart");
			else await appsApi.workspaceAction(this.#ws, item.repo, item.name, "restart");
			this.session.toast(`Restarting ${item.name}`);
		} catch (err) {
			this.session.toast(errorText(err), "error");
		} finally {
			this.restarting = false;
		}
		await this.load();
	}

	// ── Open on phone ─────────────────────────────────────────────────
	/** The address a phone opens, with its QR code: an app's own address; a dev server's is signed when asked. */
	phoneLink = $state.raw<{ label: string; url: string; modules: boolean[][] | null } | null>(null);

	async openOnPhone(item: RunningItem): Promise<void> {
		this.phoneOpen = true;
		this.phoneLink = null;
		try {
			const url = item.kind === "app" ? item.url : await this.signedUrl(item);
			if (!url) return;
			this.phoneLink = { label: item.title, url, modules: encode(url).data };
		} catch (err) {
			this.phoneOpen = false;
			this.session.toast(errorText(err), "error");
		}
	}

	// ── Ask AI ────────────────────────────────────────────────────────
	/** Opens this person's chat with the question started: the item and its log's tail. */
	ask(item: RunningItem | null): void {
		const text = item ? askAboutLog(item.title, item.kind === "app" && this.tab === "output" ? this.logLines.map((line) => line.text) : []) : "About what runs in this workspace: ";
		this.session.layout.setRightOpen(true);
		const tabs = this.session.chatTabs;
		void (tabs.loaded ? Promise.resolve() : tabs.load()).then(() => {
			if (!tabs.mineId) return;
			tabs.select(tabs.mineId);
			this.session.chats.controller(tabs.mineId, tabs.containerId).draft = text;
		});
	}

	/** Who started the item, and where, under the panel. */
	origin(item: RunningItem): { text: string; project: string | null; slug: string | null } {
		if (item.kind === "server") return { text: "Started by the agent in", project: item.project, slug: item.slug };
		if (item.project) return { text: item.startedBy ? `Started by ${item.startedBy} in` : "A preview of", project: item.project, slug: item.slug };
		return { text: item.startedBy ? `Started by ${item.startedBy}, from the workspace's copy of ${item.repo}.` : `From the workspace's copy of ${item.repo}.`, project: null, slug: null };
	}
}
