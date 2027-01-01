/**
 * The selected hosted app's logs (A72): its own lines (build, run, system), the proxy's access lines, or its
 * deploy history. Follow polls the runner for new lines; a filter narrows what is shown; Download saves the shown
 * lines as text. Made by `routes/(app)/[org]/[scope]/apps/+page.svelte` and handed to `AppPanel`.
 */
import type { AppDeployEntry, AppLogEntry } from "@yard/shared/contract";
import { errorText } from "#lib/format/nav.ts";
import { hostingApi, type HostingClient } from "./hosted-client.ts";

export type AppLogView = "app" | "proxy" | "deploys";

/** Starts a repeating poll, returns its stop. Tests pass one that runs by hand. */
export type Poll = (run: () => void, ms: number) => () => void;

const everyMs: Poll = (run, ms) => {
	const id = setInterval(run, ms);
	return () => clearInterval(id);
};

/** How many lines the panel keeps; older ones fall off the top. */
export const KEEP_LINES = 2000;
export const FOLLOW_MS = 2000;

export class AppLogsState {
	view = $state<AppLogView>("app");
	lines = $state.raw<AppLogEntry[]>([]);
	deploys = $state.raw<AppDeployEntry[]>([]);
	/** False when the runner is away: the lines are the last ones it sent. */
	online = $state(true);
	loading = $state(false);
	error = $state<string | null>(null);
	follow = $state(true);
	query = $state("");

	readonly #client: HostingClient;
	readonly #poll: Poll;
	#app: string | null = null;
	#since = 0;
	#seq = 0;
	#stop: (() => void) | null = null;

	constructor(deps: { client?: HostingClient; poll?: Poll } = {}) {
		this.#client = deps.client ?? hostingApi;
		this.#poll = deps.poll ?? everyMs;
	}

	/** The lines the filter lets through (case-insensitive, plain text). */
	get shown(): AppLogEntry[] {
		const q = this.query.trim().toLowerCase();
		return q ? this.lines.filter((l) => l.text.toLowerCase().includes(q)) : this.lines;
	}

	/** Show another app's logs (null: none selected). Starts over and follows again. */
	open(app: string | null): void {
		if (app === this.#app) return;
		this.#app = app;
		this.#reset();
		if (app) void this.#read();
		this.#follow();
	}

	setView(view: AppLogView): void {
		if (view === this.view) return;
		this.view = view;
		this.#reset();
		void this.#read();
		this.#follow();
	}

	setFollow(on: boolean): void {
		this.follow = on;
		this.#follow();
	}

	setQuery(q: string): void {
		this.query = q;
	}

	/** Read again now (after a restart or a move). */
	refresh(): Promise<void> {
		return this.#read();
	}

	/** The shown lines as a text file's content. */
	text(): string {
		if (this.view === "deploys") return this.deploys.map((d) => `${d.startedAt}\t${d.kind}\t${d.status}\t${d.runnerName ?? "-"}\t${d.sourceSha ?? "-"}\t${d.error ?? ""}`).join("\n");
		return this.shown.map((l) => `${new Date(l.t).toISOString()}\t${l.stream}\t${l.text}`).join("\n");
	}

	destroy(): void {
		this.#stop?.();
		this.#stop = null;
		this.#app = null;
	}

	#reset(): void {
		this.#seq++;
		this.#since = 0;
		this.lines = [];
		this.deploys = [];
		this.error = null;
		this.online = true;
	}

	#follow(): void {
		this.#stop?.();
		this.#stop = null;
		if (this.follow && this.#app && this.view !== "deploys") this.#stop = this.#poll(() => void this.#read(), FOLLOW_MS);
	}

	async #read(): Promise<void> {
		const app = this.#app;
		if (!app) return;
		const seq = this.#seq;
		const view = this.view;
		this.loading = true;
		try {
			if (view === "deploys") {
				const res = await this.#client.deploys(app);
				if (seq !== this.#seq) return;
				this.deploys = res.deploys;
			} else {
				const res = await this.#client.logs(app, view, this.#since);
				if (seq !== this.#seq) return;
				this.online = res.online;
				if (res.lines.length) {
					this.#since = res.lines[res.lines.length - 1]!.seq;
					const next = [...this.lines, ...res.lines];
					this.lines = next.length > KEEP_LINES ? next.slice(next.length - KEEP_LINES) : next;
				}
			}
			this.error = null;
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) this.loading = false;
		}
	}
}
