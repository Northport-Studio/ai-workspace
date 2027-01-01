<script lang="ts">
	/*
	 * A JSON document as a tree: objects and arrays fold, with what they hold
	 * said beside them while they are closed. Above it: a filter (keys and
	 * values; what matches is unfolded, the rest is left out), "Expand all" and
	 * "Collapse all". Colours are the code colours of its `hljs-host`.
	 */
	import { SvelteMap } from "svelte/reactivity";
	import Icon from "../Icon.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		/** The parsed document. */
		value: unknown;
		/** How many levels are open to begin with (1: the top level's keys). */
		depth?: number;
		class?: string;
	}

	let { value, depth = 1, class: klass = "" }: Props = $props();

	/** Children drawn per object or array before "Show more": a file of ten thousand rows must not be ten thousand elements. */
	const PAGE = 100;
	const SEP = "\u0001";

	type Fold = "depth" | "all" | "none";
	/** What is open unless a node was folded by hand. */
	let fold = $state<Fold>("depth");
	/** Nodes opened or closed by hand, by path. */
	const toggled = new SvelteMap<string, boolean>();
	const shown = new SvelteMap<string, number>();
	let query = $state("");

	const isBranch = (v: unknown): v is Record<string, unknown> | unknown[] => typeof v === "object" && v !== null;
	const entriesOf = (v: Record<string, unknown> | unknown[]): [string, unknown][] => (Array.isArray(v) ? v.map((item, i) => [String(i), item]) : Object.entries(v));
	const count = (v: Record<string, unknown> | unknown[]) => {
		const n = Array.isArray(v) ? v.length : Object.keys(v).length;
		return Array.isArray(v) ? `${n} ${n === 1 ? "item" : "items"}` : `${n} ${n === 1 ? "key" : "keys"}`;
	};

	const needle = $derived(query.trim().toLowerCase());
	/** With a filter: the paths that match, and those that lead to one. */
	const matches = $derived.by(() => {
		if (!needle) return null;
		const found = new Set<string>();
		const visit = (v: unknown, key: string, path: string): boolean => {
			let hit = key.toLowerCase().includes(needle);
			if (isBranch(v)) {
				const array = Array.isArray(v);
				// An array's positions are not names anyone searches for.
				for (const [k, child] of entriesOf(v)) if (visit(child, array ? "" : k, path + SEP + k)) hit = true;
			} else if (String(v).toLowerCase().includes(needle)) hit = true;
			if (hit) found.add(path);
			return hit;
		};
		visit(value, "", "");
		return found;
	});

	const isOpen = (path: string, level: number): boolean => {
		if (matches) return toggled.get(path) ?? matches.has(path);
		return toggled.get(path) ?? (fold === "all" ? true : fold === "none" ? level === 0 : level < depth);
	};

	function setFold(next: Fold) {
		toggled.clear();
		fold = next;
	}
</script>

{#snippet leaf(v: unknown)}
	{#if typeof v === "string"}
		<span class="hljs-string break-words whitespace-pre-wrap">{JSON.stringify(v)}</span>
	{:else if typeof v === "number"}
		<span class="hljs-number">{v}</span>
	{:else}
		<span class="hljs-literal">{String(v)}</span>
	{/if}
{/snippet}

{#snippet label(key: string | null, index: boolean)}
	{#if key !== null}
		{#if index}<span class="text-(--text-2)">{key}</span>{:else}<span class="hljs-attr">{key}</span>{/if}<span class="hljs-punctuation mr-[0.6ch]">:</span>
	{/if}
{/snippet}

{#snippet node(v: unknown, key: string | null, index: boolean, path: string, level: number)}
	{#if isBranch(v)}
		{@const open = isOpen(path, level)}
		{@const array = Array.isArray(v)}
		{@const all = entriesOf(v)}
		{@const kept = matches ? all.filter(([k]) => matches.has(path + SEP + k)) : all}
		{@const limit = shown.get(path) ?? PAGE}
		<div data-json-node={open ? "open" : "closed"}>
			<button
				type="button"
				data-nodrag
				class="flex min-h-6 w-full items-center gap-1 rounded-(--r-2) border-none bg-transparent p-0 text-left font-mono text-inherit hover:bg-(--hover)"
				aria-expanded={open}
				onclick={() => toggled.set(path, !open)}
			>
				<Icon name={open ? "chevron-down" : "chevron-right"} size={14} class="flex-none self-center text-(--text-2)" />
				<span class="min-w-0 truncate">
					{@render label(key, index)}<span class="hljs-punctuation">{array ? "[" : "{"}</span>{#if !open}<span class="text-(--text-2)"> {count(v)} </span><span class="hljs-punctuation">{array ? "]" : "}"}</span>{/if}
				</span>
			</button>
			{#if open}
				<div class="ml-[4px] border-l border-line pl-[11px]">
					{#each kept.slice(0, limit) as [k, child] (k)}
						{@render node(child, k, array, path + SEP + k, level + 1)}
					{/each}
					{#if kept.length > limit}
						<button type="button" data-nodrag class="min-h-6 rounded-(--r-2) border-none bg-transparent p-0 font-sans text-(--text-2) underline hover:text-fg" onclick={() => shown.set(path, limit + PAGE)}>
							Show {Math.min(PAGE, kept.length - limit)} more of {kept.length - limit}
						</button>
					{/if}
				</div>
				<span class="hljs-punctuation pl-[18px]">{array ? "]" : "}"}</span>
			{/if}
		</div>
	{:else}
		<div class="flex items-baseline pl-[18px]"><span class="min-w-0">{@render label(key, index)}{@render leaf(v)}</span></div>
	{/if}
{/snippet}

<div class={cx("flex min-h-0 min-w-0 flex-col", klass)} data-json-tree>
	<!-- In a narrow block the buttons go under the filter rather than past the edge. -->
	<div class="flex flex-none flex-wrap items-center gap-x-1.5 border-b border-line px-2.5 py-1">
		<label data-field="inset" class="flex min-w-[10ch] flex-1 items-center gap-1.5 rounded-(--r-2) text-(--text-2)">
			<Icon name="search" size={16} class="flex-none" />
			<input
				type="text"
				bind:value={query}
				placeholder="Filter"
				aria-label="Filter keys and values"
				spellcheck="false"
				class="min-h-6 w-0 min-w-0 flex-1 border-none bg-transparent p-0 font-mono text-(length:--text-sm)/(--lh) text-fg placeholder:font-sans placeholder:text-(--text-2)"
			/>
		</label>
		<button type="button" data-nodrag class="h-6 flex-none rounded-(--r-2) border-none bg-transparent px-2 text-(length:--text-sm)/(--lh) font-medium text-(--text-2) transition-colors duration-150 hover:bg-(--hover) hover:text-fg" onclick={() => setFold("all")}>Expand all</button>
		<button type="button" data-nodrag class="h-6 flex-none rounded-(--r-2) border-none bg-transparent px-2 text-(length:--text-sm)/(--lh) font-medium text-(--text-2) transition-colors duration-150 hover:bg-(--hover) hover:text-fg" onclick={() => setFold("none")}>Collapse all</button>
	</div>
	<div class="hljs-host min-h-0 flex-1 overflow-auto overscroll-contain px-2.5 py-2 font-mono text-(length:--text-sm)/(--lh) text-(--text-2)" data-json-body data-scroll>
		{#if matches && !matches.has("")}
			<span class="font-sans text-(--text-2)">Nothing matches “{query.trim()}”.</span>
		{:else}
			{@render node(value, null, false, "", 0)}
		{/if}
	</div>
</div>
