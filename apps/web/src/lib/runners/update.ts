import type { Runner, RunnersState, UpdateMode } from "#lib/state/runners.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

/**
 * "Update" on the Runners page and "Update now" in a runner's settings. With something running on the runner the
 * confirmation opens first (`runners.confirmUpdate`, shown by `RunnerUpdateConfirm`); `idle` is its "Update when idle",
 * `force` its "Stop and update".
 */
export async function updateRunner(runners: RunnersState, runner: Runner, mode: UpdateMode = "now"): Promise<void> {
	runners.updateBusy = runner.id;
	runners.updateMode = mode === "now" ? null : mode;
	const started = mode === "now" ? await runners.requestUpdate(runner.id) : await runners.update(runner.id, mode);
	runners.updateBusy = null;
	runners.updateMode = null;
	// Something runs on it: the confirmation lists it and asks whether to wait or stop it.
	if (started === "confirm") return;
	if (!started) toasts.show(runners.error ?? "Could not update the runner", "error");
	else if ("pending" in started) toasts.show(`${runner.name} updates once nothing runs on it.`);
	else toasts.show(mode === "force" ? `${runner.name} is updating to ${started.to}. The stopped agent turns carry on once it is back.` : `${runner.name} is updating to ${started.to}. It goes offline for a moment.`);
}

/** "Cancel update" for a runner whose update waits for it to be idle. */
export async function cancelRunnerUpdate(runners: RunnersState, runner: Runner): Promise<void> {
	if (await runners.cancelUpdate(runner.id)) toasts.show(`${runner.name} no longer waits to update.`);
	else toasts.show(runners.error ?? "Could not cancel the update", "error");
}
