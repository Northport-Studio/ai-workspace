<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** One row of the palette. */
	export interface PaletteItem {
		id: string;
		label: string;
		icon?: IconName;
		/** Muted kind at the end of the row ("Command", "Issue"). */
		type?: string;
		shortcut?: string;
		/** Rows with the same group sit under one heading, in the order given. */
		group?: string;
	}

	/** A prefix scope (`>` commands, `#` items) shown as a chip in the input. */
	export interface PaletteScope {
		key: string;
		label: string;
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import { paletteKey } from "./palette-keys.ts";

	interface Props {
		open: boolean;
		/** The typed text; the host filters `items` from it (`onQuery`). */
		query?: string;
		placeholder?: string;
		scopes?: PaletteScope[];
		/** The scope in use (a `scopes` key), or none. */
		scope?: string;
		items: PaletteItem[];
		loading?: boolean;
		/** Drawn in place, not on a scrim (the catalog, a page). */
		inline?: boolean;
		/** The finder's look (`.p-finder`). */
		finder?: boolean;
		label?: string;
		onSelect: (item: PaletteItem, opts: { newTab: boolean }) => void;
		onQuery?: (q: string) => void;
		onScope?: (key: string | null) => void;
		onClose: () => void;
		/** Row renderer; the default draws icon, label, type and shortcut. */
		item?: Snippet<[PaletteItem, boolean]>;
		empty?: Snippet;
		/** Replaces the key hints at the bottom. */
		footer?: Snippet;
	}

	let { open, query = "", placeholder = "Type a command or search", scopes = [], scope, items, loading = false, inline = false, finder = false, label = "Command palette", onSelect, onQuery, onScope, onClose, item, empty, footer }: Props = $props();

	let active = $state(0); // ui-state: the highlighted row, reset when the list changes
	let input = $state<HTMLInputElement>(); // ui-state: the input element, focused on open
	const uid = $props.id();

	$effect(() => {
		void items;
		active = 0;
	});

	$effect(() => {
		if (open && !inline) input?.focus();
	});

	const scopeIndex = $derived(scopes.findIndex((s) => s.key === scope));
	const current = $derived(scopeIndex >= 0 ? scopes[scopeIndex] : undefined);
	const rows = $derived(items.map((it, i) => ({ it, i, head: it.group && it.group !== items[i - 1]?.group ? it.group : undefined })));

	function keydown(e: KeyboardEvent) {
		const act = paletteKey(e, { active, count: items.length, query, scopes: scopes.length, scope: scopeIndex });
		if (!act) return;
		e.preventDefault();
		e.stopPropagation();
		if (act.kind === "move") {
			active = act.index;
			document.getElementById(`${uid}-${act.index}`)?.scrollIntoView({ block: "nearest" });
		} else if (act.kind === "run") onSelect(items[act.index]!, { newTab: act.newTab });
		else if (act.kind === "scope") onScope?.(act.index < 0 ? null : scopes[act.index]!.key);
		else onClose();
	}
</script>

{#snippet body()}
	<div class="p-palette text-(length:--text-md)" class:p-finder={finder} role="dialog" aria-label={label} aria-modal={inline ? undefined : "true"}>
		<div class="p-palette-input">
			<Icon name="search" size={16} class="p-i" />
			{#if current}<span class="p-palette-scope">{current.label}</span>{/if}
			<input
				bind:this={input}
				role="combobox"
				aria-expanded="true"
				aria-controls="{uid}-list"
				aria-activedescendant={items.length ? `${uid}-${active}` : undefined}
				aria-autocomplete="list"
				{placeholder}
				value={query}
				oninput={(e) => onQuery?.(e.currentTarget.value)}
				onkeydown={keydown}
			/>
			{#if loading}<Icon name="loader-circle" size={14} class="p-i animate-spin" />{/if}
		</div>
		{#if items.length}
			<div class="p-palette-list" role="listbox" id="{uid}-list" aria-label={label}>
				{#each rows as { it, i, head } (it.id)}
					{#if head}<div class="p-mhead" role="presentation">{head}</div>{/if}
					<!-- svelte-ignore a11y_click_events_have_key_events -->
					<div
						class="p-mi"
						class:is-active={i === active}
						role="option"
						id="{uid}-{i}"
						tabindex="-1"
						aria-selected={i === active}
						onpointermove={() => (active = i)}
						onclick={(e) => onSelect(it, { newTab: e.metaKey || e.ctrlKey })}
					>
						{#if item}
							{@render item(it, i === active)}
						{:else}
							{#if it.icon}<Icon name={it.icon} size={16} class="p-i" />{/if}
							<span class="p-ell">{it.label}</span>
							{#if it.type}<span class="p-mi-type">{it.type}</span>{/if}
							{#if it.shortcut}<span class={["p-shortcut", it.type && "ml-0!"]}>{it.shortcut}</span>{/if}
						{/if}
					</div>
				{/each}
			</div>
		{:else if !loading}
			<div class="p-palette-empty">{#if empty}{@render empty()}{:else}No results{#if query} for "{query}"{/if}{/if}</div>
		{/if}
		<div class="p-palette-foot">
			{#if footer}
				{@render footer()}
			{:else}
				<span><kbd class="p-kbd">↑</kbd><kbd class="p-kbd">↓</kbd>move</span>
				<span><kbd class="p-kbd">↵</kbd>open</span>
				<span><kbd class="p-kbd">⌘</kbd><kbd class="p-kbd">↵</kbd>new tab</span>
				{#if scopes.length}<span><kbd class="p-kbd">Tab</kbd>scope</span>{/if}
				<span><kbd class="p-kbd">Esc</kbd>close</span>
			{/if}
		</div>
	</div>
{/snippet}

{#if inline}
	{@render body()}
{:else if open}
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
	<div class="p-scrim is-open" onclick={(e) => e.target === e.currentTarget && onClose()}>
		{@render body()}
	</div>
{/if}
