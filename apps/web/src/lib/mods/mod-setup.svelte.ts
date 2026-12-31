/**
 * A mod's setup (plan 04), the system behind `ModSetup.svelte`: its `setup.yaml` with which keys are set, its webhooks,
 * the keys being typed, the test steps' answers and a new webhook's secret, shown this once. One per mod shown; the
 * page that shows it makes it and loads it.
 */
import type { ModReauthDto, ModRunResult, ModSetupAnswer, ModSetupDto, ModSetupStep, ModWebhookCreated, ModWebhookDto } from "@yard/shared/contract";
import { answered, mappingRows } from "@yard/shared/mod";
import { copyText } from "@yard/shared/ui/dnd/clipboard.ts";
import { api, unwrap } from "#lib/api.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { nextAsk } from "./reauth.svelte.ts";

export type SecretScope = "org" | "person";
type AnswerStep = Extract<ModSetupStep, { type: "field" | "mapping" }>;
type MappingStep = Extract<ModSetupStep, { type: "mapping" }>;

/** Where a webhook step is: not made, made and waiting for the service's first event, an event came, or it refuses them. */
export type HookWait = { state: "none" } | { state: "waiting" } | { state: "received"; at: string } | { state: "refused"; error: string };

/** How often the setup asks again while a webhook waits for its first event. */
export const HOOK_POLL_MS = 5000;

