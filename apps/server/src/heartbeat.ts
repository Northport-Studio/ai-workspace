import { log } from "./log.ts";

export type HeartbeatOutcome = "success" | "fail";

/**
 * Tells a cron monitor how a run of an in-process job ended: `POST <url>` after a run that returned,
 * `POST <url>/fail` after one that threw. No URL means no request. It never throws and is not retried: a ping
 * that fails (network, timeout, an answer that is not 2xx) is one warning, without the URL, which holds the
 * monitor's token.
 */
export async function pingHeartbeat(url: string | null | undefined, outcome: HeartbeatOutcome, options: { fetch?: typeof fetch; timeoutMs?: number } = {}): Promise<void> {
	if (!url) return;
	try {
		const base = url.replace(/\/+$/, "");
		const res = await (options.fetch ?? fetch)(outcome === "fail" ? `${base}/fail` : base, { method: "POST", signal: AbortSignal.timeout(options.timeoutMs ?? 10_000) });
		if (!res.ok) log.warn("heartbeat_failed", { outcome, reason: `status ${res.status}` });
	} catch (err) {
		// Only the kind of error: its message can quote the address.
		const e = err as { name?: unknown; code?: unknown } | null;
		log.warn("heartbeat_failed", { outcome, reason: [e?.name, e?.code].filter((part) => typeof part === "string").join(" ") || "error" });
	}
}
