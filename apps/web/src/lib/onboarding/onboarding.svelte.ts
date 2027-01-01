import { auth } from "#lib/state/auth.svelte.ts";
import type { FirstProjectStart } from "./first-project.ts";

/**
 * The two steps a new account is shown once, before the app: how Yard looks (kept in this browser, applied as it is
 * chosen) and where to start: a new organization (`/setup`: its name and first project, this computer, an agent), or
 * the place the person was going. What agents read by default stays as it is; Account settings → Agent context
 * changes it. "Skip setup" and "Finish setup" both mark the account as done (`POST /v1/auth/me/onboarding`), so the
 * steps are not shown again in any browser.
 */
export class Onboarding {
	step = $state<1 | 2>(1);
	/** The second step: set up a new organization and its first project, or go where the person was going. */
	start = $state<FirstProjectStart>("setup");
	/** Which button is waiting for the account, so only that one spins. */
	pending = $state<"skip" | "finish" | null>(null);
	error = $state<string | null>(null);

	/** Leaves the steps. True when the account took it. */
	async skip(): Promise<boolean> {
		if (this.pending) return false;
		this.pending = "skip";
		return this.#done();
	}

	/** Leaves the steps for the start chosen. True when the account took it. */
	async finish(): Promise<boolean> {
		if (this.pending) return false;
		this.pending = "finish";
		return this.#done();
	}

	async #done(): Promise<boolean> {
		this.error = null;
		const ok = await auth.finishOnboarding();
		this.pending = null;
		if (!ok) this.error = auth.error ?? "Setup could not be finished. Try again.";
		return ok;
	}
}