export class ModSetupState {
	setup = $state.raw<ModSetupDto | null>(null);
	hooks = $state.raw<ModWebhookDto[]>([]);
	/** The keys typed and not saved yet, by name. */
	values = $state<Record<string, string>>({});
	busy = $state<string | null>(null);
	tested = $state<Record<string, ModRunResult>>({});
	/** A webhook's secret, by its id, shown this once. */
	shown = $state<Record<string, string>>({});
	/** A field or mapping step's answer being edited, by its key; absent while it shows what is kept. */
	drafts = $state<Record<string, ModSetupAnswer>>({});
	/** A row a person is adding to a mapping, by its key. */
	newRow = $state<Record<string, string>>({});
	/** What a change of the mod asks members to give again ("Re-authorise mine"); null when it cannot be read. */
	reauth = $state.raw<ModReauthDto | null>(null);
	/** The setup step (1-based) "Re-authorise mine" points at, when the page names none. */
	focus = $state<number | null>(null);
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
		await this.loadReauth();
	}

	async loadReauth(): Promise<void> {
		try {
			this.reauth = await unwrap(api.GET("/v1/workspaces/{ws}/mods/{mod}/reauth", { params: { path: this.#path } }));
		} catch {
			this.reauth = null;
		}
	}

	/**
	 * "Re-authorise mine": a sign-in asked again goes to the service (as Connect); a key asked again is its setup step,
	 * returned and marked (`focus`) for the page to show.
	 */
	async reauthorise(): Promise<number | null> {
		const ask = nextAsk(this.reauth);
		if (!ask) return null;
		if (ask.kind === "oauth") {
			await this.connect(ask.name);
			return null;
		}
		this.focus = ask.setupStep;
		return ask.setupStep;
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
		if (step.type === "field" || step.type === "mapping") return answered(step, this.setup!.answers?.[step.key]);
		if (step.type === "consent") return this.consented;
		return null;
	}

	// --- consent -------------------------------------------------------------------------------------------------------

	/** An org admin allowed all the mod asks to reach in Yard; true for a mod that asks for none (or Yard's own). */
	get consented(): boolean {
		const consent = this.setup?.consent;
		return !consent || consent.needs.every((need) => consent.allowed.includes(need));
	}

	/** Allow what the mod asks to reach in Yard, or take it back (org admins). */
	async setConsent(allow: boolean): Promise<void> {
		const next = await this.#act("consent", () => unwrap(api.PUT("/v1/workspaces/{ws}/mods/{mod}/consent", { params: { path: this.#path, query: this.#place }, body: { allow } })), allow ? "Allowed." : "Taken back.");
		if (next) this.setup = next;
	}

	// --- field and mapping steps -----------------------------------------------------------------------------------

	/** What a step shows: the draft when one is being edited, else what is kept. */
	answer(key: string): ModSetupAnswer {
		return this.drafts[key] ?? this.setup?.answers?.[key] ?? {};
	}

	/** Whether the step's answer is being edited (a kept answer shows as text with Change). */
	editing(step: AnswerStep): boolean {
		return !!this.drafts[step.key] || !answered(step, this.setup?.answers?.[step.key]);
	}

	edit(key: string): void {
		this.drafts = { ...this.drafts, [key]: { ...(this.setup?.answers?.[key] ?? {}) } };
	}

	cancel(key: string): void {
		const { [key]: _, ...rest } = this.drafts;
		this.drafts = rest;
	}

	/** A field's box, or a mapping row's target. */
	setAnswer(key: string, name: string, value: string): void {
		this.drafts = { ...this.drafts, [key]: { ...this.answer(key), [name]: value } };
	}

	rows(step: MappingStep): { from: string; to: string }[] {
		return mappingRows(step, this.answer(step.key));
	}

	/** Adds a row the step did not list (a status the workflow names its own way), to map next. */
	addRow(step: MappingStep): void {
		const from = this.newRow[step.key]?.trim();
		if (!from) return;
		const current = this.answer(step.key);
		if (!(from in current) && !step.from.options.includes(from)) this.drafts = { ...this.drafts, [step.key]: { ...current, [from]: "" } };
		this.newRow = { ...this.newRow, [step.key]: "" };
	}

	/** Whether the draft can be saved: every required box of a field; at least one mapped row of a mapping. */
	canSave(step: AnswerStep): boolean {
		const value = this.answer(step.key);
		if (step.type === "field") return step.inputs.every((i) => !i.required || !!value[i.name]?.trim());
		return Object.values(value).some((v) => !!v.trim());
	}

	async saveAnswer(step: AnswerStep): Promise<void> {
		const value = Object.fromEntries(Object.entries(this.answer(step.key)).filter(([, v]) => v.trim()));
		const next = await this.#act(`answer:${step.key}`, () => unwrap(api.PUT("/v1/workspaces/{ws}/mods/{mod}/setup/{key}", { params: { path: { ...this.#path, key: step.key }, query: this.#place }, body: { value } })), `${step.label} is saved.`);
		if (next) {
			this.setup = next;
			this.cancel(step.key);
		}
	}

	// --- webhook steps: waiting for the first event ----------------------------------------------------------------

	/** A webhook step's state, from its webhooks' last call (`lastAt`) and refusals. */
	hookWait(system: string): HookWait {
		const own = this.hooks.filter((h) => h.system === system);
		if (!own.length) return { state: "none" };
		const good = own.filter((h) => h.lastAt && !h.failCount).sort((a, b) => b.lastAt!.localeCompare(a.lastAt!))[0];
		if (good) return { state: "received", at: good.lastAt! };
		const refusing = own.find((h) => h.failCount);
		if (refusing) return { state: "refused", error: refusing.lastError ?? `${refusing.failCount} refused` };
		return { state: "waiting" };
	}

	/** Whether a webhook step of the setup waits for its first event (made, nothing received yet). */
	get waiting(): boolean {
		return (this.setup?.steps ?? []).some((s) => s.type === "webhook" && this.hookWait(s.system).state === "waiting");
	}

	async reloadHooks(): Promise<void> {
		try {
			this.hooks = (await unwrap(api.GET("/v1/workspaces/{ws}/mods/{mod}/webhooks", { params: { path: this.#path } }))).webhooks;
		} catch {
			// The next poll tries again; the step keeps saying it waits.
		}
	}

	/**
	 * Asks for the webhooks again every `HOOK_POLL_MS` while one waits for its first event, so the step turns from
	 * Waiting to Received when the service sends one. Returns the stop; the page's view calls it while it shows.
	 */
	watchHooks(every = HOOK_POLL_MS): () => void {
		const timer = setInterval(() => {
			if (this.waiting) void this.reloadHooks();
		}, every);
		return () => clearInterval(timer);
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
			if (this.reauth?.mine.includes(name)) await this.loadReauth();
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
