<script lang="ts">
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

<div class="flex items-center gap-[8px] border-t border-line px-[14px] py-[9px]">
	<span class="whitespace-nowrap font-mono text-small text-accent-text">{rangeLabel}</span>
	<input
		value={note}
		placeholder="Note (optional)"
		aria-label="Note"
		class="min-w-0 flex-1 rounded-control border border-line-strong bg-surface px-[9px] py-[7px] text-small text-fg outline-none placeholder:text-fg-muted focus:border-accent"
		oninput={(e) => onnote(e.currentTarget.value)}
		onkeydown={(e) => {
			if (e.key === "Enter") onadd();
		}}
	/>
	<button type="button" class="whitespace-nowrap rounded-control border-none bg-accent px-[11px] py-[7px] text-small font-semibold text-accent-contrast hover:brightness-110" onclick={() => onadd()}>
		{buttonLabel}
	</button>
</div>
