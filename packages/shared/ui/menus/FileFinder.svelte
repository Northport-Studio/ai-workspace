<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** One file the finder lists. */
	export interface FileFinderHit {
		id: string;
		/** The file's name. */
		name: string;
		/** The folders it is in, when it is in any. */
		dir?: string;
		icon?: IconName;
		/** Muted text at the end ("modified", "2d"). */
		meta?: string;
		/** Matched letters of the name, [start, end) ranges, drawn bold. */
		matches?: [number, number][];
	}

	/** The hits of one place: the workspace's own files, or one repository. */
	export interface FileFinderGroup {
		id: string;
		title: string;
		hits: FileFinderHit[];
	}
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";
	import Palette, { type PaletteItem } from "./Palette.svelte";
	import { matchRuns } from "./palette-keys.ts";

	interface Props {
		/**
		 * `field` (default): a search field in a page's bar whose hits drop down under it once something is typed.
		 * `palette`: the go-to-file palette (on a scrim, or in place with `inline`).
		 */
		variant?: "field" | "palette";
		/** Palette: shown on a scrim; ignored when `inline`. */
		open?: boolean;
		query: string;
		groups: FileFinderGroup[];
		/** The files are still being listed. */
		loading?: boolean;
		placeholder?: string;
		/** Palette: drawn in place, not on a scrim. */
		inline?: boolean;
		/** Field: its width and place in the bar. */
		class?: string;
		onquery: (value: string) => void;
		/** The picked file's id; `split` when it was Mod+Enter (open to the side). */
		onpick: (id: string, opts: { split: boolean }) => void;
		/** Field: it was entered, so the host can list what can be found. */
		onfocus?: () => void;
		onclose?: () => void;
	}

	let {
		variant = "field",
		open = true,
		query,
		groups,
		loading = false,
		placeholder,
		inline = false,
		class: klass = "",
		onquery,
		onpick,
		onfocus,
		onclose,
	}: Props = $props();

	const uid = $props.id();
	const hits = $derived(new Map(groups.flatMap((g) => g.hits.map((h) => [h.id, h] as const))));
	const flat = $derived(groups.flatMap((g) => g.hits));
	const items = $derived<PaletteItem[]>(groups.flatMap((g) => g.hits.map((h) => ({ id: h.id, label: h.name, group: groups.length > 1 ? g.title : undefined }))));

	let dropped = $state(false); // ui-state: the field's list is down
	let active = $state(0); // ui-state: the highlighted hit of the field's list
	let box = $state<HTMLElement>(); // ui-state: the field, to tell a focus move inside it from one out
	let list = $state<HTMLElement>(); // ui-state: the list, to keep the active hit in view
	const shown = $derived(dropped && query.trim() !== "");

	// A new list starts on its best match.
	$effect(() => {
		void flat;
		active = 0;
	});
	$effect(() => {
		void active;
		if (shown) list?.querySelector<HTMLElement>("[aria-selected='true']")?.scrollIntoView({ block: "nearest" });
	});

	function pick(id: string, split: boolean) {
		dropped = false;
		onpick(id, { split });
	}

	function fieldKey(e: KeyboardEvent) {
		if (e.key === "Escape" && shown) {
			e.preventDefault();
			e.stopPropagation();
			dropped = false;
		} else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
			e.preventDefault();
			dropped = true;
			if (flat.length) active = (active + (e.key === "ArrowDown" ? 1 : -1) + flat.length) % flat.length;
		} else if (e.key === "Enter" && shown) {
			e.preventDefault();
			const hit = flat[active];
			if (hit) pick(hit.id, e.metaKey || e.ctrlKey);
		}
	}
</script>

{#snippet name(hit: FileFinderHit | undefined, label: string)}
	<span class="p-finder-name">{#each matchRuns(label, hit?.matches) as run, i (i)}{#if run.hit}<b class="p-hit">{run.text}</b>{:else}{run.text}{/if}{/each}</span>
{/snippet}

{#if variant === "field"}
	<div bind:this={box} class="relative min-w-0 {klass}" onfocusout={(e) => !box?.contains(e.relatedTarget as Node | null) && (dropped = false)} data-file-finder>
		<label class="p-input">
			<Icon name="search" size={16} class="p-i" />
			<input
				role="combobox"
				aria-label={placeholder ?? "Find a file"}
				aria-expanded={shown}
				aria-controls="{uid}-list"
				aria-autocomplete="list"
				aria-activedescendant={shown && flat[active] ? `${uid}-${active}` : undefined}
				placeholder={placeholder ?? "Find a file"}
				value={query}
				spellcheck="false"
				autocomplete="off"
				oninput={(e) => ((dropped = true), onquery(e.currentTarget.value))}
				onfocus={() => ((dropped = true), onfocus?.())}
				onkeydown={fieldKey}
			/>
			{#if loading && shown}<Icon name="loader-circle" size={14} class="p-i animate-spin" />{/if}
		</label>
		{#if shown}
			<!-- A press in the list must not take the focus from the field before the click lands. -->
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				bind:this={list}
				class="p-menu static p-finder absolute! top-[calc(100%+4px)] right-0 z-30! max-h-[min(420px,60vh)] w-[max(100%,min(440px,calc(100vw-32px)))] max-w-none! overflow-auto"
				onmousedown={(e) => e.preventDefault()}
			>
				<div id="{uid}-list" role="listbox" aria-label="Files">
					{#each groups as group (group.id)}
						{#if group.hits.length}
							<div role="group" aria-label={group.title}>
								<div class="p-mhead" aria-hidden="true">{group.title}</div>
								{#each group.hits as hit (hit.id)}
									{@const index = flat.indexOf(hit)}
									<button
										type="button"
										id="{uid}-{index}"
										role="option"
										tabindex="-1"
										aria-selected={index === active}
										class="p-mi w-full"
										class:is-active={index === active}
										onpointermove={() => (active = index)}
										onclick={(e) => pick(hit.id, e.metaKey || e.ctrlKey)}
									>
										<Icon name={hit.icon ?? "file"} size={16} class="p-i" />
										{@render name(hit, hit.name)}
										{#if hit.dir}<span class="p-finder-path">{hit.dir}</span>{/if}
										{#if hit.meta}<span class="p-mi-meta">{hit.meta}</span>{/if}
									</button>
								{/each}
							</div>
						{/if}
					{/each}
				</div>
				{#if flat.length === 0}
					<p class="p-mhead m-0">{loading ? "Listing files…" : "No file matches."}</p>
				{/if}
			</div>
		{/if}
	</div>
{:else}
<Palette
	{open}
	{inline}
	finder
	label="Go to file"
	{query}
	placeholder={placeholder ?? "Go to file"}
	{items}
	{loading}
	onQuery={onquery}
	onSelect={(it, { newTab }) => onpick(it.id, { split: newTab })}
	onClose={() => onclose?.()}
>
	{#snippet item(it)}
		{@const hit = hits.get(it.id)}
		<Icon name={hit?.icon ?? "file"} size={16} class="p-i" />
		{@render name(hit, it.label)}
		{#if hit?.dir}<span class="p-finder-path">{hit.dir}</span>{/if}
		{#if hit?.meta}<span class="p-mi-meta">{hit.meta}</span>{/if}
	{/snippet}
	{#snippet footer()}
		<span><kbd class="p-kbd">↵</kbd>open</span>
		<span><kbd class="p-kbd">⌘</kbd><kbd class="p-kbd">↵</kbd>open to the side</span>
		<span><kbd class="p-kbd">Esc</kbd>close</span>
	{/snippet}
</Palette>
{/if}
