/**
 * Yard for desktop: an app's log read from this computer's runner on its
 * loopback listener (local direct), with a `logs` ticket. The runner answers
 * with newline-delimited JSON: `{"lines":[…]}` per batch, the backlog first,
 * and `{}` as a heartbeat. Live lines also keep arriving on the realtime
 * channel; the drawer drops a line it has seen.
 *
 * When the app runs on another computer, the listener is off or the stream
 * cannot open, the caller reads the backlog from the API as before.
 */
import type { AppLogLine } from "@yard/shared/protocol";
import { inDesktop } from "#lib/desktop.ts";
import { localDirectTicket } from "#lib/realtime/direct.ts";

export interface LocalLogsOptions {
	workspaceId: string;
	containerId: string;
	app: { repo: string; name: string };
	onLines: (lines: AppLogLine[]) => void;
	/** Stops the stream (the drawer closed). */
	signal: AbortSignal;
}

/** Splits newline-delimited JSON as it arrives; a line cut between chunks waits for the rest. */
export function ndjsonLines(onValue: (value: unknown) => void): { push(text: string): void } {
	let pending = "";
	return {
		push(text) {
			pending += text;
			let at = pending.indexOf("\n");
			while (at >= 0) {
				const raw = pending.slice(0, at).trim();
				pending = pending.slice(at + 1);
				if (raw) {
					try {
						onValue(JSON.parse(raw));
					} catch {
						// Not JSON: skipped, the next line is read.
					}
				}
				at = pending.indexOf("\n");
			}
		},
	};
}

/**
 * Opens the app's log stream on this computer's runner. Resolves true once it is open (the backlog then comes through
 * `onLines`), false when the API should be asked instead. Reading goes on in the background until `signal` aborts.
 */
export async function streamLocalLogs(options: LocalLogsOptions, fetcher: typeof fetch = fetch): Promise<boolean> {
	if (!inDesktop() || options.signal.aborted) return false;
	const target = await localDirectTicket(options.workspaceId, { purpose: "logs", project: options.containerId, app: options.app });
	if (!target?.instanceId || options.signal.aborted) return false;
	let res: Response;
	try {
		res = await fetcher(`${target.url}/logs?instance=${encodeURIComponent(target.instanceId)}`, { headers: { authorization: `Yard-Ticket ${target.ticket}` }, signal: options.signal });
	} catch {
		return false;
	}
	if (!res.ok || !res.body) {
		void res.body?.cancel();
		return false;
	}
	const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
	const split = ndjsonLines((value) => {
		const lines = (value as { lines?: AppLogLine[] }).lines;
		if (Array.isArray(lines) && lines.length) options.onLines(lines);
	});
	void (async () => {
		try {
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				split.push(value);
			}
		} catch {
			// Aborted, or the runner went away: live lines still arrive on the realtime channel.
		}
	})();
	return true;
}
