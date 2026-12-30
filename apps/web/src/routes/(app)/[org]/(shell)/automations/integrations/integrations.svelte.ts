/**
 * Automations → Integrations (A64): the organization's integrations that agents built, each a folder
 * `.yard/integrations/<name>/` in a project's home (manifest, script, tests). Building one sends an agent the prompt
 * in a chat of that project; the API records a version when the turn ends and runs the tests in the project's box.
 * This state lists them (polled while one is building or its tests are being written), builds new ones, asks for a
 * change and runs the tests again. Created by the page.
 *
 * The routes are new, so the generated client does not know them until codegen runs: answers are typed from
 * `@yard/shared/contract` and the calls go through the client untyped.
 */
import type { BuiltIntegration, BuiltIntegrationList } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { NAME, slugOf, type BuildDraft } from "./built.ts";

type Loose = {
	GET(path: string, init: { params: { path: Record<string, string> } }): Promise<never>;
	POST(path: string, init: { params: { path: Record<string, string> }; body?: unknown }): Promise<never>;
};
const loose = api as unknown as Loose;

const POLL_MS = 3000;

export class BuiltIntegrationsState {
	list = $state.raw<BuiltIntegration[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** The integration whose tests run or whose change is being sent. */
	busy = $state<string | null>(null);
	/** The Build integration form, while it is open. */
	draft = $state<BuildDraft | null>(null);
	/** Why the last build could not start. */
	draftError = $state<string | null>(null);
	submitting = $state(false);
	/** The integration a change is being asked for, and what is typed. */
	asking = $state<{ id: string; prompt: string } | null>(null);

	#timer: ReturnType<typeof setTimeout> | null = null;

	constructor(private readonly orgId: () => string | undefined) {}

	get pending(): boolean {
		return this.list.some((i) => i.buildState === "building" || i.tests.state === "writing");
	}

	get draftValid(): boolean {
		const d = this.draft;
		return !!d && !!d.project && NAME.test(d.name) && !!d.title.trim() && !!d.prompt.trim();
	}

	async load(): Promise<void> {
		const org = this.orgId();
		if (!org) return;
		try {
			const res = (await unwrap(loose.GET("/v1/orgs/{org}/built-integrations", { params: { path: { org } } }))) as BuiltIntegrationList;
			this.list = res.integrations;
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
		this.#schedule();
	}

	/** Loads now and again while something builds. Returns the stop function. */
	watch(): () => void {
		void this.load();
		return () => {
			if (this.#timer) clearTimeout(this.#timer);
			this.#timer = null;
		};
	}

	#schedule(): void {
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = this.pending ? setTimeout(() => void this.load(), POLL_MS) : null;
	}

	#replace(row: BuiltIntegration): void {
		const at = this.list.findIndex((i) => i.id === row.id);
		this.list = at < 0 ? [row, ...this.list] : this.list.map((i) => (i.id === row.id ? row : i));
		this.#schedule();
	}

	openDraft(project: string): void {
		this.draft = { project, name: "", title: "", prompt: "" };
		this.draftError = null;
	}

	/** Changes the form; the name follows the title until it is typed. */
	editDraft(patch: Partial<BuildDraft>): void {
		if (!this.draft) return;
		const next = { ...this.draft, ...patch };
		if (patch.title !== undefined && (this.draft.name === "" || this.draft.name === slugOf(this.draft.title))) next.name = slugOf(patch.title);
		this.draft = next;
	}

	closeDraft(): void {
		this.draft = null;
		this.draftError = null;
	}

	async submitDraft(): Promise<void> {
		const org = this.orgId();
		const d = this.draft;
		if (!org || !d || !this.draftValid) return;
		this.submitting = true;
		try {
			const row = (await unwrap(loose.POST("/v1/orgs/{org}/built-integrations", { params: { path: { org } }, body: { project: d.project, name: d.name, title: d.title.trim(), prompt: d.prompt.trim() } }))) as BuiltIntegration;
			this.#replace(row);
			this.draft = null;
			toasts.show(`An agent is building ${row.title}…`);
		} catch (err) {
			this.draftError = errorText(err);
		} finally {
			this.submitting = false;
		}
	}

	async runTests(id: string): Promise<void> {
		this.busy = id;
		try {
			const row = (await unwrap(loose.POST("/v1/built-integrations/{id}/test", { params: { path: { id } } }))) as BuiltIntegration;
			this.#replace(row);
		} catch (err) {
			toasts.show(errorText(err), "error");
		} finally {
			this.busy = null;
		}
	}

	openAsk(id: string): void {
		this.asking = { id, prompt: "" };
	}

	editAsk(prompt: string): void {
		if (this.asking) this.asking = { ...this.asking, prompt };
	}

	closeAsk(): void {
		this.asking = null;
	}

	async sendAsk(): Promise<void> {
		const ask = this.asking;
		if (!ask || !ask.prompt.trim()) return;
		this.busy = ask.id;
		try {
			const row = (await unwrap(loose.POST("/v1/built-integrations/{id}/build", { params: { path: { id: ask.id } }, body: { prompt: ask.prompt.trim() } }))) as BuiltIntegration;
			this.#replace(row);
			this.asking = null;
		} catch (err) {
			toasts.show(errorText(err), "error");
		} finally {
			this.busy = null;
		}
	}
}
