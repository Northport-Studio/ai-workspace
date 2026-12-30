/**
 * Runs › Running (W44, `/[org]/[scope]/runs/running`; was the running mod's page): what agents left running in the
 * scope's projects (dev servers from a project's background processes, each project's own apps and the previews of
 * open work), the org's machines, and the log panel of the item chosen with Open, Open on phone (a QR code), Restart,
 * Stop and Ask about this. Reads only routes that exist, through `RunningApi`, so its tests hand in a fake. The pure
 * rows are `running.ts`.
 */
import type { components } from "@yard/shared/client";
import type { MachineRow, Project, WorkspaceApps } from "@yard/shared/contract";
import type { AppLogLine } from "@yard/shared/protocol";
import { encode } from "uqr";
import { errorText } from "#lib/format/nav.ts";
import type { RunningApi } from "./running-api.ts";
import { appItems, askAboutLog, serverItems, type RunningItem } from "./running.ts";

type Container = components["schemas"]["Container"];

/** A row of the view: the item and the project it runs in. `key` is unique across projects. */
export interface RunningEntry {
	key: string;
	project: { id: string; name: string; key: string | null };
	item: RunningItem;
}

export interface RunningArgs {
	org: string | null;
	/** The scope's projects: one, or every one in `all`. */
	projects: readonly Project[];
	canEdit: boolean;
}

const POLL_MS = 10_000;
const LOG_POLL_MS = 2_000;
const MAX_LINES = 2_000;

/** The rows of every project, in the projects' order: dev servers first, then apps. */
export function runningEntries(projects: readonly Project[], read: ReadonlyMap<string, { containers: Container[]; apps: WorkspaceApps | null }>, machine: string | null, now: number): RunningEntry[] {
	const out: RunningEntry[] = [];
	for (const p of projects) {
		const r = read.get(p.id);
		if (!r) continue;
		const project = { id: p.id, name: p.name, key: p.key };
		for (const item of [...serverItems(r.containers, () => r.apps?.runsOn?.name ?? machine, now), ...appItems(r.apps, now)]) out.push({ key: `${p.id}|${item.key}`, project, item });
	}
	return out;
}

