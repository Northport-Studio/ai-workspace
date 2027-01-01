<script lang="ts">
	// A run's log (W43, W44): monospace lines, virtualised so a long log draws only the lines in view. It follows the
	// end while new lines arrive, until the person scrolls up. `total` above the lines kept says how many came before.
	import { untrack } from "svelte";

	interface Props {
		lines: string[];
		/** How many lines the run wrote; more than `lines` when only the tail is kept. */
		total?: number;
		/** Height of the panel, CSS. */
		height?: string;
		/** Keep the newest line in view while lines arrive. */
		follow?: boolean;
		label?: string;
		class?: string;
	}

	let { lines, total, height = "360px", follow = true, label = "Log", class: klass = "" }: Props = $props();

	const ROW = 18;
	const OVERSCAN = 20;
	let box = $state<HTMLDivElement | null>(null); // ui-state: the scrolling element, measured
	let top = $state(0); // ui-state: scroll position, for which lines to draw
	let view = $state(360); // ui-state: the panel's measured height
	let pinned = $state(true); // ui-state: following the end until the person scrolls up

	const first = $derived(Math.max(0, Math.floor(top / ROW) - OVERSCAN));
	const last = $derived(Math.min(lines.length, Math.ceil((top + view) / ROW) + OVERSCAN));
	const slice = $derived(lines.slice(first, last));
	const before = $derived(total && total > lines.length ? total - lines.length : 0);

	function onscroll() {
		if (!box) return;
		top = box.scrollTop;
		view = box.clientHeight;
		pinned = box.scrollTop + box.clientHeight >= box.scrollHeight - ROW * 2;
	}

	$effect(() => {
		void lines.length;
		if (!box || !follow) return;
		if (untrack(() => pinned)) {
			box.scrollTop = box.scrollHeight;
			untrack(onscroll);
		}
	});
</script>

<div class={["y-log", klass]}>
	{#if before}<div class="p-c3 y-before">{before.toLocaleString()} earlier lines not kept</div>{/if}
	<div bind:this={box} class="p-codeblock y-scroll" style:height {onscroll} role="log" aria-label={label} tabindex="0">
		{#if lines.length}
			<div style:height="{lines.length * ROW}px" style:position="relative">
				{#each slice as line, i (first + i)}
					<div class="y-line" style:top="{(first + i) * ROW}px"><span class="y-n p-num">{before + first + i + 1}</span>{line}</div>
				{/each}
			</div>
		{:else}
			<div class="p-c3">No log lines.</div>
		{/if}
	</div>
</div>

<style>
	.y-scroll {
		overflow: auto;
		padding: 6px 0;
		font-size: var(--text-sm);
	}
	.y-line {
		position: absolute;
		left: 0;
		right: 0;
		height: 18px;
		line-height: 18px;
		white-space: pre;
		padding: 0 10px;
	}
	.y-n {
		display: inline-block;
		min-width: 4ch;
		margin-right: 12px;
		text-align: right;
		color: var(--text-3);
		user-select: none;
	}
	.y-before {
		font-size: var(--text-sm);
		margin-bottom: 4px;
	}
</style>
