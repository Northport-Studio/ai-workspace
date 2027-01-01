<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	export interface CommandPaletteItem {
		id: string;
		title: string;
		/** Its kind or state, quiet at the right of the row: "Doc", "Prototype", "Closed". */
		hint?: string;
		/** Its shortcut as this machine writes it: `⌘K`, `Ctrl K`. */
		shortcut?: string;
		/** What it is, before the title: `layers` for a project, `file` for a doc. */
		icon?: IconName;
	}

	export interface CommandPaletteSection {
		section: string;
		items: CommandPaletteItem[];
	}
</script>

<script lang="ts">
	import { onMount } from "svelte";
	import Button from "../Button.svelte";

	import Icon from "../Icon.svelte";
	import Modal from "../Modal.svelte";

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
		/** Escape, a press outside the panel, or Cancel on a phone. */
		onclose: () => void;
		/** ⌘↵ / Ctrl+↵: act on what is typed (search everything for it). Absent: the key and its hint are not offered. */
		onact?: () => void;
		/** How ⌘↵ is written on this machine, for the foot: `⌘↵`, `Ctrl ↵`. */
		actShortcut?: string;
		/** What ⌘↵ does, for the foot. */
		actLabel?: string;
		/** Any other key pressed in the palette; answer true when it was taken (the palette's own shortcut closes it). */
		onshortcut?: (event: KeyboardEvent) => boolean;
		/** The palette's own shortcut as this machine writes it, shown in its foot. */
		shortcut?: string;
		placeholder?: string;
		/** Chips over the results, each with how many match (All, Projects, Files …); absent: none. */
		chips?: { id: string; label: string; count: number }[];
		/** The chip that is on. */
		chip?: string;
		onchip?: (id: string) => void;
		/** ⌘↵ on a row: open it in a new pane. When given, ⌘↵ does this instead of `onact`. */
		onbeside?: (index: number) => void;
		/** ⇥ on a row: add it to the chat. */
		onadd?: (index: number) => void;
		/** ⌥↵ on a row: what can be done with it. */
		onactions?: (index: number) => void;
		/** The dialog's name: "Search and run", "Search the docs". */
		label?: string;
		/** The field's name: the placeholder when absent. */
		fieldLabel?: string;
	}

	let {
		query,
		sections,
		selected,
		oninput,
		onmove,
		onpick,
		onclose,
		onact,
		actShortcut = "⌘↵",
		actLabel = "act",
		onshortcut,
		shortcut,
		chips,
		chip = "all",
		onchip,
		onbeside,
		onadd,
		onactions,
		placeholder = "Search projects, files and actions",
		label = "Search and run",
		fieldLabel = placeholder,
	}: Props = $props();

	let input = $state<HTMLInputElement>();
	let list = $state<HTMLDivElement>();
	const id = `palette-${Math.random().toString(36).slice(2, 8)}`;
	const count = $derived(sections.reduce((sum, section) => sum + section.items.length, 0));

	// The field takes the focus; Escape, a press outside and handing focus back are the dialog's (`Modal`).
	onMount(() => queueMicrotask(() => input?.focus()));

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
		} else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			if (onbeside) {
				if (count > 0) onbeside(selected);
			} else if (onact && query.trim()) onact();
		} else if (event.key === "Enter" && event.altKey) {
			event.preventDefault();
			if (onactions && count > 0) onactions(selected);
		} else if (event.key === "Enter") {
			event.preventDefault();
			if (count > 0) onpick(selected);
		} else if (event.key === "Tab") {
			// Only the field and, on a phone, Cancel: Tab stays in the field. With `onadd`, ⇥ adds the row to the chat.
			if (!(event.target instanceof HTMLButtonElement)) event.preventDefault();
			if (onadd && count > 0 && !event.shiftKey && !(event.target instanceof HTMLButtonElement)) onadd(selected);
		} else if (onshortcut?.(event)) {
			// Taken here: the same key must not reach the page's own shortcuts once the palette has closed.
			event.preventDefault();
			event.stopPropagation();
		}
	}
</script>

