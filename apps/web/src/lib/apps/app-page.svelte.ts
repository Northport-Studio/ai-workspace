/**
 * One hosted app's own page (A71): `/[org]/[scope]/apps/[app]?tab=`. Overview (status, address, access, runner,
 * starts), Logs (`AppLogsState`, as in the list's panel), Config (`app.yaml` as text, saved through the objects API
 * with its base so a newer file is not overwritten), Ports (the ports `app.yaml` names and their addresses) and Data
 * (what happens to its saves, its volumes, and the bundle's `seed/` and `.meta/` files). Made by the route and
 * handed to `AppPage`; the views stay stateless.
 */
import type { AppDeployEntry, AppLogEntry, HostedApp, HostedAppConfig } from "@yard/shared/contract";
import type { AppLogView } from "./app-logs.svelte.ts";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import type { Notice } from "#lib/files/folder.svelte.ts";

export const APP_TABS = ["overview", "logs", "config", "ports", "data"] as const;
export type AppTab = (typeof APP_TABS)[number];

/** `?tab=` as a tab; anything else is the Overview. */
export const tabOf = (raw: string | null | undefined): AppTab => ((APP_TABS as readonly string[]).includes(raw ?? "") ? (raw as AppTab) : "overview");

/** What the Logs tab shows: `AppLogsState`'s fields. */
export interface AppPageLogs {
	view: AppLogView;
	lines: readonly AppLogEntry[];
	deploys: readonly AppDeployEntry[];
	online: boolean;
	loading: boolean;
	error: string | null;
	follow: boolean;
	query: string;
}

/** A file of the app's bundle, as the Data tab lists it. */
export interface AppBundleFile {
	path: string;
	dir: boolean;
	size: number;
	mtimeMs: number;
}

export type AppSaveAnswer = { ok: true; mtimeMs: number } | { ok: false; reason: "invalid" | "conflict"; errors: { path?: string; message: string }[]; mtimeMs: number | null };

/** What the page reads and writes: the API in the app, fakes in tests. */
export interface AppPageClient {
	app(id: string): Promise<HostedApp>;
	config(id: string): Promise<HostedAppConfig>;
	deploys(id: string): Promise<{ deploys: AppDeployEntry[] }>;
	files(id: string): Promise<{ files: AppBundleFile[] }>;
	save(id: string, content: string, baseMtimeMs: number | undefined): Promise<AppSaveAnswer>;
	restart(id: string): Promise<HostedApp>;
	wake(id: string): Promise<HostedApp>;
	stop(id: string): Promise<HostedApp>;
}

/** `GET /v1/apps/{id}/config` is new in A71: the cast goes once codegen has the route in `openapi.ts`. */
type LooseGet = (path: string, init: { params: { path: { id: string } } }) => Promise<{ data?: HostedAppConfig; error?: unknown; response: Response }>;

export const appPageApi: AppPageClient = {
	app: (id) => unwrap(api.GET("/v1/apps/{id}", { params: { path: { id } } })),
	config: (id) => unwrap((api.GET as unknown as LooseGet)("/v1/apps/{id}/config", { params: { path: { id } } })) as Promise<HostedAppConfig>,
	deploys: (id) => unwrap(api.GET("/v1/apps/{id}/deploys", { params: { path: { id } } })),
	files: (id) => unwrap(api.GET("/v1/objects/{id}/tree", { params: { path: { id } } })),
	save: (id, content, baseMtimeMs) => unwrap(api.PUT("/v1/objects/{id}/file", { params: { path: { id }, query: { path: "app.yaml" } }, body: { content, encoding: "utf8", baseMtimeMs } })),
	restart: (id) => unwrap(api.POST("/v1/apps/{id}/restart", { params: { path: { id } } })),
	wake: (id) => unwrap(api.POST("/v1/apps/{id}/wake", { params: { path: { id } } })),
	stop: (id) => unwrap(api.POST("/v1/apps/{id}/stop", { params: { path: { id } } })),
};

/** The bundle folders the Data tab shows: the seed a daily reset starts from, and the deploy records. */
export function dataFiles(files: readonly AppBundleFile[], seed: string | null): { seed: AppBundleFile[]; meta: AppBundleFile[] } {
	const under = (dir: string) => files.filter((f) => !f.dir && f.path.startsWith(`${dir}/`)).sort((a, b) => a.path.localeCompare(b.path));
	return { seed: seed ? under(seed) : [], meta: under(".meta") };
}

/** The address of a port: the app's own for its first public http port, `<subdomain>-<name>` for the others. */
export function portAddress(app: Pick<HostedApp, "url" | "subdomain">, port: { name: string; public: boolean; protocol: string }, first: boolean): string | null {
	if (!port.public || port.protocol === "tcp" || !app.url) return null;
	if (first) return app.url;
	return app.url.replace(`//${app.subdomain}.`, `//${app.subdomain}-${port.name}.`);
}

