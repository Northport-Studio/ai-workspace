<script lang="ts" module>
	export interface LogLine {
		seq: number;
		/** Milliseconds since the epoch. */
		t: number;
		/** `build`: fetching and building; `run`: the app itself; `system`: the runner's hosting. */
		stream: "build" | "run" | "system";
		text: string;
	}
</script>

<script lang="ts">
	import { tick } from "svelte";
	import { cx } from "../cx.ts";
	import Button from "../Button.svelte";
	import Spinner from "../Spinner.svelte";
	import Status from "../Status.svelte";

	interface Props {
		lines: LogLine[];
		/** The backlog is still being read. */
		loading?: boolean;
		/** New lines arrive as the app writes them. */
		live?: boolean;
		error?: string | null;
		/** Header text, e.g. the app's name. */
		title?: string;
		oncopy?: () => void;
		onclear?: () => void;
		onclose?: () => void;
		class?: string;
	}

	let { lines, loading = false, live = false, error = null, title, oncopy, onclear, onclose, class: klass = "" }: Props = $props();

	let scroller = $state<HTMLDivElement | null>(null);
	/** Following the end; scrolling up pauses it until the end is reached again. */
	let following = $state(true);

	const STREAM: Record<LogLine["stream"], string> = {
		build: "text-(--text-2)",
		run: "text-fg",
		system: "text-info-text",
	};

	const time = (t: number) => {
		const d = new Date(t);
		return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
	};

	function onscroll() {
		if (!scroller) return;
		following = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 24;
	}

	async function toEnd() {
		await tick();
		if (scroller) scroller.scrollTop = scroller.scrollHeight;
	}

	$effect(() => {
		void lines.length;
		if (following) void toEnd();
	});
</script>

<div class={cx("flex min-h-0 flex-col overflow-hidden bg-bg-subtle text-fg", klass)} data-log-view data-log-lines={lines.length}>
	<div class="flex flex-none flex-wrap items-center gap-[8px] border-b border-line px-[12px] py-[7px]">
		{#if title}<span class="min-w-0 truncate text-(length:--text-md)/(--lh) font-semibold">{title}</span>{/if}
		{#if live}<Status variant="plain" tone="ok" label="Live" />{/if}
		<span class="flex-1"></span>
		{#if !following && lines.length}
			<Button variant="ghost" size="sm" onclick={() => ((following = true), void toEnd())}>Jump to latest</Button>
		{/if}
		{#if oncopy}<Button variant="ghost" size="sm" disabled={!lines.length} onclick={() => oncopy()}>Copy</Button>{/if}
		{#if onclear}<Button variant="ghost" size="sm" disabled={!lines.length} onclick={() => onclear()}>Clear</Button>{/if}
		{#if onclose}<Button variant="ghost" size="sm" onclick={() => onclose()}>Close</Button>{/if}
	</div>
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div bind:this={scroller} {onscroll} class="min-h-0 flex-1 overflow-auto py-[6px] font-mono text-(length:--text-sm)/(--lh)" tabindex="0" role="log" aria-live="off" aria-label={title ? `Logs of ${title}` : "Logs"}>
		{#if error}
			<p class="m-0 px-[12px] py-[6px] text-danger-text">{error}</p>
		{/if}
		{#each lines as line (line.seq)}
			<div class={cx("flex gap-[10px] px-[12px] hover:bg-(--hover)", STREAM[line.stream])} data-stream={line.stream}>
				<span class="flex-none select-none text-(--text-2)">{time(line.t)}</span>
				<span class="min-w-0 whitespace-pre-wrap break-words">{line.text}</span>
			</div>
		{:else}
			{#if loading}
				<div class="flex items-center gap-[8px] px-[12px] py-[6px] text-(--text-2)"><Spinner size={14} />Reading the log…</div>
			{:else if !error}
				<p class="m-0 px-[12px] py-[6px] text-(--text-2)">No log lines yet.</p>
			{/if}
		{/each}
	</div>
</div>
