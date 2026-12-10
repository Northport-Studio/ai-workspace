/**
 * Publish a mod to GitHub (plan 04), the form behind the Publish page (`publish/PublishPage.svelte`): the repo and folder (a mod from GitHub
 * goes back where it came from), the version and changelog Yard suggests, the checks, and the publish. Made each time
 * the dialog opens, from the mod as it is then; a mod from GitHub is checked straight away.
 */
import type { ModPublishPlan, ModSummary } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

export type PublishableMod = Pick<ModSummary, "id" | "name" | "origin">;

export class PublishModState {
	repo = $state("");
	folder = $state("");
	/** Make the repo (private) first. */
	create = $state(false);
	/** A new repo is private (people need access to install) or public (anyone can). */
	private = $state(true);
	version = $state("");
	changelog = $state("");
	plan = $state.raw<ModPublishPlan | null>(null);
	busy = $state<"plan" | "publish" | null>(null);
	readonly workspaceId: string;
	readonly mod: PublishableMod;

	constructor(workspaceId: string, mod: PublishableMod) {
		this.workspaceId = workspaceId;
		this.mod = { id: mod.id, name: mod.name, origin: mod.origin };
		this.repo = mod.origin?.repo ?? "";
		this.folder = mod.origin?.path ?? `mods/${mod.id}`;
		if (mod.origin) void this.check();
	}

	get valid(): boolean {
		return /^[\w.-]+\/[\w.-]+$/.test(this.repo.trim());
	}

	/** Another repo: the checks run again for it. */
	setRepo(value: string): void {
		this.repo = value;
		this.plan = null;
	}

	#body() {
		const version = this.version.trim();
		const changelog = this.changelog.trim();
		return { repo: this.repo.trim(), path: this.folder.trim(), create: this.create, private: this.private, ...(version ? { version } : {}), ...(changelog ? { changelog } : {}) };
	}

	get #path() {
		return { ws: this.workspaceId, mod: this.mod.id };
	}

	async check(): Promise<void> {
		this.busy = "plan";
		try {
			const plan = await unwrap(api.POST("/v1/workspaces/{ws}/mods/{mod}/publish/plan", { params: { path: this.#path }, body: this.#body() }));
			this.plan = plan;
			this.version ||= plan.version;
			this.changelog ||= plan.changelog;
		} catch (err) {
			toasts.show((err as Error).message || "The checks did not run.", "error");
		} finally {
			this.busy = null;
		}
	}

	/** True when it is published (the dialog then closes). */
	async publish(): Promise<boolean> {
		this.busy = "publish";
		try {
			const out = await unwrap(api.POST("/v1/workspaces/{ws}/mods/{mod}/publish", { params: { path: this.#path }, body: this.#body() }));
			toasts.show(`Published ${out.tag}.`);
			return true;
		} catch (err) {
			toasts.show((err as Error).message || "Publishing did not work.", "error");
			return false;
		} finally {
			this.busy = null;
		}
	}
}
