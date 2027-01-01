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
		/** `card`: a step in the editor's list, picked with a click. `line`: one line of a run's result (inside a `role="list"`), with the result as words. `result`: a step of a run on its own row of a bordered list (inside a `role="list"`). */
		variant?: "card" | "line" | "result";
		/** `result`: data attributes on the row, for tests and capture. */
		data?: Record<string, string>;
	}

	let { number, method, target, summary, status, time, selected = false, onselect, variant = "card", data = {} }: Props = $props();

	/** Read requests in the accent of a link, writes in the text colour, a delete in the danger text: the method always also reads as its word. */
	const METHOD: Record<string, string> = { GET: "text-info-text", DELETE: "text-danger-text" };
</script>

{#if variant === "result"}
	<!-- One step of a run: its state as an icon, the method set apart from the path, and what it answered in words. On a phone the answer goes under the path. -->
	<div role="listitem" class="grid min-h-10 min-w-0 grid-cols-[24px_80px_minmax(0,1fr)_minmax(0,180px)] items-center gap-3 border-t border-line px-3 text-(length:--text-sm)/(--lh) first:border-t-0 max-sm:grid-cols-[24px_56px_minmax(0,1fr)] max-sm:py-2" data-step-row={number} {...data}>
		<Status label={status?.label ?? "Not run"} tone={status?.tone ?? "neutral"} variant="icon" />
		<span class="font-mono font-bold text-(--text-2)">{method}</span>
		<span class="min-w-0 truncate font-mono text-fg max-sm:whitespace-normal max-sm:[overflow-wrap:anywhere]" title={target}>{target}</span>
		<span class={cx("min-w-0 truncate max-sm:col-start-2 max-sm:col-end-[-1]", status?.tone === "danger" ? "font-medium text-danger-text" : "text-(--text-2)")} data-step-status={status?.tone ?? "neutral"}>{status?.label ?? "Not run"}{#if time}<span class="text-(--text-2)">, {time}</span>{/if}</span>
	</div>
{:else if variant === "line"}
	<div role="listitem" class="flex min-h-8 min-w-0 items-center gap-3 text-(length:--text-sm)/(--lh)" data-step-row={number}>
		<span class="w-4 flex-none text-(--text-2)">{number}</span>
		<span class="w-14 flex-none font-mono font-bold text-(--text-2)">{method}</span>
		<span class="min-w-0 flex-1 truncate font-mono text-fg" title="{method} {target}">{target}</span>
		{#if status}<span class="flex min-w-0 flex-none items-center gap-2" data-step-status={status.tone}>{#if time}<span class="text-(--text-2) max-sm:hidden">{time}</span>{/if}<Status label={status.label} tone={status.tone} variant="plain" class="max-w-[52vw] sm:max-w-[320px]" /></span>{/if}
	</div>
{:else}
<button
	type="button"
	class={cx(
		"flex w-full min-w-0 items-start gap-2.5 rounded-(--r-2) border p-2.5 text-left transition-colors duration-150",
		selected ? "border-line-strong bg-(--press)" : "border-line bg-(--panel) hover:bg-(--hover)",
	)}
	aria-current={selected ? "step" : undefined}
	data-step-row={number}
	onclick={() => onselect?.()}
>
	<span class="grid size-6 flex-none place-items-center rounded-full bg-(--hover) text-(length:--text-sm)/(--lh) text-(--text-2)" aria-hidden="true">{number}</span>
	<span class="flex min-w-0 flex-1 flex-col gap-0.5">
		<span class="flex min-w-0 items-baseline gap-2 font-mono text-(length:--text-sm)/(--lh)">
			<span class={cx("flex-none font-semibold", METHOD[method] ?? "text-fg")}>{method === "DELETE" ? "DEL" : method}</span>
			<span class="min-w-0 truncate text-fg" title={target}>{target}</span>
		</span>
		{#if summary}<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{summary}</span>{/if}
	</span>
	{#if status}
		<span class="flex flex-none items-center gap-1.5">
			{#if time}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{time}</span>{/if}
			<Status label={status.label} tone={status.tone} variant="icon" />
		</span>
	{/if}
</button>
{/if}
