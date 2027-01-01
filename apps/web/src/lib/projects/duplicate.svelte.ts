/**
 * Duplicate project: the dialog's state (`DuplicateProjectDialog`). The copy gets the source's settings, parts, saved
 * views, repositories and grants (`POST /v1/projects/{project}/duplicate`); its open items only when "Copy open
 * items" is on. The key may be left empty: the API makes one from the name.
 */
import type { DuplicateProjectBody, DuplicateProjectResult } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { keyProblem, suggestedKey } from "#lib/project-new/new-project.ts";

export interface DuplicateSource {
	id: string;
	name: string;
	key: string | null;
}

export interface DuplicateClient {
	duplicate(project: string, body: DuplicateProjectBody): Promise<DuplicateProjectResult>;
}

export const duplicateApi: DuplicateClient = {
	duplicate: (project, body) => unwrap(api.POST("/v1/projects/{project}/duplicate", { params: { path: { project } }, body })),
};

/** What the copy takes over, as the dialog lists it. */
export const COPIED = ["Settings and parts", "Saved views", "Repositories (cloned again)", "Machines, agent accounts and secrets", "Members"] as const;

export class DuplicateProject {
	name = $state("");
	key = $state("");
	items = $state(false);
	busy = $state(false);
	error = $state<string | null>(null);
	/** The free key a `409 key_taken` named. */
	suggested = $state<string | null>(null);

	constructor(
		readonly source: DuplicateSource,
		private readonly client: DuplicateClient = duplicateApi,
	) {
		this.name = `${source.name} copy`;
	}

	get keyError(): string | null {
		return keyProblem(this.key, new Set(this.source.key ? [this.source.key] : []));
	}

	get canSubmit(): boolean {
		return !this.busy && !!this.name.trim() && !this.keyError;
	}

	setName(name: string): void {
		this.name = name;
	}

	setKey(key: string): void {
		this.key = key.trim().toUpperCase();
		this.suggested = null;
	}

	setItems(on: boolean): void {
		this.items = on;
	}

	useSuggested(): void {
		if (this.suggested) this.setKey(this.suggested);
	}

	/** Makes the copy; the result, or null with `error` set. */
	async submit(): Promise<DuplicateProjectResult | null> {
		if (!this.canSubmit) return null;
		this.busy = true;
		this.error = null;
		try {
			return await this.client.duplicate(this.source.id, { name: this.name.trim(), ...(this.key ? { key: this.key } : {}), items: this.items });
		} catch (err) {
			this.error = errorText(err);
			this.suggested = suggestedKey(this.error);
			return null;
		} finally {
			this.busy = false;
		}
	}
}
