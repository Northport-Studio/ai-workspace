<script lang="ts">
	/* The list a composer shows over its field while a `/command` or an `@file` is typed. */
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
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
		/** A line under the entries: what else a key does ("Shift Enter attaches it as a file"). */
		hint?: string | null;
	}

	let { items, active, id, onpick, onhover, placement = "above", hint = null }: Props = $props();
</script>

<div
	{id}
	role="listbox"
	aria-label={items[0]?.kind === "command" ? "Commands" : "Add with @"}
	class={cx("absolute left-0 right-0 z-20 flex max-h-[240px] flex-col overflow-y-auto rounded-panel border border-line bg-surface p-1 shadow-overlay", placement === "above" ? "bottom-full mb-[6px]" : "top-full mt-[6px]")}
	data-composer-suggest={items[0]?.kind}
>
	{#each items as item, i (item.kind === "command" ? `c:${item.command.name}` : item.kind === "ref" ? `r:${item.ref.id}` : `f:${item.path}`)}
		<!-- The field keeps the focus: pressing an entry must not blur it first. -->
		<button
			type="button"
			role="option"
			id="{id}-{i}"
			aria-selected={i === active}
			aria-label={item.kind === "ref" && item.ref.group ? `${item.ref.label}, ${item.ref.group}` : undefined}
			tabindex="-1"
			class={cx("flex min-h-8 min-w-0 items-center gap-2 rounded-control border-none px-2 py-1 text-left", i === active ? "bg-surface-active text-fg" : "bg-transparent text-fg hover:bg-surface-hover")}
			onmousedown={(e) => e.preventDefault()}
			onmouseenter={() => onhover(i)}
			onclick={() => onpick(item)}
		>
			{#if item.kind === "command"}
				<span class="flex-none font-mono text-small">/{item.command.name}{#if item.command.args}<span class="text-fg-muted"> {item.command.args}</span>{/if}</span>
				{#if item.command.summary}<span class="min-w-0 truncate text-small text-fg-muted">{item.command.summary}</span>{/if}
			{:else if item.kind === "ref"}
				{#if item.ref.icon}<Icon name={item.ref.icon} size={14} class="flex-none text-fg-muted" />{/if}
				<span class="min-w-0 flex-1 truncate text-small" data-suggest-ref={item.ref.id}>{item.ref.label}</span>
				{#if item.ref.group}<span class="flex-none text-small text-fg-muted">{item.ref.group}</span>{/if}
			{:else}
				<span class="flex-none font-mono text-small">{item.path.split("/").pop()}</span>
				<span class="min-w-0 truncate font-mono text-small text-fg-muted" title={item.path}>{item.path}</span>
			{/if}
		</button>
	{/each}
	{#if hint}<p class="m-0 border-t border-line px-2 pb-0.5 pt-1.5 text-small text-fg-muted" data-composer-suggest-hint>{hint}</p>{/if}
</div>
