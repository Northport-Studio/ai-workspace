<script lang="ts">
	interface Props {
		/** A short sentence-case label above the title, e.g. `Canvas`. */
		eyebrow: string;
		title: string;
		body: string;
	}

	let { eyebrow, title, body }: Props = $props();
</script>

<div class="flex flex-col gap-[10px] rounded-panel border border-line bg-surface p-[22px]">
	<span class="text-small font-medium text-fg-muted">{eyebrow}</span>
	<span class="text-body font-semibold text-fg">{title}</span>
	<span class="text-body text-fg-muted">{body}</span>
</div>
