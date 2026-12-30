/**
 * The periodic jobs of plan W's work and inbox (W4, W29), leader-elected like every scheduler job: the item queue
 * dispatcher (queued Start work entries start when their account, agent and "after" item allow), and the inbox minute
 * timer (time snoozes wake, scheduled replies whose time has come are sent).
 */
import type { AppDeps } from "../deps.ts";
import { tickInbox } from "./inbox/conditions.ts";
import { dispatchQueue } from "./items/work.ts";

export const QUEUE_DISPATCH_MS = 30_000;
export const INBOX_TICK_MS = 60_000;

export function startWorkTimers(deps: AppDeps): () => void {
	const stops = [
		deps.scheduler.every("item-queue-dispatch", QUEUE_DISPATCH_MS, () => dispatchQueue(deps)),
		deps.scheduler.every("inbox-conditions", INBOX_TICK_MS, () => tickInbox(deps)),
	];
	return () => {
		for (const stop of stops) stop();
	};
}
