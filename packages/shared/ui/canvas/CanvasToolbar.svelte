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
		/** Its keyboard shortcut as this machine writes it (`⇧A`, `Ctrl Z`): shown in its tooltip, after what it does. */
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
		/** 44px buttons (a phone). */
		large?: boolean;
	}

	let { tools, ontool, class: klass = "", vertical = false, large = false }: Props = $props();
</script>

<div
	role="toolbar"
	aria-label="Canvas tools"
	class={cx(
		"pointer-events-auto flex items-center gap-1 whitespace-nowrap rounded-panel border border-line bg-surface p-1",
		vertical && "flex-col",
		klass,
	)}
	aria-orientation={vertical ? "vertical" : undefined}
>
	{#each tools as tool, i (tool.id)}
		{#if tool.divider && i > 0}<span class={cx("flex-none bg-line", vertical ? "my-0.5 h-px w-5" : "mx-0.5 h-5 w-px")} aria-hidden="true"></span>{/if}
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
						"flex h-8 w-8 items-center justify-center rounded-control border-none text-fg transition-colors duration-150 hover:bg-surface-hover disabled:opacity-50 disabled:hover:bg-transparent",
						(tool.primary ?? i === 0) || tool.expanded || tool.pressed ? "bg-surface-active" : "bg-transparent",
					)}
					onclick={() => ontool(tool.id)}
				>
					{#if tool.icon}<Icon name={tool.icon} size={16} class={cx("flex-none", tool.expanded || tool.pressed ? "text-fg" : "text-fg-muted")} />{:else}{tool.label.slice(0, 1)}{/if}
				</button>
				<!-- The tooltip: what the tool does and its keys, to the right of the column. Shown on hover and on keyboard focus, never while its menu is open. -->
				<span
					role="tooltip"
					class={cx(
						"pointer-events-none absolute left-[calc(100%+10px)] top-1/2 z-10 hidden -translate-y-1/2 items-center gap-2 rounded-control border border-line bg-surface px-2 py-1 text-small text-fg shadow-overlay",
						!tool.expanded && "group-hover:flex group-has-[:focus-visible]:flex",
					)}
					data-tool-tip={tool.id}
				>
					{tool.title ?? tool.label}
					{#if tool.keys}<kbd class="rounded-control border border-line px-1 font-mono text-small text-fg-muted">{tool.keys}</kbd>{/if}
				</span>
			</span>
		{:else}
		<button
			type="button"
			disabled={tool.disabled}
			data-tool={tool.id}
			data-tip={tool.keys ? `${tool.title ?? tool.label} (${tool.keys})` : tool.title}
			aria-label={tool.iconOnly ? tool.label : undefined}
			aria-keyshortcuts={tool.keys}
			aria-haspopup={tool.expanded === undefined ? undefined : "dialog"}
			aria-expanded={tool.expanded}
			aria-pressed={tool.pressed}
			class={cx(
				"flex items-center justify-center gap-1.5 rounded-control border-none text-body font-medium text-fg transition-colors duration-150 hover:bg-surface-hover disabled:opacity-50 disabled:hover:bg-transparent",
				large ? "h-11 min-w-11" : "h-9 min-w-9",
				tool.iconOnly ? "px-2" : "px-3",
				tool.primary || tool.expanded || tool.pressed ? "bg-surface-active" : "bg-transparent",
			)}
			onclick={() => ontool(tool.id)}
		>
			{#if tool.icon}<Icon name={tool.icon} size={16} class="flex-none text-fg-muted" />{/if}
			{#if !tool.iconOnly}{tool.label}{/if}
			{#if tool.expanded !== undefined && !tool.iconOnly}<Icon name="chevron-down" size={16} class="flex-none text-fg-muted" />{/if}
		</button>
		{/if}
	{/each}
</div>
