/**
 * One layer of app env values (a workspace's or a project's), as the
 * EnvEditor edits it. Secret values never reach the browser: a secret that is
 * set comes back with `value: null`, and sending null back keeps it.
 */
import type { AppEnvEntry } from "@yard/shared/contract";
import { envProblem, type EnvRow } from "@yard/shared/ui";
import { errorText } from "#lib/format/nav.ts";
import type { EnvEntryInput } from "./client.ts";

export interface EnvSource {
	load: () => Promise<{ entries: AppEnvEntry[] }>;
	save: (entries: EnvEntryInput[]) => Promise<{ entries: AppEnvEntry[] }>;
}

const snapshot = (rows: EnvRow[]) => JSON.stringify(rows.map(({ name, value, secret, repo, app }) => [name, value, secret, repo, app]));

export class EnvLayer {
	entries = $state.raw<EnvRow[]>([]);
	loaded = $state(false);
	loading = $state(false);
	saving = $state(false);
	error = $state<string | null>(null);
	#saved = $state("[]");

	constructor(private readonly source: EnvSource) {}

	get dirty(): boolean {
		return snapshot(this.entries) !== this.#saved;
	}

	#take(entries: AppEnvEntry[]): void {
		this.entries = entries.map((entry) => ({ name: entry.name, value: entry.secret ? null : entry.value, secret: entry.secret, set: entry.set, repo: entry.repo, app: entry.app }));
		this.#saved = snapshot(this.entries);
	}

	async load(): Promise<void> {
		this.loading = true;
		this.error = null;
		try {
			this.#take((await this.source.load()).entries);
			this.loaded = true;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loading = false;
		}
	}

	/** Loads once; later calls do nothing. */
	ensure(): void {
		if (!this.loaded && !this.loading) void this.load();
	}

	change(entries: EnvRow[]): void {
		this.entries = entries;
		this.error = null;
	}

	async save(): Promise<boolean> {
		const problem = envProblem(this.entries);
		if (problem) {
			this.error = problem;
			return false;
		}
		this.saving = true;
		this.error = null;
		try {
			// A secret left empty keeps its stored value (or stays without one, "needs a value"); typing replaces it.
			const body = this.entries.map((row) => ({ name: row.name, repo: row.repo, app: row.app, secret: row.secret, value: row.secret && !row.value && (row.set || row.value === null) ? null : (row.value ?? "") }));
			this.#take((await this.source.save(body)).entries);
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.saving = false;
		}
	}
}
