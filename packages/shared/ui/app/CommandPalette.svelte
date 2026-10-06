<script lang="ts" module>
	export interface CommandPaletteItem {
		id: string;
		title: string;
		/** A few quiet words after the title: "closed", "note". */
		hint?: string;
		/** Its shortcut as this machine writes it: `⌘K`, `Ctrl K`. */
		shortcut?: string;
	}

	export interface CommandPaletteSection {
		section: string;
		items: CommandPaletteItem[];
	}
</script>

<script lang="ts">
	import { onMount } from "svelte";
	import { portal } from "../anchor.ts";
	import Kbd from "../controls/Kbd.svelte";
	import { isTopmost, registerDialog } from "../dialog-stack.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		query: string;
		sections: CommandPaletteSection[];
		/** The selected row, counted across the sections in the order they are shown. */
		selected: number;
		oninput: (query: string) => void;
		/** ↑ (-1) or ↓ (+1). */
		onmove: (delta: number) => void;
		/** Enter on the selected row, or a click on a row: its index. */
		onpick: (index: number) => void;
		/** Escape, or a press outside the panel. */
		onclose: () => void;
		/** Any other key pressed in the palette; answer true when it was taken (the palette's own shortcut closes it). */
		onshortcut?: (event: KeyboardEvent) => boolean;
		/** The palette's own shortcut as this machine writes it, shown in its foot. */
		shortcut?: string;
		placeholder?: string;
	}

	let { query, sections, selected, oninput, onmove, onpick, onclose, onshortcut, shortcut, placeholder = "Search projects, blocks, settings and actions…" }: Props = $props();

	let input = $state<HTMLInputElement>();
	let list = $state<HTMLDivElement>();
	const id = `palette-${Math.random().toString(36).slice(2, 8)}`;
	const count = $derived(sections.reduce((sum, section) => sum + section.items.length, 0));

	onMount(() => {
		const entry = registerDialog();
		const previous = document.activeElement as HTMLElement | null;
		queueMicrotask(() => input?.focus());
		const onKey = (event: KeyboardEvent) => {
			if (!isTopmost(entry.id)) return;
			if (event.key === "Escape") {
				event.stopPropagation();
				event.preventDefault();
				onclose();
			}
		};
		document.addEventListener("keydown", onKey, true);
		return () => {
			document.removeEventListener("keydown", onKey, true);
			entry.release();
			// Focus goes back where it was, unless what was picked moved it somewhere else already.
			if (document.activeElement === document.body || !document.activeElement) previous?.focus?.();
		};
	});

	// The selected row stays in view.
	$effect(() => {
		void selected;
		void sections;
		list?.querySelector<HTMLElement>("[aria-selected='true']")?.scrollIntoView({ block: "nearest" });
	});

	function keydown(event: KeyboardEvent) {
		if (event.isComposing) return;
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault();
			onmove(event.key === "ArrowDown" ? 1 : -1);
		} else if (event.key === "Enter") {
			event.preventDefault();
			if (count > 0) onpick(selected);
		} else if (event.key === "Tab") {
			// Nothing else to reach in here: Tab stays in the field.
			event.preventDefault();
		} else if (onshortcut?.(event)) {
			// Taken here: the same key must not reach the page's own shortcuts once the palette has closed.
			event.preventDefault();
			event.stopPropagation();
		}
	}
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div use:portal class="fixed inset-0 z-[70] flex justify-center bg-scrim px-[12px] pt-[12px] min-[640px]:pt-[12vh]" onclick={onclose} data-command-palette>
	<div
		role="dialog"
		aria-modal="true"
		aria-label="Command palette"
		tabindex="-1"
		class="flex h-fit max-h-[min(520px,calc(100dvh_-_24px))] w-full max-w-[600px] flex-col overflow-hidden rounded-[14px] border border-line-2 bg-surface-2 text-fg shadow-dialog outline-none"
		onclick={(event) => event.stopPropagation()}
		onkeydown={keydown}
	>
		<label class="flex flex-none items-center gap-[10px] border-b border-line px-[14px] py-[12px] text-fg-4">
			<Icon name="search" size={15} class="flex-none" />
			<input
				bind:this={input}
				value={query}
				oninput={(event) => oninput(event.currentTarget.value)}
				type="text"
				role="combobox"
				aria-expanded="true"
				aria-controls={`${id}-list`}
				aria-activedescendant={count > 0 ? `${id}-row-${selected}` : undefined}
				aria-autocomplete="list"
				aria-label="Search commands"
				autocomplete="off"
				spellcheck="false"
				{placeholder}
				class="min-w-0 flex-1 border-none bg-transparent p-0 text-[14.5px] text-fg outline-none placeholder:text-fg-5"
			/>
		</label>
		<div bind:this={list} id={`${id}-list`} role="listbox" aria-label="Commands" class="flex min-h-0 flex-1 flex-col overflow-y-auto p-[6px]">
			{#each sections as section, s (section.section)}
				{@const offset = sections.slice(0, s).reduce((sum, before) => sum + before.items.length, 0)}
				<div role="group" aria-label={section.section} class="flex flex-col" data-palette-section={section.section}>
					<div class="px-[10px] pb-[4px] pt-[8px] font-mono text-[10px] font-medium uppercase tracking-[.06em] text-fg-5" aria-hidden="true">{section.section}</div>
					{#each section.items as item, i (item.id)}
						{@const index = offset + i}
						<!-- svelte-ignore a11y_click_events_have_key_events -->
						<div
							id={`${id}-row-${index}`}
							role="option"
							tabindex="-1"
							aria-selected={index === selected}
							data-palette-item={item.id}
							onclick={() => onpick(index)}
							class={["flex min-w-0 cursor-pointer items-center gap-[10px] rounded-[8px] px-[10px] py-[8px] text-[13px]", index === selected ? "bg-accent/13 text-fg" : "text-fg-2 hover:bg-hover-3"]}
						>
							<span class="min-w-0 flex-1 truncate" title={item.title}>{item.title}</span>
							{#if item.hint}<span class="max-w-[40%] flex-none truncate font-mono text-[10.5px] text-fg-5">{item.hint}</span>{/if}
							{#if item.shortcut}<Kbd>{item.shortcut}</Kbd>{/if}
						</div>
					{/each}
				</div>
			{:else}
				<div class="px-[10px] py-[14px] text-[13px] text-fg-4">{query.trim() ? `Nothing matches “${query.trim()}”.` : "Type to search."}</div>
			{/each}
		</div>
		<div class="hidden flex-none items-center gap-[14px] border-t border-line px-[14px] py-[8px] font-mono text-[10.5px] text-fg-5 min-[640px]:flex">
			<span><Kbd>↑↓</Kbd> move</span>
			<span><Kbd>↵</Kbd> open</span>
			<span><Kbd>Esc</Kbd> close</span>
			{#if shortcut}<span class="ml-auto"><Kbd>{shortcut}</Kbd> toggle</span>{/if}
		</div>
	</div>
</div>
