/** The words for what a chat used: tokens, cost, a plan window and when it resets. */
/** What a conversation's turns used, summed. `costUsd` is null when the agent CLI reports no cost. */
export interface UsageTotals {
	inputTokens: number;
	outputTokens: number;
	cacheReadTokens: number;
	cacheWriteTokens: number;
	costUsd: number | null;
	turns: number;
}

/** One plan-limit window of the agent account: `five_hour`, `weekly`, `weekly_opus`, … `usedPercent` is 0–100. */
export interface UsageWindow {
	kind: string;
	usedPercent: number | null;
	resetsAt: string | null;
	status?: "allowed" | "warning" | "rejected";
}

/** "940", "12.4k", "1.2M". */
export function tokensText(n: number): string {
	if (n < 1000) return String(Math.round(n));
	if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0).replace(/\.0$/, "")}k`;
	return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
}

/** "$0.31", "<$0.01". */
export function costText(usd: number): string {
	return usd > 0 && usd < 0.01 ? "<$0.01" : `$${usd.toFixed(2)}`;
}

/** The short name of a window in the ring's label, and the long one in the popover. */
export function windowName(kind: string): { short: string; long: string } {
	if (kind === "five_hour") return { short: "5h", long: "5-hour window" };
	if (kind === "weekly") return { short: "wk", long: "Weekly" };
	const model = /^weekly_(.+)$/.exec(kind)?.[1];
	if (model) return { short: `wk ${model}`, long: `Weekly, ${model[0]!.toUpperCase()}${model.slice(1)}` };
	return { short: kind, long: (kind.charAt(0).toUpperCase() + kind.slice(1)).replace(/_/g, " ") };
}

/** "Resets in 2 h 10 min (14:30)"; past the time: "Reset at 14:30". `now` in ms. */
export function resetText(resetsAt: string, now: number): string {
	const at = new Date(resetsAt);
	const sameDay = at.toDateString() === new Date(now).toDateString();
	const clock = at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
	const when = sameDay ? clock : `${at.toLocaleDateString([], { weekday: "short" })} ${clock}`;
	const minutes = Math.round((at.getTime() - now) / 60_000);
	if (minutes <= 0) return `Reset at ${when}`;
	const days = Math.floor(minutes / 1440);
	const hours = Math.floor((minutes % 1440) / 60);
	const mins = minutes % 60;
	const left = days ? `${days} d ${hours} h` : hours ? `${hours} h ${mins} min` : `${mins} min`;
	return `Resets in ${left} (${when})`;
}

