/**
 * One app's env as its config dialog shows it: every variable the app runs with, where each value comes from, and
 * what is missing. An edit is saved as a value of that app's own in the layer the dialog edits (the workspace's, or
 * a project's), one variable at a time; a secret's value goes up and never comes back.
 */
import type { AppResolvedEnv } from "@yard/shared/contract";
import type { AppEnvListDraft, AppEnvListVar } from "@yard/shared/ui";
import { errorText } from "#lib/format/nav.ts";

export interface AppEnvSource {
	load: () => Promise<AppResolvedEnv>;
	set: (name: string, value: string | null, secret: boolean) => Promise<AppResolvedEnv>;
	remove: (name: string) => Promise<AppResolvedEnv>;
}

const NAME = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;

export class AppEnvState {
	vars = $state.raw<AppEnvListVar[]>([]);
	loaded = $state(false);
	loading = $state(false);
	saving = $state(false);
	error = $state<string | null>(null);
	draft = $state.raw<AppEnvListDraft | null>(null);

	constructor(
		private readonly source: AppEnvSource,
		/** The layer edits are saved to. */
		readonly layer: "workspace" | "project" | "environment",
		/** Other apps of the repository, for "Link to app". */
		readonly siblings: string[],
		/** After a change: the list of apps counts what is missing again. */
		private readonly changed: () => void = () => {},
	) {}

	get issues(): number {
		return this.vars.filter((v) => v.status !== "ok").length;
	}

	async load(): Promise<void> {
		this.loading = true;
		this.error = null;
		try {
			this.vars = (await this.source.load()).vars;
			this.loaded = true;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loading = false;
		}
	}

	/** Starts editing a variable, or a new one. A value with links is edited as written; a secret starts empty. */
	edit(name: string | null): void {
		this.error = null;
		if (name === null) {
			this.draft = { name: "", value: "", secret: false, isNew: true };
			return;
		}
		const v = this.vars.find((entry) => entry.name === name);
		if (v) this.draft = { name, value: v.secret ? "" : (v.raw ?? v.value ?? ""), secret: v.secret, isNew: false };
	}

	patch(patch: Partial<AppEnvListDraft>): void {
		if (this.draft) this.draft = { ...this.draft, ...patch };
		this.error = null;
	}

	link(app: string): void {
		if (this.draft) this.draft = { ...this.draft, value: `${this.draft.value}{{app.${app}.url}}` };
	}

	cancel(): void {
		this.draft = null;
		this.error = null;
	}

	async save(): Promise<boolean> {
		const draft = this.draft;
		if (!draft) return false;
		if (!NAME.test(draft.name)) {
			this.error = "Names use letters, digits and _, and do not start with a digit.";
			return false;
		}
		if (draft.secret && !draft.value) {
			this.error = `Paste a value for ${draft.name}.`;
			return false;
		}
		return this.#run(() => this.source.set(draft.name, draft.value, draft.secret));
	}

	remove(name: string): Promise<boolean> {
		return this.#run(() => this.source.remove(name));
	}

	async #run(work: () => Promise<AppResolvedEnv>): Promise<boolean> {
		this.saving = true;
		this.error = null;
		try {
			this.vars = (await work()).vars;
			this.draft = null;
			this.changed();
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.saving = false;
		}
	}
}
