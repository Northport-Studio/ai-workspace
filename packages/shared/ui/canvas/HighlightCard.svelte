<script lang="ts" module>
	export type HighlightKind = "dir" | "file" | "lines";
</script>

<script lang="ts">
	interface Props {
		kind: HighlightKind;
		/** Path, with `:from–to` for line highlights. */
		label: string;
		note: string;
		onnote: (value: string) => void;
		onremove: () => void;
		/** Makes the label a button: show what the highlight points at. */
		onopen?: () => void;
		/** View-only: the note cannot be edited and there is no remove button. */
		readonly?: boolean;
	}

	let { kind, label, note, onnote, onremove, onopen, readonly = false }: Props = $props();
</script>

<div class="flex flex-col gap-[5px] rounded-[8px] border border-line bg-surface-3 px-[9px] py-[8px] leading-[normal]">
	<div class="flex items-center gap-[6px] font-mono text-[11.5px]">
		<span class="flex-none text-accent-text">{kind}</span>
		{#if onopen}
			<button type="button" class="min-w-0 flex-1 truncate border-none bg-transparent p-0 text-left font-mono text-[11.5px] text-fg hover:text-accent-text" title={label} onclick={() => onopen()}>{label}</button>
		{:else}
			<span class="min-w-0 flex-1 truncate" title={label}>{label}</span>
		{/if}
		{#if !readonly}
			<button type="button" aria-label="Remove highlight" class="flex-none border-none bg-transparent px-[6px] py-[1px] font-sans text-[13.33px] text-fg-4 hover:text-fg" onclick={() => onremove()}>×</button>
		{/if}
	</div>
	<input
		value={note}
		placeholder={readonly ? "No note" : "+ note"}
		aria-label="Note for {label}"
		{readonly}
		class="rounded-[6px] border border-line bg-surface px-[7px] py-[5px] text-[12px] text-fg-2 outline-none placeholder:text-fg-4 focus:border-accent/70"
		oninput={(e) => onnote(e.currentTarget.value)}
	/>
</div>
