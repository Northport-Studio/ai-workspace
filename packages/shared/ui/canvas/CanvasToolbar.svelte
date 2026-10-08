<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	export interface CanvasTool {
		id: string;
		label: string;
		/** Emphasised button; defaults to the first tool. */
		primary?: boolean;
		disabled?: boolean;
		/** The tool opens a menu anchored to its button: true while that menu is open, false while it is closed. */
		expanded?: boolean;
		/** Drawn before the label; with `iconOnly` instead of it (the label is then the button's name). */
		icon?: IconName;
		iconOnly?: boolean;
		/** Tooltip, e.g. `Undo move (Ctrl Z)`. */
		title?: string;
		/** A hairline before this tool: it starts a group of its own (Organize, Undo / Redo). */
		divider?: boolean;
		/** A toggle: true while it is on (`aria-pressed`). */
		pressed?: boolean;
		/** Its keyboard shortcut as this machine writes it (`⇧A`, `Ctrl Z`): shown in the tooltip of a vertical toolbar. */
		keys?: string;
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		tools: CanvasTool[];
		ontool: (id: string) => void;
		/** Positioning classes from the canvas (the design puts it bottom-left). */
		class?: string;
		/** A column of icon buttons, each with a tooltip to its right naming it and its keys (the canvas's bottom-left corner). */
		vertical?: boolean;
	}

	let { tools, ontool, class: klass = "", vertical = false }: Props = $props();
</script>

<div
	role="toolbar"
	aria-label="Canvas tools"
	class={cx(
		"pointer-events-auto flex items-center gap-[4px] whitespace-nowrap rounded-panel border border-line bg-surface p-[5px] shadow-overlay",
		vertical && "flex-col",
		klass,
	)}
	aria-orientation={vertical ? "vertical" : undefined}
>
	{#each tools as tool, i (tool.id)}
		{#if tool.divider && i > 0}<span class={cx("flex-none bg-line", vertical ? "my-[2px] h-px w-[20px]" : "mx-[2px] h-[20px] w-px")} aria-hidden="true"></span>{/if}
		{#if vertical}
			<span class="group relative flex">
				<button
					type="button"
					disabled={tool.disabled}
					data-tool={tool.id}
					aria-label={tool.label}
					aria-keyshortcuts={tool.keys}
					aria-haspopup={tool.expanded === undefined ? undefined : "dialog"}
					aria-expanded={tool.expanded}
					aria-pressed={tool.pressed}
					class={cx(
						"flex h-[32px] w-[32px] items-center justify-center rounded-panel border-none text-fg hover:bg-surface-active disabled:opacity-45 disabled:hover:bg-transparent",
						(tool.primary ?? i === 0) || tool.expanded || tool.pressed ? "bg-surface-active" : "bg-transparent",
					)}
					onclick={() => ontool(tool.id)}
				>
					{#if tool.icon}<Icon name={tool.icon} size={15} class={cx("flex-none", tool.expanded || tool.pressed ? "text-fg" : "text-fg-muted")} />{:else}{tool.label.slice(0, 1)}{/if}
				</button>
				<!-- The tooltip: what the tool does and its keys, to the right of the column. Shown on hover and on keyboard focus, never while its menu is open. -->
				<span
					role="tooltip"
					class={cx(
						"pointer-events-none absolute left-[calc(100%+10px)] top-1/2 z-10 hidden -translate-y-1/2 items-center gap-[8px] rounded-control border border-line bg-surface px-[8px] py-[5px] text-small text-fg shadow-overlay",
						!tool.expanded && "group-hover:flex group-has-[:focus-visible]:flex",
					)}
					data-tool-tip={tool.id}
				>
					{tool.title ?? tool.label}
					{#if tool.keys}<kbd class="rounded-control border border-line px-[4px] py-[1px] font-mono text-small text-fg-muted">{tool.keys}</kbd>{/if}
				</span>
			</span>
		{:else}
		<button
			type="button"
			disabled={tool.disabled}
			data-tool={tool.id}
			title={tool.title}
			aria-label={tool.iconOnly ? tool.label : undefined}
			aria-haspopup={tool.expanded === undefined ? undefined : "dialog"}
			aria-expanded={tool.expanded}
			aria-pressed={tool.pressed}
			class={cx(
				"flex items-center gap-[5px] rounded-panel border-none py-[8px] text-small text-fg hover:bg-surface-active disabled:opacity-45 disabled:hover:bg-transparent",
				tool.iconOnly ? "px-[8px]" : "px-[11px]",
				(tool.primary ?? i === 0) || tool.expanded || tool.pressed ? "bg-surface-active" : "bg-transparent",
			)}
			onclick={() => ontool(tool.id)}
		>
			{#if tool.icon}<Icon name={tool.icon} size={14} class="flex-none text-fg-muted" />{/if}
			{#if !tool.iconOnly}{tool.label}{/if}
			{#if tool.expanded !== undefined}<span class={cx("text-small text-fg-muted transition-transform duration-100", tool.expanded && "rotate-180")} aria-hidden="true">▴</span>{/if}
		</button>
		{/if}
	{/each}
</div>