<!-- Search and run: one field over everything the workspace has, the results grouped under muted headings; the selection is a fill. -->
<Modal width={640} align="top" {label} {onclose} data-command-palette="">
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="flex max-h-[min(560px,calc(100dvh_-_24px))] min-h-0 flex-col overflow-hidden" onkeydown={keydown}>
		<div class="flex h-12 flex-none items-center border-b border-line">
			<label data-field="inset" class="flex h-full min-w-0 flex-1 items-center gap-3 px-4 text-(--text-2)">
				<Icon name="search" size={20} class="flex-none" />
				<input
					bind:this={input}
					value={query}
					oninput={(event) => oninput(event.currentTarget.value)}
					type="text"
					role="combobox"
					aria-expanded={count > 0}
					aria-haspopup="listbox"
					aria-controls={count > 0 ? `${id}-list` : undefined}
					aria-activedescendant={count > 0 ? `${id}-row-${selected}` : undefined}
					aria-autocomplete="list"
					aria-label={fieldLabel}
					autocomplete="off"
					spellcheck="false"
					{placeholder}
					class="min-w-0 flex-1 border-none bg-transparent p-0 text-reading text-fg outline-none placeholder:text-(--text-2)"
				/>
			</label>
			<span class="hidden flex-none pr-2 max-sm:flex" data-palette-cancel><Button variant="ghost" onclick={onclose}>Cancel</Button></span>
		</div>
		{#if chips?.length}
			<div class="flex flex-none gap-1 overflow-x-auto border-b border-line px-3 py-2" role="toolbar" aria-label="Show only" data-palette-chips>
				{#each chips as c (c.id)}
					<button
						type="button"
						tabindex="-1"
						aria-pressed={c.id === chip}
						onclick={() => {
							onchip?.(c.id);
							input?.focus();
						}}
						class={["flex flex-none items-center gap-1 rounded-full border px-2.5 py-0.5 text-(length:--text-sm)/(--lh) transition-colors duration-150", c.id === chip ? "border-accent-text bg-accent-subtle text-accent-text" : "border-line text-(--text-2) hover:bg-(--hover)"]}
						data-palette-chip={c.id}>{c.label}<span class="tabular-nums opacity-70">{c.count}</span></button
					>
				{/each}
			</div>
		{/if}
		<!-- A listbox while there is something to pick; the "Nothing matches" line is not an option. -->
		<div bind:this={list} id={`${id}-list`} role={count > 0 ? "listbox" : undefined} aria-label={count > 0 ? "Results" : undefined} class="flex min-h-0 flex-1 flex-col overflow-y-auto p-2">
			{#each sections as section, s (section.section)}
				{@const offset = sections.slice(0, s).reduce((sum, before) => sum + before.items.length, 0)}
				<div role="group" aria-labelledby={`${id}-group-${s}`} class="flex flex-col" data-palette-section={section.section}>
					<div id={`${id}-group-${s}`} role="presentation" class="px-2 py-1 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">{section.section}</div>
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
							class={["flex min-h-8 min-w-0 cursor-pointer items-center gap-2 rounded-(--r-2) px-2 py-1.5 text-(length:--text-sm)/(--lh) text-fg transition-colors duration-150", index === selected ? "bg-(--press)" : "hover:bg-(--hover)"]}
						>
							{#if item.icon}<Icon name={item.icon} size={16} class="flex-none" />{/if}
							<span class="min-w-0 flex-1 truncate" title={item.title}>{item.title}</span>
							{#if item.hint}<span class="max-w-[40%] flex-none truncate text-(--text-2)">{item.hint}</span>{/if}
							{#if item.shortcut}<kbd class="flex-none font-sans text-(length:--text-sm)/(--lh) text-(--text-2)">{item.shortcut}</kbd>{/if}
						</div>
					{/each}
				</div>
			{:else}
				<div class="px-2 py-3 text-(length:--text-md)/(--lh) text-(--text-2)">{query.trim() ? `Nothing matches “${query.trim()}”.` : "Type to search."}</div>
			{/each}
		</div>
		<div class="flex flex-none items-center gap-4 border-t border-line px-4 py-2 text-(length:--text-sm)/(--lh) text-(--text-2) max-sm:hidden" data-palette-keys>
			<span><kbd class="font-sans">↑↓</kbd> move</span>
			<span><kbd class="font-sans">↵</kbd> open</span>
			{#if onbeside}<span><kbd class="font-sans">{actShortcut}</kbd> new pane</span>{:else if onact}<span><kbd class="font-sans">{actShortcut}</kbd> {actLabel}</span>{/if}
			{#if onadd}<span><kbd class="font-sans">⇥</kbd> add to chat</span>{/if}
			{#if onactions}<span><kbd class="font-sans">⌥↵</kbd> actions</span>{/if}
			<span><kbd class="font-sans">Esc</kbd> close</span>
			{#if shortcut}<span class="ml-auto"><kbd class="font-sans">{shortcut}</kbd> toggle</span>{/if}
		</div>
	</div>
</Modal>
