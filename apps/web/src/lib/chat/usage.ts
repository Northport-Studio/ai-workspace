/**
 * What the rings and their popover say, from what the API reports of a chat: its context and the person's plan windows.
 * A number the API does not have is left out, so its ring is not drawn. Plain logic, tested on its own.
 */
import { costText, tokensText, type ComposerUsage } from "@yard/shared/ui";
import type { components } from "@yard/shared/client";

type ChatUsage = components["schemas"]["ChatUsage"];

export interface UsageOptions {
	/** The clock the reset times count down from, in ms. */
	now: number;
	/** What the agent of the plan is called. */
	agentName: (provider: string) => string;
	/** The model of the context line. */
	model?: string | null;
	account?: { label: string; email?: string | null } | null;
	oncompact?: () => void;
	onclear?: () => void;
}

/** "this 5 hours", "this week", and a window of one model of the plan by that model. */
export function periodName(kind: string): { period: string; short: string; model: string | null } {
	const model = /^weekly_(.+)$/.exec(kind)?.[1] ?? null;
	if (kind === "five_hour") return { period: "this 5 hours", short: "5h", model };
	if (kind === "weekly") return { period: "this week", short: "wk", model };
	if (model) return { period: "this week", short: `wk ${model}`, model: `${model[0]!.toUpperCase()}${model.slice(1)}` };
	return { period: kind.replace(/_/g, " "), short: kind, model };
}

/** "Resets in 2 h 10 min", "Reset at 14:30". */
export function resetsIn(resetsAt: string, now: number): string {
	const at = new Date(resetsAt);
	const minutes = Math.round((at.getTime() - now) / 60_000);
	if (minutes <= 0) return `Reset at ${at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
	const days = Math.floor(minutes / 1440);
	const hours = Math.floor((minutes % 1440) / 60);
	const mins = minutes % 60;
	return `Resets in ${days ? `${days} d ${hours} h` : hours ? `${hours} h ${mins} min` : `${mins} min`}`;
}

function observedText(at: string, now: number): string {
	const minutes = Math.max(0, Math.round((now - new Date(at).getTime()) / 60_000));
	return minutes < 1 ? "As of just now" : minutes < 60 ? `As of ${minutes} min ago` : minutes < 1440 ? `As of ${Math.round(minutes / 60)} h ago` : `As of ${Math.round(minutes / 1440)} d ago`;
}

export function usageView(usage: ChatUsage, options: UsageOptions): ComposerUsage {
	const context = usage.context && usage.context.window ? { label: "Context", value: Math.round((usage.context.tokens / usage.context.window) * 100), detail: `${tokensText(usage.context.tokens)} of ${tokensText(usage.context.window)}${options.model ? `, ${options.model}` : ""}` } : null;
	const limits = usage.limits;
	const windows = (limits?.windows ?? []).filter((window) => window.usedPercent !== null || window.status === "rejected");
	const percent = (window: (typeof windows)[number]) => (window.status === "rejected" && window.usedPercent === null ? 100 : Math.round(window.usedPercent ?? 0));
	const agent = limits ? options.agentName(limits.provider) : "";
	const subscriptions = windows.map((window) => {
		const name = periodName(window.kind);
		return { kind: window.kind, label: `${name.model ?? agent}, ${name.period}`, value: percent(window), detail: window.resetsAt ? resetsIn(window.resetsAt, options.now) : undefined };
	});
	const fullest = windows.length ? Math.max(...windows.map(percent)) : null;
	const level = windows.some((window) => window.status === "rejected") ? ("rejected" as const) : (fullest ?? 0) > 80 ? ("high" as const) : ("ok" as const);
	const t = usage.totals;
	const tokens = t.inputTokens + t.outputTokens + t.cacheReadTokens + t.cacheWriteTokens;
	return {
		context,
		plan: fullest === null ? null : { value: fullest, level, name: `AI usage: ${windows.map((window) => `${periodName(window.kind).short} ${percent(window)}%`).join(", ")}` },
		subscriptions,
		totals: t.turns > 0
			? [
					{ label: "Input", value: `${tokensText(t.inputTokens)} tokens` },
					{ label: "Output", value: `${tokensText(t.outputTokens)} tokens` },
					{ label: "Cache read", value: `${tokensText(t.cacheReadTokens)} tokens` },
					{ label: "Cache write", value: `${tokensText(t.cacheWriteTokens)} tokens` },
					{ label: "Total", value: `${tokensText(tokens)} tokens${t.costUsd !== null ? `, ${costText(t.costUsd)}` : ""}` },
				]
			: [],
		account: options.account ? [options.account.label, options.account.email].filter(Boolean).join(", ") : null,
		observed: limits?.observedAt ? observedText(limits.observedAt, options.now) : null,
		oncompact: options.oncompact,
		onclear: options.onclear,
	};
}
