<script lang="ts">
	import { cx } from "../cx.ts";
	import Status, { type StatusTone } from "../Status.svelte";

	interface Props {
		/** 1-based place in the flow. */
		number: number;
		method: string;
		/** The request's address, usually a path after `{{env.HOST}}`. */
		target: string;
		/** One quiet line: "2 assertions, captures token", "Cleanup, always runs". */
		summary?: string;
		/** The last result of this step, as a word with its tone. None before it ever ran. */
		status?: { label: string; tone: StatusTone } | null;
		/** How long it took, beside the status: "212 ms". */
		time?: string;
		selected?: boolean;
		onselect?: () => void;
	}

	let { number, method, target, summary, status, time, selected = false, onselect }: Props = $props();

	/** Read requests in the accent of a link, writes in the text colour, a delete in the danger text: the method always also reads as its word. */
	const METHOD: Record<string, string> = { GET: "text-info-text", DELETE: "text-danger-text" };
</script>

<button
	type="button"
	class={cx(
		"flex w-full min-w-0 items-start gap-2.5 rounded-control border p-2.5 text-left transition-colors duration-150",
		selected ? "border-line-strong bg-surface-active" : "border-line bg-surface hover:bg-surface-hover",
	)}
	aria-current={selected ? "step" : undefined}
	data-step-row={number}
	onclick={() => onselect?.()}
>
	<span class="grid size-6 flex-none place-items-center rounded-full bg-surface-hover text-small text-fg-muted" aria-hidden="true">{number}</span>
	<span class="flex min-w-0 flex-1 flex-col gap-0.5">
		<span class="flex min-w-0 items-baseline gap-2 font-mono text-small">
			<span class={cx("flex-none font-semibold", METHOD[method] ?? "text-fg")}>{method === "DELETE" ? "DEL" : method}</span>
			<span class="min-w-0 truncate text-fg" title={target}>{target}</span>
		</span>
		{#if summary}<span class="truncate text-small text-fg-muted">{summary}</span>{/if}
	</span>
	{#if status}
		<span class="flex flex-none items-center gap-1.5">
			{#if time}<span class="text-small text-fg-muted">{time}</span>{/if}
			<Status label={status.label} tone={status.tone} variant="icon" />
		</span>
	{/if}
</button>
