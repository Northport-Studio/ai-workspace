<script lang="ts">
	/* The list a composer shows over its field while a `/command` or an `@file` is typed. */
	import { cx } from "../cx.ts";
	import type { ComposerSuggestion } from "./composer-assist.ts";

	interface Props {
		items: ComposerSuggestion[];
		/** Index of the highlighted entry. */
		active: number;
		/** Ties the list to its field (`aria-controls`, `aria-activedescendant`). */
		id: string;
		onpick: (item: ComposerSuggestion) => void;
		onhover: (index: number) => void;
		/** Over the field (a chat composer at the bottom of the screen) or under it (a field at the top of a dialog). */
		placement?: "above" | "below";
	}

	let { items, active, id, onpick, onhover, placement = "above" }: Props = $props();
</script>

<div
	{id}
	role="listbox"
	aria-label={items[0]?.kind === "command" ? "Commands" : "Files"}
	class={cx("absolute left-0 right-0 z-20 flex max-h-[240px] flex-col overflow-y-auto rounded-[9px] border border-line-2 bg-surface-3 p-[4px] shadow-popover", placement === "above" ? "bottom-full mb-[6px]" : "top-full mt-[6px]")}
	data-composer-suggest={items[0]?.kind}
>
	{#each items as item, i (item.kind === "command" ? `c:${item.command.name}` : `f:${item.path}`)}
		<!-- The field keeps the focus: pressing an entry must not blur it first. -->
		<button
			type="button"
			role="option"
			id="{id}-{i}"
			aria-selected={i === active}
			tabindex="-1"
			class={cx("flex min-w-0 items-baseline gap-[8px] rounded-[6px] border-none px-[8px] py-[5px] text-left", i === active ? "bg-accent/16 text-fg" : "bg-transparent text-fg-2 hover:bg-white/4")}
			onmousedown={(e) => e.preventDefault()}
			onmouseenter={() => onhover(i)}
			onclick={() => onpick(item)}
		>
			{#if item.kind === "command"}
				<span class="flex-none font-mono text-[12px]">/{item.command.name}{#if item.command.args}<span class="text-fg-5"> {item.command.args}</span>{/if}</span>
				{#if item.command.summary}<span class="min-w-0 truncate text-[11.5px] text-fg-4">{item.command.summary}</span>{/if}
			{:else}
				<span class="flex-none font-mono text-[12px]">{item.path.split("/").pop()}</span>
				<span class="min-w-0 truncate font-mono text-[11px] text-fg-5" title={item.path}>{item.path}</span>
			{/if}
		</button>
	{/each}
</div>
