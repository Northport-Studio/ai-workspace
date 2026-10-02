<script lang="ts">
	interface Props {
		/** Numbered caps label, e.g. `01 · CANVAS`. */
		eyebrow: string;
		title: string;
		body: string;
	}

	let { eyebrow, title, body }: Props = $props();
</script>

<div class="flex flex-col gap-[10px] rounded-[14px] border border-line bg-surface-2 p-[22px]">
	<span class="font-mono text-[12px] font-semibold text-accent-text">{eyebrow}</span>
	<span class="text-[17px] font-semibold text-fg">{title}</span>
	<span class="text-[13.5px] leading-[1.55] text-fg-3">{body}</span>
</div>