export class RunningView {
	read = $state.raw<ReadonlyMap<string, { containers: Container[]; apps: WorkspaceApps | null }>>(new Map());
	machines = $state.raw<MachineRow[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** The entry whose log panel shows; null: the first. */
	selectedKey = $state<string | null>(null);
	stopping = $state.raw<string[]>([]);
	restarting = $state(false);
	logLines = $state.raw<AppLogLine[]>([]);
	logsLoading = $state(false);
	logsError = $state<string | null>(null);
	/** Open on phone: the address and its QR code, while shown. */
	phone = $state.raw<{ label: string; url: string; modules: boolean[][] } | null>(null);
	/** Bumped every poll, so "up 12 min" moves. */
	now = $state(Date.now());
	#seq = 0;
	#logsOf: string | null = null;
	#logTimer: ReturnType<typeof setInterval> | null = null;

	constructor(
		private readonly http: RunningApi,
		private readonly args: () => RunningArgs,
		private readonly toast: (text: string, tone?: "error") => void = () => {},
	) {}

	// A closure, so `args` is read when first derived, after the constructor has set it.
	readonly entries: RunningEntry[] = $derived.by(() => runningEntries(this.args().projects, this.read, null, this.now));
	readonly selected: RunningEntry | null = $derived(this.entries.find((e) => e.key === this.selectedKey) ?? this.entries[0] ?? null);
	readonly idle: RunningEntry[] = $derived(this.entries.filter((e) => e.item.idle));
	readonly onlineMachines: number = $derived(this.machines.filter((m) => m.online).length);

	get canEdit(): boolean {
		return this.args().canEdit;
	}

	async load(): Promise<void> {
		const { org, projects } = this.args();
		if (!org) return;
		const seq = ++this.#seq;
		const reads = await Promise.allSettled(projects.map(async (p) => [p.id, { containers: await this.http.containers(p.id), apps: await this.http.apps(p.id).catch(() => null) }] as const));
		const machines = await this.http.machines(org).catch(() => null);
		if (seq !== this.#seq) return;
		const ok = reads.filter((r) => r.status === "fulfilled").map((r) => r.value);
		const failed = reads.find((r) => r.status === "rejected");
		this.read = new Map(ok);
		if (machines) this.machines = machines;
		this.error = failed && !ok.length ? errorText(failed.reason) : null;
		this.loaded = true;
	}

	/** Keeps the view fresh while it is open; returns the stop. */
	start(): () => void {
		void this.load();
		const timer = setInterval(() => {
			this.now = Date.now();
			if (typeof document === "undefined" || document.visibilityState === "visible") void this.load();
		}, POLL_MS);
		return () => {
			clearInterval(timer);
			this.#stopLogs();
		};
	}

	select(key: string): void {
		this.selectedKey = key;
		this.phone = null;
	}

	/** Why the log panel has no output for an entry; null when it does. */
	noOutput(entry: RunningEntry): string | null {
		if (entry.item.kind === "server") return "Yard does not keep a dev server's output: its commands and what the agent saw are in the project's chat.";
		if (entry.item.database) return "A database writes no output here; use the database view of Apps.";
		return null;
	}

	/** Reads the chosen app's log while it shows. Call from an `$effect` on `selected`. */
	follow(entry: RunningEntry | null): () => void {
		if (!entry || entry.item.kind !== "app" || this.noOutput(entry)) {
			this.#stopLogs();
			this.logLines = [];
			return () => {};
		}
		if (this.#logsOf !== entry.key) {
			this.#stopLogs();
			this.#logsOf = entry.key;
			this.logLines = [];
			this.logsError = null;
			this.logsLoading = true;
			const item = entry.item;
			void this.#readLogs(entry.key, entry.project.id, item);
			this.#logTimer = setInterval(() => void this.#readLogs(entry.key, entry.project.id, item), LOG_POLL_MS);
		}
		return () => {};
	}

	#stopLogs(): void {
		if (this.#logTimer) clearInterval(this.#logTimer);
		this.#logTimer = null;
		this.#logsOf = null;
	}

	async #readLogs(key: string, project: string, item: Extract<RunningItem, { kind: "app" }>): Promise<void> {
		try {
			const since = this.logLines.at(-1)?.seq ?? 0;
			const lines = await this.http.logs(project, item, since);
			if (this.#logsOf !== key) return;
			const fresh = lines.filter((l) => l.seq > since);
			if (fresh.length) this.logLines = [...this.logLines, ...fresh].slice(-MAX_LINES);
			this.logsError = null;
		} catch (err) {
			if (this.#logsOf === key) this.logsError = errorText(err);
		} finally {
			if (this.#logsOf === key) this.logsLoading = false;
		}
	}

	canOpen(entry: RunningEntry): boolean {
		const item = entry.item;
		return item.kind === "app" ? !!item.url && !item.database : item.port !== null;
	}

	/** The address Open goes to: an app's own; a dev server's signed when asked. */
	async address(entry: RunningEntry): Promise<string | null> {
		const item = entry.item;
		if (item.kind === "app") return item.url;
		if (item.port === null) return null;
		return this.http.signedUrl(item.containerId, item.port);
	}

	async openOnPhone(entry: RunningEntry): Promise<void> {
		try {
			const url = await this.address(entry);
			if (!url) return;
			this.phone = { label: entry.item.title, url, modules: encode(url).data };
		} catch (err) {
			this.phone = null;
			this.toast(errorText(err), "error");
		}
	}

	closePhone(): void {
		this.phone = null;
	}

	async stop(entry: RunningEntry): Promise<void> {
		this.stopping = [...this.stopping, entry.key];
		try {
			await this.http.stop(entry.project.id, entry.item);
			this.toast(`Stopped ${entry.item.title}`);
		} catch (err) {
			this.toast(errorText(err), "error");
		} finally {
			this.stopping = this.stopping.filter((k) => k !== entry.key);
		}
		await this.load();
	}

	/** Stops every idle entry: dev servers nobody touched for an hour while their agent rests, and sleeping apps. */
	async stopIdle(): Promise<void> {
		const idle = this.idle;
		if (!idle.length) return;
		this.stopping = [...this.stopping, ...idle.map((e) => e.key)];
		const results = await Promise.allSettled(idle.map((e) => this.http.stop(e.project.id, e.item)));
		const failed = results.filter((r) => r.status === "rejected").length;
		this.stopping = this.stopping.filter((k) => !idle.some((e) => e.key === k));
		const stopped = idle.length - failed;
		this.toast(failed ? `Stopped ${stopped} of ${idle.length}; ${failed} could not be stopped` : stopped === 1 ? "Stopped 1 idle item" : `Stopped ${stopped} idle items`, failed ? "error" : undefined);
		await this.load();
	}

	canRestart(entry: RunningEntry): boolean {
		return entry.item.kind === "app" && this.canEdit;
	}

	async restart(entry: RunningEntry): Promise<void> {
		if (entry.item.kind !== "app") return;
		this.restarting = true;
		try {
			await this.http.restart(entry.project.id, entry.item);
			this.toast(`Restarting ${entry.item.name}`);
		} catch (err) {
			this.toast(errorText(err), "error");
		} finally {
			this.restarting = false;
		}
		await this.load();
	}

	/** What Ask about this puts in Ask: the entry and its log's tail. The person sends it. */
	askText(entry: RunningEntry | null): string {
		if (!entry) return "About what runs in these projects: ";
		return askAboutLog(entry.item.title, entry.item.kind === "app" ? this.logLines.map((l) => l.text) : []);
	}
}
