import type { Runner, RunnersState, UpdateMode } from "#lib/state/runners.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { retriedText, type RunnerQueueState } from "./load.svelte.ts";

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
	if (!started) toasts.show(runners.error ?? "Could not update the computer", "error");
	else if ("pending" in started) toasts.show(`${runner.name} updates once nothing runs on it.`);
	else toasts.show(mode === "force" ? `${runner.name} is updating to ${started.to}. The stopped agent turns carry on once it is back.` : `${runner.name} is updating to ${started.to}. It goes offline for a moment.`);
}

/** "Cancel update" for a runner whose update waits for it to be idle. */
export async function cancelRunnerUpdate(runners: RunnersState, runner: Runner): Promise<void> {
	if (await runners.cancelUpdate(runner.id)) toasts.show(`${runner.name} no longer waits to update.`);
	else toasts.show(runners.error ?? "Could not cancel the update", "error");
}

/** "Restart" on the Runners page. Something running on the runner is stopped only once the person agreed; its agent turns carry on afterwards. */
export async function restartRunner(runners: RunnersState, runner: Runner): Promise<void> {
	runners.restartBusy = runner.id;
	try {
		const busy = await runners.busy(runner.id);
		const running = busy ? busy.work.length + busy.hidden : 0;
		if (running > 0 && !confirm(`${runner.name} is running ${running} ${running === 1 ? "job" : "jobs"}. Restarting stops ${running === 1 ? "it" : "them"}; agent turns carry on once the computer is back. Restart anyway?`)) return;
		if (await runners.restart(runner.id, running > 0)) toasts.show(`${runner.name} is restarting. It goes offline for a moment.`);
		else toasts.show(runners.error ?? "Could not restart the computer", "error");
	} finally {
		runners.restartBusy = null;
	}
}

/** "Retry all" on a runner's queue: says how many went back, or why none did. */
export async function retryQueue(queue: RunnerQueueState | null): Promise<void> {
	const result = await queue?.retryAll();
	if (result) toasts.show(retriedText(result));
	else if (queue?.error) toasts.show(queue.error, "error");
}
