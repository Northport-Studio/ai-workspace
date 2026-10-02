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
	}

	let { kind, label, note, onnote, onremove }: Props = $props();
</script>

<div class="flex flex-col gap-[5px] rounded-[8px] border border-line bg-surface-3 px-[9px] py-[8px] leading-[normal]">
	<div class="flex items-center gap-[6px] font-mono text-[11.5px]">
		<span class="flex-none text-accent-text">{kind}</span>
		<span class="min-w-0 flex-1 truncate" title={label}>{label}</span>
		<button type="button" aria-label="Remove highlight" class="flex-none border-none bg-transparent text-fg-4 hover:text-fg" onclick={() => onremove()}>×</button>
	</div>
	<input
		value={note}
		placeholder="+ note"
		aria-label="Note for {label}"
		class="rounded-[6px] border border-line bg-surface px-[7px] py-[5px] text-[12px] text-fg-2 outline-none focus:border-accent/70"
		oninput={(e) => onnote(e.currentTarget.value)}
	/>
</div>
