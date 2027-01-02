/**
 * The projects a `[scope]` page picks from, read once per org (Files and Apps). The shell keeps its own list for the
 * picker; a page reads its own so it works without the `[scope]` layout.
 */
import type { Project } from "@yard/shared/contract";
import { errorText } from "#lib/format/nav.ts";
import { recall, remember } from "#lib/state/recall.ts";
import { filesApi } from "./client.ts";
import { projectOfScope } from "./scope.ts";

export class ScopeProjects {
	projects = $state.raw<Project[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	#seq = 0;

	constructor(
		private readonly orgId: () => string | undefined,
		private readonly read: (org: string) => Promise<Project[]> = filesApi.projects,
	) {}

	/** The project the scope names; null for `all`; undefined until read, or when no project has that key. */
	of(scope: string): Project | null | undefined {
		return projectOfScope(this.projects, scope);
	}

	async load(): Promise<void> {
		const org = this.orgId();
		if (!org) return;
		const seq = ++this.#seq;
		const key = this.read === filesApi.projects ? `scope-projects:${org}` : null;
		const before = key && !this.loaded ? recall<Project[]>(key) : undefined;
		if (before) [this.projects, this.loaded] = [before, true];
		try {
			const projects = await this.read(org);
			if (key) remember(key, projects);
			if (seq !== this.#seq) return;
			this.projects = projects;
			this.error = null;
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) this.loaded = true;
		}
	}
}
