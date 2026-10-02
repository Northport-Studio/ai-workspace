<script lang="ts" module>
	export interface CanvasTool {
		id: string;
		label: string;
		/** Emphasised button; defaults to the first tool. */
		primary?: boolean;
		disabled?: boolean;
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		tools: CanvasTool[];
		ontool: (id: string) => void;
		/** Positioning classes from the canvas (the design puts it bottom-left). */
		class?: string;
	}

	let { tools, ontool, class: klass = "" }: Props = $props();
</script>

<div
	role="toolbar"
	aria-label="Canvas tools"
	class={cx(
		"pointer-events-auto flex items-center gap-[4px] whitespace-nowrap rounded-[12px] border border-line-soft bg-surface-3 p-[5px] leading-[normal] shadow-toolbar",
		klass,
	)}
>
	{#each tools as tool, i (tool.id)}
		<button
			type="button"
			disabled={tool.disabled}
			class={cx(
				"rounded-[8px] border-none px-[11px] py-[8px] text-[12.5px] text-fg hover:bg-hover-4 disabled:opacity-45 disabled:hover:bg-transparent",
				(tool.primary ?? i === 0) ? "bg-hover-4" : "bg-transparent",
			)}
			onclick={() => ontool(tool.id)}
		>
			{tool.label}
		</button>
	{/each}
</div>
