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

<div class="flex items-center gap-[8px] border-t border-line-faint px-[14px] py-[9px] leading-[normal]">
	<span class="whitespace-nowrap font-mono text-[11.5px] text-accent-text">{rangeLabel}</span>
	<input
		value={note}
		placeholder="Note (optional)"
		aria-label="Note"
		class="min-w-0 flex-1 rounded-[7px] border border-line-2 bg-surface-3 px-[9px] py-[7px] text-[12.5px] text-fg outline-none placeholder:text-fg-4 focus:border-accent/70"
		oninput={(e) => onnote(e.currentTarget.value)}
		onkeydown={(e) => {
			if (e.key === "Enter") onadd();
		}}
	/>
	<button type="button" class="whitespace-nowrap rounded-[7px] border-none bg-accent px-[11px] py-[7px] text-[12px] font-semibold text-white hover:brightness-110" onclick={() => onadd()}>
		{buttonLabel}
	</button>
</div>
