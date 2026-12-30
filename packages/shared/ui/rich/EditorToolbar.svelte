<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** One formatting button: a mark (bold) or a command (undo, insert table). */
	export interface EditorMark {
		id: string;
		label: string;
		icon: IconName;
		/** On at the cursor (`aria-pressed`). */
		active?: boolean;
		disabled?: boolean;
		shortcut?: string;
		/** Buttons of another group get a divider before them. */
		group?: string;
	}

	export const BLOCK_TYPES = [
		{ value: "paragraph", label: "Text" },
		{ value: "h1", label: "Heading 1" },
		{ value: "h2", label: "Heading 2" },
		{ value: "h3", label: "Heading 3" },
		{ value: "quote", label: "Quote" },
		{ value: "code", label: "Code block" },
	];
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import { toolbarMove } from "./keys.ts";

	interface Props {
		marks: EditorMark[];
		/** The block at the cursor; with `onBlockType` a picker leads the bar. */
		blockType?: string;
		blockTypes?: { value: string; label: string }[];
		/** With `onMode`, a Rich / Markdown switch ends the bar. */
		mode?: "rich" | "source";
		onCommand: (id: string) => void;
		onBlockType?: (type: string) => void;
		onMode?: (mode: "rich" | "source") => void;
		/** Esc in the bar: the host returns focus to the editor. */
		onEscape?: () => void;
		trailing?: Snippet;
		label?: string;
		class?: string;
	}

	let { marks, blockType = "paragraph", blockTypes = BLOCK_TYPES, mode = "rich", onCommand, onBlockType, onMode, onEscape, trailing, label = "Formatting", class: klass = "" }: Props = $props();

	let at = $state(0); // ui-state: the button that holds the bar's one Tab stop
	let bar = $state<HTMLElement>(); // ui-state: the bar, for roving focus

	function keydown(e: KeyboardEvent) {
		if (e.key === "Escape" && onEscape) {
			e.preventDefault();
			onEscape();
			return;
		}
		const items = [...(bar?.querySelectorAll<HTMLElement>("[data-tb]") ?? [])];
		const from = items.indexOf(document.activeElement as HTMLElement);
		if (from < 0 || (e.target as HTMLElement).tagName === "SELECT") return;
		const next = toolbarMove(e.key, from, items.length);
		if (next < 0) return;
		e.preventDefault();
		at = next;
		items[next]?.focus();
	}
</script>

<div class="p-edtoolbar text-(length:--text-md)/(--lh) {klass}" role="toolbar" aria-label={label} tabindex="-1" bind:this={bar} onkeydown={keydown}>
	{#if onBlockType}
		<select class="p-select" aria-label="Block type" value={blockType} onchange={(e) => onBlockType(e.currentTarget.value)}>
			{#each blockTypes as t (t.value)}<option value={t.value}>{t.label}</option>{/each}
		</select>
		<span class="p-vsep"></span>
	{/if}
	{#each marks as m, i (m.id)}
		{#if i > 0 && m.group !== marks[i - 1]?.group}<span class="p-vsep"></span>{/if}
		<button
			type="button"
			class="p-ib"
			data-tb
			aria-label={m.label}
			aria-pressed={m.active === undefined ? undefined : m.active}
			data-tip={m.shortcut ? `${m.label} (${m.shortcut})` : m.label}
			disabled={m.disabled}
			tabindex={i === at ? 0 : -1}
			onclick={() => onCommand(m.id)}><Icon name={m.icon} size={15} class="p-i" /></button
		>
	{/each}
	<span class="p-right">
		{@render trailing?.()}
		{#if onMode}
			<button type="button" class="p-tbtn" data-tb tabindex="-1" aria-pressed={mode === "source"} onclick={() => onMode(mode === "source" ? "rich" : "source")}>
				<Icon name="code" size={14} class="p-i" />Markdown
			</button>
		{/if}
	</span>
</div>
