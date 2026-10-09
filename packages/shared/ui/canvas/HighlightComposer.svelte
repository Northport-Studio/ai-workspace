<script lang="ts">
	import Button from "../Button.svelte";

	interface Props {
		/** `BulkActionBar.tsx:2–4`, or `No lines selected`. */
		rangeLabel: string;
		note: string;
		/** `Highlight lines` with a range, `Highlight file` without. */
		buttonLabel: string;
		onnote: (value: string) => void;
		onadd: () => void;
	}

	let { rangeLabel, note, buttonLabel, onnote, onadd }: Props = $props();
</script>

<div class="flex items-center gap-2 border-t border-line px-[14px] py-2">
	<span class="whitespace-nowrap font-mono text-small text-fg">{rangeLabel}</span>
	<input
		value={note}
		placeholder="Note (optional)"
		aria-label="Note"
		class="h-9 min-w-0 flex-1 rounded-control border border-line-strong bg-surface px-2.5 text-body text-fg placeholder:text-fg-muted"
		oninput={(e) => onnote(e.currentTarget.value)}
		onkeydown={(e) => {
			if (e.key === "Enter") onadd();
		}}
	/>
	<Button variant="primary" onclick={() => onadd()}>{buttonLabel}</Button>
</div>
