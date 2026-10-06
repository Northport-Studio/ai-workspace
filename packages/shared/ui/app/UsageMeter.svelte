<script lang="ts" module>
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

	/** The short name of a window in the pill, and the long one in the popover. */
	export function windowName(kind: string): { short: string; long: string } {
		if (kind === "five_hour") return { short: "5h", long: "5-hour window" };
		if (kind === "weekly") return { short: "wk", long: "Weekly" };
		const model = /^weekly_(.+)$/.exec(kind)?.[1];
		if (model) return { short: `wk ${model}`, long: `Weekly · ${model[0]!.toUpperCase()}${model.slice(1)}` };
		return { short: kind, long: kind.replace(/_/g, " ") };
	}

	/** "resets in 2 h 10 min (14:30)"; past the time: "reset at 14:30". `now` in ms. */
	export function resetText(resetsAt: string, now: number): string {
		const at = new Date(resetsAt);
		const sameDay = at.toDateString() === new Date(now).toDateString();
		const clock = at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
		const when = sameDay ? clock : `${at.toLocaleDateString([], { weekday: "short" })} ${clock}`;
		const minutes = Math.round((at.getTime() - now) / 60_000);
		if (minutes <= 0) return `reset at ${when}`;
		const days = Math.floor(minutes / 1440);
		const hours = Math.floor((minutes % 1440) / 60);
		const mins = minutes % 60;
		const left = days ? `${days} d ${hours} h` : hours ? `${hours} h ${mins} min` : `${mins} min`;
		return `resets in ${left} (${when})`;
	}

	/** "as of 3 min ago". */
	function ageText(at: string, now: number): string {
		const minutes = Math.max(0, Math.round((now - new Date(at).getTime()) / 60_000));
		return minutes < 1 ? "as of just now" : minutes < 60 ? `as of ${minutes} min ago` : minutes < 1440 ? `as of ${Math.round(minutes / 60)} h ago` : `as of ${Math.round(minutes / 1440)} d ago`;
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import Popover from "../controls/Popover.svelte";
	import Meter from "../settings/Meter.svelte";

	interface Props {
		/** The conversation's usage; null or no turns, and no windows: nothing is shown. */
		totals: UsageTotals | null;
		/** The agent account's plan-limit windows, when it reports them (a Claude subscription). Empty: tokens and cost only. */
		windows?: UsageWindow[];
		/** When the CLI last reported the windows (they are only seen during turns). */
		observedAt?: string | null;
		/** The clock the reset times count down from, in ms. */
		now: number;
		/** The popover with the details is open. */
		open: boolean;
		ontoggle: (open: boolean) => void;
	}

	let { totals, windows = [], observedAt = null, now, open, ontoggle }: Props = $props();

	let anchor = $state<HTMLButtonElement | null>(null);

	const shown = $derived(windows.filter((w) => w.usedPercent !== null || w.status === "rejected"));
	const tokens = $derived(totals ? totals.inputTokens + totals.outputTokens + totals.cacheReadTokens + totals.cacheWriteTokens : 0);
	const hidden = $derived(!shown.length && (!totals || totals.turns === 0));
	/** Red once a window is used up, accent above 80%. */
	const level = $derived(shown.some((w) => w.status === "rejected") ? "rejected" : shown.some((w) => (w.usedPercent ?? 0) > 80) ? "high" : "ok");
	const percent = (w: UsageWindow) => (w.status === "rejected" && w.usedPercent === null ? "100%" : `${Math.round(w.usedPercent ?? 0)}%`);
	const usageText = $derived(totals && totals.turns > 0 ? [`${tokensText(tokens)} tokens`, totals.costUsd !== null ? costText(totals.costUsd) : null].filter(Boolean).join(" · ") : "");
	const fullText = $derived([usageText, ...shown.map((w) => `${windowName(w.kind).short} ${percent(w)}`)].filter(Boolean).join(" · "));
	/** The pill is narrow: the windows when there are some (what runs out), else tokens and cost. */
	const pillText = $derived(shown.length ? shown.map((w) => `${windowName(w.kind).short} ${percent(w)}`).join(" · ") : [totals ? `${tokensText(tokens)} tok` : null, totals?.costUsd != null ? costText(totals.costUsd) : null].filter(Boolean).join(" · "));
	const KINDS: { key: keyof UsageTotals; label: string }[] = [
		{ key: "inputTokens", label: "Input" },
		{ key: "outputTokens", label: "Output" },
		{ key: "cacheReadTokens", label: "Cache read" },
		{ key: "cacheWriteTokens", label: "Cache write" },
	];
</script>

{#if !hidden}
	<button
		bind:this={anchor}
		type="button"
		class={cx(
			"flex min-w-0 flex-none cursor-pointer items-center gap-[5px] whitespace-nowrap rounded-[5px] border px-[7px] py-[2px] font-mono text-[10.5px] tabular-nums transition-colors duration-100",
			level === "rejected" ? "border-red-tint/40 bg-red-tint/10 text-red-text" : level === "high" ? "border-accent/40 bg-accent/10 text-accent-text" : "border-line-soft bg-transparent text-fg-3 hover:bg-hover hover:text-fg",
		)}
		aria-label={`AI usage: ${fullText}`}
		aria-expanded={open}
		title={fullText}
		data-usage-meter={level}
		onclick={() => ontoggle(!open)}
	>
		<span class={cx("size-[6px] flex-none rounded-full", level === "rejected" ? "bg-red-solid" : level === "high" ? "bg-accent" : "bg-fg-7")} aria-hidden="true"></span>
		<span class="truncate">{pillText}</span>
	</button>
{/if}

{#if open && !hidden}
	<Popover {anchor} placement="bottom-end" width={264} label="AI usage" onclose={() => ontoggle(false)}>
		<div class="flex flex-col gap-[10px] font-mono text-[11px] text-fg-3" data-usage-details>
			{#if shown.length}
				<div class="flex flex-col gap-[8px]" data-usage-limits>
					<div class="flex items-baseline justify-between gap-[8px] font-sans text-[11.5px]">
						<span class="font-semibold text-fg">Plan limits</span>
						{#if observedAt}<span class="text-[10.5px] text-fg-5">{ageText(observedAt, now)}</span>{/if}
					</div>
					{#each shown as w (w.kind)}
						<div class="flex flex-col gap-[3px]" data-usage-window={w.kind} data-usage-status={w.status}>
							<div class="flex items-baseline justify-between gap-[8px]">
								<span class="text-fg-2">{windowName(w.kind).long}</span>
								<span class={cx("tabular-nums", w.status === "rejected" ? "text-red-text" : (w.usedPercent ?? 0) > 80 ? "text-accent-text" : "text-fg-3")}>{w.status === "rejected" ? "limit reached" : `${percent(w)} used`}</span>
							</div>
							<Meter label={windowName(w.kind).long} value={w.status === "rejected" && w.usedPercent === null ? 1 : (w.usedPercent ?? 0) / 100} />
							{#if w.resetsAt}<span class="text-[10.5px] text-fg-5">{resetText(w.resetsAt, now)}</span>{/if}
						</div>
					{/each}
				</div>
			{/if}
			{#if totals && totals.turns > 0}
				<div class={cx("flex flex-col gap-[5px]", shown.length > 0 && "border-t border-line-dim pt-[9px]")} data-usage-totals>
					<div class="flex items-baseline justify-between gap-[8px] font-sans text-[11.5px]">
						<span class="font-semibold text-fg">This conversation</span>
						<span class="text-[10.5px] text-fg-5">{totals.turns} {totals.turns === 1 ? "turn" : "turns"}</span>
					</div>
					{#each KINDS as kind (kind.key)}
						{#if (totals[kind.key] as number) > 0}
							<div class="flex justify-between gap-[8px]"><span class="text-fg-4">{kind.label}</span><span class="tabular-nums">{tokensText(totals[kind.key] as number)}</span></div>
						{/if}
					{/each}
					<div class="flex justify-between gap-[8px] text-fg-2"><span>Total</span><span class="tabular-nums">{tokensText(tokens)} tokens</span></div>
					{#if totals.costUsd !== null}
						<div class="flex justify-between gap-[8px] text-fg-2" data-usage-cost><span>Cost</span><span class="tabular-nums">{costText(totals.costUsd)}</span></div>
					{/if}
				</div>
			{/if}
			{#if !shown.length}
				<p class="m-0 font-sans text-[11.5px] leading-[1.45] text-fg-5">This agent account reports no plan limits.</p>
			{/if}
		</div>
	</Popover>
{/if}
