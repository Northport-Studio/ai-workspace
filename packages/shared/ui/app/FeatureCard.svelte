<script lang="ts">
	interface Props {
		/** Numbered caps label, e.g. `01 · CANVAS`. */
		eyebrow: string;
		title: string;
		body: string;
	}

	let { eyebrow, title, body }: Props = $props();
</script>

<div class="flex flex-col gap-[10px] rounded-panel border border-line bg-surface p-[22px]">
	<span class="font-mono text-small font-semibold text-accent-text">{eyebrow}</span>
	<span class="text-body font-semibold text-fg">{title}</span>
	<span class="text-small text-fg-muted">{body}</span>
</div>
