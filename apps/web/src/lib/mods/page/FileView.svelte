<script lang="ts">
	/*
	 * A file of the mod with its line numbers, read only (rules, settings, mod.json). Pane has no read-only code
	 * editor in shared UI yet, so this is a plain block of lines in Pane's diff line style.
	 */
	interface Props {
		text: string;
		label: string;
	}
	let { text, label }: Props = $props();
	const lines = $derived(text.replace(/\n$/, "").split("\n"));
</script>

<div class="file-view p-mono" role="region" aria-label={label} data-mod-file={label}>
	{#each lines as line, i (i)}
		<div class="file-line"><span class="file-ln">{i + 1}</span><span class="file-tx">{line || " "}</span></div>
	{/each}
</div>

<style>
	.file-view {
		max-height: 70vh;
		overflow: auto;
		padding: var(--s2) 0;
		border-radius: var(--r-2);
		background: var(--panel);
		box-shadow: inset 0 0 0 1px var(--line);
		font-size: var(--text-sm);
		line-height: 20px;
	}
	.file-line {
		display: flex;
		gap: var(--s3);
		padding: 0 var(--s3);
		white-space: pre;
	}
	.file-ln {
		flex: none;
		width: 2rem;
		text-align: right;
		color: var(--text-3);
		user-select: none;
		font-variant-numeric: tabular-nums;
	}
</style>
