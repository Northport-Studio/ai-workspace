import { auth } from "#lib/state/auth.svelte.ts";
import { CONTEXT_DEFAULTS, contextDefaults, type ProjectDefault, type WorkspaceDefault } from "#lib/format/default-context.ts";
import { preferences } from "#lib/state/preferences.svelte.ts";
import type { FirstProjectStart } from "./first-project.ts";

/**
 * The three steps a new account is shown once, before the app: how Yard looks (kept in this browser, applied as it
 * is chosen), what the agent reads when nothing is selected (kept on the account, saved by "Finish setup"), and where
 * the first project starts: a new organization through the setup wizard, or the place the person was going.
 * "Skip setup" on either step and "Finish setup" both mark the account as done (`POST /v1/auth/me/onboarding`),
 * so the steps are not shown again in any browser.
 */
export class Onboarding {
	step = $state<1 | 2 | 3>(1);
	/** The third step: set up a new organization and its first project, or go where the person was going. */
	start = $state<FirstProjectStart>("setup");
	workspace = $state<WorkspaceDefault>(CONTEXT_DEFAULTS.workspace);
	project = $state<ProjectDefault>(CONTEXT_DEFAULTS.project);
	/** Which button is waiting for the account, so only that one spins. */
	pending = $state<"skip" | "finish" | null>(null);
	error = $state<string | null>(null);

	/** Starts from what the account has, for someone who set it in another browser before finishing here. */
	async load(): Promise<void> {
		await preferences.load();
		const chosen = contextDefaults(preferences.value);
		this.workspace = chosen.workspace;
		this.project = chosen.project;
	}

	/** Leaves the steps without saving the second one's choices. True when the account took it. */
	async skip(): Promise<boolean> {
		if (this.pending) return false;
		this.pending = "skip";
		return this.#done();
	}

	/** Saves what the agent reads when nothing is selected, then leaves the steps. True when the account took both. */
	async finish(): Promise<boolean> {
		if (this.pending) return false;
		this.pending = "finish";
		this.error = null;
		preferences.update({ context: { workspace: this.workspace, project: this.project } });
		if (await preferences.flush()) return this.#done();
		this.pending = null;
		this.error = "Your choice could not be saved. Check your connection and try again.";
		return false;
	}

	async #done(): Promise<boolean> {
		this.error = null;
		const ok = await auth.finishOnboarding();
		this.pending = null;
		if (!ok) this.error = auth.error ?? "Setup could not be finished. Try again.";
		return ok;
	}
}
