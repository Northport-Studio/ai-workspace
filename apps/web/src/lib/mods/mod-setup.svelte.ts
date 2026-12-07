/**
 * A mod's setup (plan 04), the system behind `ModSetup.svelte`: its `setup.yaml` with which keys are set, its webhooks,
 * the keys being typed, the test steps' answers and a new webhook's secret, shown this once. One per mod shown; the
 * page that shows it makes it and loads it.
 */
import type { ModRunResult, ModSetupDto, ModWebhookCreated, ModWebhookDto } from "@yard/shared/contract";
import { copyText } from "#lib/format/nav.ts";
import { api, unwrap } from "#lib/api.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

export type SecretScope = "org" | "person";

export class ModSetupState {
	setup = $state.raw<ModSetupDto | null>(null);
	hooks = $state.raw<ModWebhookDto[]>([]);
	/** The keys typed and not saved yet, by name. */
	values = $state<Record<string, string>>({});
	busy = $state<string | null>(null);
	tested = $state<Record<string, ModRunResult>>({});
	/** A webhook's secret, by its id, shown this once. */
	shown = $state<Record<string, string>>({});
	readonly workspaceId: string;
	readonly modId: string;
	/** A project's own mod (`.yard/mods`): the project it lives in. */
	readonly projectId: string | null;

	constructor(workspaceId: string, modId: string, projectId: string | null = null) {
		this.workspaceId = workspaceId;
		this.modId = modId;
		this.projectId = projectId;
	}

	get #path() {
		return { ws: this.workspaceId, mod: this.modId };
	}
	get #place() {
		return this.projectId ? { project: this.projectId } : {};
	}

	async load(): Promise<void> {
		const path = this.#path;
		try {
			[this.setup, this.hooks] = await Promise.all([
				unwrap(api.GET("/v1/workspaces/{ws}/mods/{mod}/setup", { params: { path, query: this.#place } })),
				unwrap(api.GET("/v1/workspaces/{ws}/mods/{mod}/webhooks", { params: { path } })).then((r) => r.webhooks),
			]);
		} catch {
			this.setup = null;
		}
	}

	/**
	 * Whether a setup step (0-based) is done: a key that runs by the caller have, a webhook that is made, a test that
	 * passed. Text and links are never "done" (`null`): they are read, not done.
	 */
	stepDone(index: number): boolean | null {
		const step = this.setup?.steps[index];
		if (!step) return null;
		if (step.type === "secret") return this.setup!.secrets.find((s) => s.name === step.name)?.ready ?? false;
		if (step.type === "webhook") return this.hooks.some((h) => h.system === step.system);
		if (step.type === "test") return this.tested[step.action]?.status === "done";
		return null;
	}

	/** Setting up · `done` of `total`: the steps that ask for something, and the OAuth connections. */
	get progress(): { done: number; total: number } {
		const setup = this.setup;
		if (!setup) return { done: 0, total: 0 };
		const steps = setup.steps.map((_, i) => this.stepDone(i)).filter((d): d is boolean => d !== null);
		const oauth = setup.oauth.map((o) => o.connected);
		const all = [...steps, ...oauth];
		return { done: all.filter(Boolean).length, total: all.length };
	}

	async #act<T>(key: string, run: () => Promise<T>, done?: string): Promise<T | null> {
		this.busy = key;
		try {
			const out = await run();
			if (done) toasts.show(done);
			return out;
		} catch (err) {
			toasts.show((err as Error).message || "That did not work.", "error");
			return null;
		} finally {
			this.busy = null;
		}
	}

	type(name: string, value: string): void {
		this.values[name] = value;
	}

	async saveSecret(name: string, scope: SecretScope): Promise<void> {
		const value = this.values[name]?.trim();
		if (!value) return;
		const next = await this.#act(`secret:${name}`, () => unwrap(api.PUT("/v1/workspaces/{ws}/mods/{mod}/secrets/{name}", { params: { path: { ...this.#path, name }, query: this.#place }, body: { scope, value } })), `${name} is set${scope === "org" ? " for the org" : " for you"}.`);
		if (next) {
			this.setup = next;
			this.values[name] = "";
		}
	}

	async clearSecret(name: string, scope: SecretScope): Promise<void> {
		const next = await this.#act(`clear:${name}`, () => unwrap(api.DELETE("/v1/workspaces/{ws}/mods/{mod}/secrets/{name}", { params: { path: { ...this.#path, name }, query: { scope, ...this.#place } } })), `${name} is removed.`);
		if (next) this.setup = next;
	}

	/** OAuth: the provider's own page signs in, then comes back to this page with `?oauth=connected|failed`. */
	async connect(provider: string): Promise<void> {
		const next = `${window.location.pathname}${window.location.search}`;
		const out = await this.#act(`oauth:${provider}`, () => unwrap(api.POST("/v1/workspaces/{ws}/mods/{mod}/oauth/{provider}/start", { params: { path: { ...this.#path, provider } }, body: { next, ...this.#place } })));
		if (out) window.location.assign(out.url);
	}

	async disconnect(provider: string): Promise<void> {
		const next = await this.#act(`unlink:${provider}`, () => unwrap(api.DELETE("/v1/workspaces/{ws}/mods/{mod}/oauth/{provider}", { params: { path: { ...this.#path, provider }, query: this.#place } })), "Disconnected.");
		if (next) this.setup = next;
	}

	async test(action: string): Promise<void> {
		const out = await this.#act(`test:${action}`, () => unwrap(api.POST("/v1/workspaces/{ws}/mod-actions/{action}/run", { params: { path: { ws: this.workspaceId, action } }, body: { with: {} } })));
		if (out) this.tested = { ...this.tested, [action]: out as ModRunResult };
	}

	/** True when the webhook is made (the Webhooks section then reloads). */
	async makeHook(system: string): Promise<boolean> {
		const made: ModWebhookCreated | null = await this.#act(`hook:${system}`, () => unwrap(api.POST("/v1/workspaces/{ws}/mods/{mod}/webhooks", { params: { path: this.#path }, body: { system, scope: "workspace" } })), "The webhook is made: paste its address and secret into the service.");
		if (!made) return false;
		this.hooks = [...this.hooks, made.webhook];
		if (made.secret) this.shown = { ...this.shown, [made.webhook.id]: made.secret };
		return true;
	}

	copy(text: string, what: string): void {
		void copyText(text).then((ok) => ok && toasts.show(`${what} copied.`));
	}
}
