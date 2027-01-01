/**
 * The projects a `[scope]` page picks from, read once per org (Files and Apps). The shell keeps its own list for the
 * picker; a page reads its own so it works without the `[scope]` layout.
 */
import type { Project } from "@yard/shared/contract";
import { errorText } from "#lib/format/nav.ts";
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
		try {
			const projects = await this.read(org);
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
