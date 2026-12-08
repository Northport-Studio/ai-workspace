import type { HubEvent } from "@yard/shared/realtime";
import { hub } from "./hub.ts";

/** While the socket is down, data that follows events is read this often instead; never while it is up. */
export const FALLBACK_POLL_MS = 60_000;

/**
 * Runs `load` at most once per `gapMs`: the first call after a quiet spell goes after `delayMs`, later ones wait for
 * the gap to pass, and calls in between fold into that one. Returns the trigger and the stop function.
 */
export function coalesce(load: () => void, delayMs = 250, gapMs = 0): { soon: () => void; stop: () => void } {
	let timer: ReturnType<typeof setTimeout> | null = null;
	let last = 0;
	return {
		soon() {
			if (timer) return;
			const wait = Math.max(delayMs, last + gapMs - Date.now());
			timer = setTimeout(() => {
				timer = null;
				last = Date.now();
				load();
			}, wait);
		},
		stop() {
			if (timer) clearTimeout(timer);
			timer = null;
		},
	};
}

export interface LiveOptions {
	/** Hub channels whose events say the data changed. */
	channels: string[];
	/** Whether the event means the data must be read again (one it can patch in place is handled here and answers false). */
	matches: (event: HubEvent) => boolean;
	load: () => void;
	/** Events in a row within this make one reading. */
	delayMs?: number;
	/** No two readings closer than this. */
	gapMs?: number;
}

/**
 * Keeps data fresh from socket events instead of a timer: read now, read again when a matching event comes and once
 * after every reconnect (events sent while it was down were not heard), and every minute only while the socket is
 * down. Returns the stop function.
 */
export function live(options: LiveOptions): () => void {
	// A socket still connecting acks late: what changed between the first reading and that ack is read again then.
	const wasOpen = hub.status === "open";
	hub.start();
	const reload = coalesce(options.load, options.delayMs, options.gapMs);
	options.load();
	const offs = options.channels.map((channel) => {
		let first = true;
		return hub.subscribe(channel, (event) => options.matches(event) && reload.soon(), {
			// Every (re)subscription but the first on an open socket: the reading above covers that one.
			onReady: () => {
				if (!first || !wasOpen) reload.soon();
				first = false;
			},
		});
	});
	const fallback = setInterval(() => {
		if (hub.status !== "open") options.load();
	}, FALLBACK_POLL_MS);
	return () => {
		for (const off of offs) off();
		clearInterval(fallback);
		reload.stop();
	};
}
