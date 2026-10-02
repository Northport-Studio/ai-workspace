<script lang="ts" module>
	export interface CanvasTool {
		id: string;
		label: string;
		/** Emphasised button; defaults to the first tool. */
		primary?: boolean;
		disabled?: boolean;
		/** The tool opens a menu anchored to its button: true while that menu is open, false while it is closed. */
		expanded?: boolean;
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
			data-tool={tool.id}
			aria-haspopup={tool.expanded === undefined ? undefined : "dialog"}
			aria-expanded={tool.expanded}
			class={cx(
				"flex items-center gap-[5px] rounded-[8px] border-none px-[11px] py-[8px] text-[12.5px] text-fg hover:bg-hover-4 disabled:opacity-45 disabled:hover:bg-transparent",
				(tool.primary ?? i === 0) || tool.expanded ? "bg-hover-4" : "bg-transparent",
			)}
			onclick={() => ontool(tool.id)}
		>
			{tool.label}
			{#if tool.expanded !== undefined}<span class={cx("text-[9px] text-fg-4 transition-transform duration-100", tool.expanded && "rotate-180")} aria-hidden="true">▴</span>{/if}
		</button>
	{/each}
</div>
