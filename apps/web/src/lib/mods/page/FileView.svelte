<script lang="ts">
	/* A file of the mod with its line numbers, as the prototype's rules editor and mod.json view (read here). */
	interface Props {
		text: string;
		label: string;
	}
	let { text, label }: Props = $props();
	const lines = $derived(text.replace(/\n$/, "").split("\n"));
</script>

<div class="max-h-[70vh] overflow-auto rounded-(--r-2) bg-bg-subtle py-2 font-mono text-(length:--text-sm)/(--lh)" role="region" aria-label={label} data-mod-file={label}>
	{#each lines as line, i (i)}
		<div class="flex gap-3 whitespace-pre px-3"><span class="w-8 flex-none select-none text-right text-(--text-2)">{i + 1}</span><span>{line || " "}</span></div>
	{/each}
</div>
