<script lang="ts" module>
	export type HighlightKind = "dir" | "file" | "lines";
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";
	import Tag from "../Tag.svelte";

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

	const KIND: Record<HighlightKind, string> = { dir: "Folder", file: "File", lines: "Lines" };
</script>

<div class="flex flex-col gap-1.5 rounded-(--r-3) border border-line bg-(--panel) px-2.5 py-2">
	<div class="flex items-center gap-2 font-mono text-(length:--text-sm)/(--lh)">
		<Tag class="font-sans">{KIND[kind]}</Tag>
		{#if onopen}
			<button type="button" class="min-h-6 min-w-0 flex-1 truncate border-none bg-transparent p-0 text-left font-mono text-(length:--text-sm)/(--lh) text-fg underline-offset-2 hover:underline" title={label} onclick={() => onopen()}>{label}</button>
		{:else}
			<span class="min-w-0 flex-1 truncate" title={label}>{label}</span>
		{/if}
		{#if !readonly}
			<button type="button" aria-label="Remove highlight" class="grid size-6 flex-none place-items-center rounded-(--r-2) border-none bg-transparent text-(--text-2) transition-colors duration-150 hover:bg-(--hover) hover:text-fg" onclick={() => onremove()}><Icon name="x" size={16} /></button>
		{/if}
	</div>
	<input
		value={note}
		placeholder={readonly ? "No note" : "Add a note"}
		aria-label="Note for {label}"
		{readonly}
		class="h-8 rounded-(--r-2) border border-line-strong bg-(--panel) px-2 text-(length:--text-sm)/(--lh) text-fg placeholder:text-(--text-2)"
		oninput={(e) => onnote(e.currentTarget.value)}
	/>
</div>