export class AppPageState {
	app = $state.raw<HostedApp | null>(null);
	config = $state.raw<HostedAppConfig | null>(null);
	deploys = $state.raw<AppDeployEntry[]>([]);
	files = $state.raw<AppBundleFile[]>([]);
	loading = $state(false);
	error = $state<string | null>(null);
	busy = $state(false);
	/** The Config tab's text as edited; equal to `config.yaml` when nothing changed. */
	draft = $state("");
	saving = $state(false);
	saveErrors = $state.raw<string[]>([]);
	conflict = $state(false);

	readonly #client: AppPageClient;
	readonly #notify: Notice;
	#id: string | null = null;
	#seq = 0;

	constructor(deps: { client?: AppPageClient; notify?: Notice } = {}) {
		this.#client = deps.client ?? appPageApi;
		this.#notify = deps.notify ?? (() => {});
	}

	get dirty(): boolean {
		return this.config?.yaml != null && this.draft !== this.config.yaml;
	}

	get data(): { seed: AppBundleFile[]; meta: AppBundleFile[] } {
		return dataFiles(this.files, this.config?.seed ?? null);
	}

	/** Read the app (again, with the same id: after a restart). */
	async open(id: string | null): Promise<void> {
		if (id !== this.#id) {
			this.#id = id;
			this.app = null;
			this.config = null;
			this.deploys = [];
			this.files = [];
			this.draft = "";
			this.saveErrors = [];
			this.conflict = false;
		}
		if (!id) return;
		const seq = ++this.#seq;
		this.loading = true;
		this.error = null;
		try {
			const app = await this.#client.app(id);
			if (seq !== this.#seq) return;
			this.app = app;
			// The rest needs the runner: each part fails on its own and leaves the others.
			const [config, deploys, files] = await Promise.allSettled([this.#client.config(id), this.#client.deploys(id), this.#client.files(id)]);
			if (seq !== this.#seq) return;
			if (config.status === "fulfilled") {
				const wasClean = !this.dirty;
				this.config = config.value;
				if (wasClean) this.draft = config.value.yaml ?? "";
			}
			if (deploys.status === "fulfilled") this.deploys = deploys.value.deploys;
			if (files.status === "fulfilled") this.files = files.value.files;
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) this.loading = false;
		}
	}

	setDraft(text: string): void {
		this.draft = text;
		this.saveErrors = [];
	}

	revert(): void {
		this.draft = this.config?.yaml ?? "";
		this.saveErrors = [];
		this.conflict = false;
	}

	/** Save `app.yaml`; the runner checks it against `yard/app@1` and refuses one that changed meanwhile. */
	async save(): Promise<boolean> {
		const id = this.#id;
		if (!id || !this.dirty || this.saving) return false;
		this.saving = true;
		try {
			const res = await this.#client.save(id, this.draft, this.config?.mtimeMs ?? undefined);
			if (!res.ok) {
				this.conflict = res.reason === "conflict";
				this.saveErrors = res.reason === "conflict" ? ["app.yaml changed since it was opened. Revert to read it again."] : res.errors.map((e) => (e.path ? `${e.path}: ${e.message}` : e.message));
				return false;
			}
			this.#notify("Saved app.yaml. Deploy again to run it.");
			this.config = this.config ? { ...this.config, yaml: this.draft, mtimeMs: res.mtimeMs } : null;
			this.saveErrors = [];
			this.conflict = false;
			// What it says now (ports, volumes) comes from the API's reading of it.
			void this.#reread(id);
			return true;
		} catch (err) {
			this.saveErrors = [errorText(err)];
			return false;
		} finally {
			this.saving = false;
		}
	}

	/** The app as a deploy or a move on this page left it: shown at once, then its starts and files read again. */
	put(app: HostedApp): void {
		if (app.id !== this.#id) return;
		this.app = app;
		void this.open(app.id);
	}

	restart = () => this.#act((id) => this.#client.restart(id), "Restarting");
	wake = () => this.#act((id) => this.#client.wake(id), "Starting");
	stop = () => this.#act((id) => this.#client.stop(id), "Stopped");

	async #reread(id: string): Promise<void> {
		try {
			const config = await this.#client.config(id);
			if (id === this.#id) this.config = config;
		} catch {
			// The text saved; what it says shows on the next read.
		}
	}

	async #act(call: (id: string) => Promise<HostedApp>, done: string): Promise<void> {
		const id = this.#id;
		if (!id || this.busy) return;
		this.busy = true;
		try {
			this.app = await call(id);
			this.#notify(`${done} ${this.app.title}`);
		} catch (err) {
			this.#notify(errorText(err), "error");
		} finally {
			this.busy = false;
		}
	}
}
