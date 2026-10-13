import type { Runner, RunnersState } from "#lib/state/runners.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

/**
 * "Update" on the Runners page and "Update now" in a runner's settings. With something running on the runner the
 * confirmation opens first (`runners.confirmUpdate`, shown by `RunnerUpdateConfirm`); `force` is its "Stop and update".
 */
export async function updateRunner(runners: RunnersState, runner: Runner, force = false): Promise<void> {
	runners.updateBusy = runner.id;
	const started = force ? await runners.update(runner.id, true) : await runners.requestUpdate(runner.id);
	runners.updateBusy = null;
	// Something runs on it: the confirmation lists what stops.
	if (started === "confirm") return;
	if (started) toasts.show(force ? `${runner.name} is updating to ${started.to}. The stopped agent turns carry on once it is back.` : `${runner.name} is updating to ${started.to}. It goes offline for a moment.`);
	else toasts.show(runners.error ?? "Could not update the runner", "error");
}
