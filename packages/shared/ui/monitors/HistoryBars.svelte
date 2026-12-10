<script lang="ts" module>
	/** One run or execution of a history strip, oldest first. */
	export interface HistoryBar {
		tone: "ok" | "warn" | "danger" | "info" | "neutral";
		/** What it was, in words, for its tooltip: "Passed, 212 ms, 2 min ago". */
		label: string;
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import { TONE_BG } from "../tone.ts";

	interface Props {
		bars: HistoryBar[];
		/** What the strip is, for assistive technology: "Last 30 runs". */
		label: string;
		/** Room for this many bars; fewer runs leave the start empty, so strips line up in a table. */
		slots?: number;
		/** Height of a bar in px (`bars` only). */
		height?: number;
		/**
		 * `bars`: equal bars in their status colour. `mini`: a row's ten last runs, a failure twice as tall as a pass.
		 * `strip`: a page's runs as buttons across the width, a failure marked by a dot, one of them picked.
		 */
		variant?: "bars" | "mini" | "strip";
		/** `strip`: the picked run's index. */
		selected?: number;
		/** `strip`: a run was picked. */
		onselect?: (index: number) => void;
		class?: string;
	}

	let { bars, label, slots = bars.length, height = 20, variant = "bars", selected, onselect, class: klass = "" }: Props = $props();

	/** A bar with no result is the faint line colour, under the muted dots' grey. */
	const TONE: Record<HistoryBar["tone"], string> = { ...TONE_BG, neutral: "bg-line-strong" };
	const shown = $derived(variant === "strip" ? bars : bars.slice(-Math.max(1, slots)));
	const empty = $derived(variant === "strip" ? 0 : Math.max(0, slots - shown.length));
	const counts = $derived.by(() => {
		const failed = shown.filter((b) => b.tone === "danger").length;
		const warned = shown.filter((b) => b.tone === "warn").length;
		return `${shown.length} ${shown.length === 1 ? "run" : "runs"}${failed ? `, ${failed} failed` : ""}${warned ? `, ${warned} inconclusive or late` : ""}`;
	});
	/** A pass is the light green of "Passing" so failures stand apart; it still reaches 3:1. */
	const light = (tone: HistoryBar["tone"]) => (tone === "ok" ? "opacity-80" : "");
	const picked = $derived(selected ?? shown.length - 1);

	let strip = $state<HTMLElement>();
	function move(event: KeyboardEvent) {
		const step = { ArrowLeft: -1, ArrowRight: 1, Home: -Infinity, End: Infinity }[event.key];
		if (step === undefined || !shown.length) return;
		event.preventDefault();
		const next = Math.min(shown.length - 1, Math.max(0, picked + step));
		onselect?.(next);
		strip?.querySelectorAll<HTMLButtonElement>("button")[next]?.focus();
	}
</script>

{#if variant === "strip"}
	<!-- The runs as one strip: arrow keys move between them, Enter or a click opens one. On a phone they wrap, nine to a row. -->
	<div bind:this={strip} class={cx("flex w-full items-end gap-1 max-sm:grid max-sm:grid-cols-9", klass)} role="group" aria-label="{label}: {shown.length ? counts : 'none yet'}" data-history-bars data-variant="strip">
		{#each shown as bar, i (i)}
			<button
				type="button"
				class={cx("grid h-6 min-w-6 flex-1 place-items-center border-none p-0 max-sm:h-8", TONE[bar.tone], light(bar.tone), i === picked && "outline outline-2 outline-offset-1 outline-fg")}
				aria-label={bar.label}
				aria-pressed={i === picked}
				tabindex={i === picked ? 0 : -1}
				data-tip={bar.label}
				data-bar={bar.tone}
				onclick={() => onselect?.(i)}
				onkeydown={move}
			>{#if bar.tone === "danger"}<span class="size-1.5 rounded-full bg-bg" aria-hidden="true"></span>{/if}</button>
		{/each}
	</div>
{:else if variant === "mini"}
	<span class={cx("inline-flex h-4 flex-none items-end gap-1", klass)} role="img" aria-label="{label}: {shown.length ? counts : 'none yet'}" data-history-bars data-variant="mini">
		{#each shown as bar, i (i)}
			<span class={cx("w-1", bar.tone === "danger" ? "h-4" : "h-2", TONE[bar.tone], light(bar.tone))} data-bar={bar.tone}></span>
		{/each}
	</span>
{:else}
	<!-- A run is a bar in its status colour; the words are in each bar's tooltip and in the strip's name. -->
	<span class={cx("inline-flex flex-none items-end gap-[2px]", klass)} role="img" aria-label="{label}: {shown.length ? counts : 'none yet'}" data-history-bars>
		{#each { length: empty } as _, i (i)}
			<span class="w-[5px] bg-surface-hover" style="height:{height}px" aria-hidden="true"></span>
		{/each}
		{#each shown as bar, i (i)}
			<span class={cx("w-[5px]", TONE[bar.tone])} style="height:{height}px" data-tip={bar.label} data-bar={bar.tone}></span>
		{/each}
	</span>
{/if}
