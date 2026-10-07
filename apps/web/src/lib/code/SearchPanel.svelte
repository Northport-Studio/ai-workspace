<script lang="ts">
	/*
	 * ⌘/Ctrl+Shift+F: search the text of every file in the root. A box, then the
	 * hits by file; a hit opens its file at that line. Stateless about the
	 * search itself: the query goes out, the hits come in.
	 */
	import { cx, Icon, Spinner } from "@yard/shared/ui";
	import { SvelteSet } from "svelte/reactivity";
	import { splitMatch, type GrepGroup } from "./search.ts";

	interface Props {
		query: string;
		/** The query `results` are for. */
		searchedFor: string;
		results: GrepGroup[];
		searching: boolean;
		error: string | null;
		/** The runner stopped at its limit. */
		truncated: boolean;
		tone?: "paper" | "dark";
		/** Bump to put the caret in the box (the shortcut was pressed again). */
		focus?: number;
		oninput: (query: string) => void;
		/** Enter: search now. */
		onsubmit: () => void;
		onopen: (path: string, line: number) => void;
	}

	let { query, searchedFor, results, searching, error, truncated, tone = "paper", focus = 0, oninput, onsubmit, onopen }: Props = $props();

	let input = $state<HTMLInputElement>();
	const folded = new SvelteSet<string>();
	const paper = $derived(tone === "paper");
	const count = $derived(results.reduce((sum, group) => sum + group.hits.length, 0));

	$effect(() => {
		void focus;
		input?.focus();
		input?.select();
	});

	const fold = (path: string) => {
		if (!folded.delete(path)) folded.add(path);
	};
	const split = (path: string) => {
		const at = path.lastIndexOf("/");
		return { name: path.slice(at + 1), dir: at < 0 ? "" : path.slice(0, at) };
	};
</script>

<div class="flex min-h-0 flex-1 flex-col" data-workbench-search>
	<div class="flex-none px-[8px] pt-[8px]">
		<input
			bind:this={input}
			value={query}
			placeholder="Search in files"
			aria-label="Search in files"
			spellcheck="false"
			autocomplete="off"
			maxlength={200}
			class={cx("w-full rounded-[6px] border px-[7px] py-[5px] font-mono text-[11.5px] outline-none", paper ? "border-paper-line-3 bg-paper-white text-ink-2 focus:border-paper-accent" : "border-line bg-surface text-fg-2 focus:border-accent/70")}
			oninput={(event) => oninput(event.currentTarget.value)}
			onkeydown={(event) => {
				if (event.key === "Enter") {
					event.preventDefault();
					onsubmit();
				}
			}}
		/>
		<div class={cx("flex min-h-[22px] items-center gap-[6px] px-[2px] pt-[4px] text-[11px]", paper ? "text-ink-5" : "text-fg-5")} aria-live="polite">
			{#if searching}
				<Spinner size={10} />Searching…
			{:else if error}
				<span class={paper ? "text-paper-red" : "text-red-text"}>{error}</span>
			{:else if searchedFor}
				{count === 0 ? "No results." : `${count}${truncated ? "+" : ""} result${count === 1 ? "" : "s"} in ${results.length} file${results.length === 1 ? "" : "s"}`}
			{/if}
		</div>
	</div>
	<div class="min-h-0 flex-1 overflow-auto px-[4px] pb-[8px]" role="tree" aria-label="Search results">
		{#each results as group (group.path)}
			{@const { name, dir } = split(group.path)}
			{@const open = !folded.has(group.path)}
			<div role="treeitem" aria-expanded={open} aria-selected="false" data-search-file={group.path}>
				<button type="button" class={cx("flex w-full items-center gap-[4px] rounded-[5px] border-none bg-transparent px-[4px] py-[3px] text-left", paper ? "hover:bg-paper" : "hover:bg-hover-2")} title={group.path} onclick={() => fold(group.path)}>
					<Icon name={open ? "chevron-down" : "chevron-right"} size={11} class={cx("flex-none", paper ? "text-ink-5" : "text-fg-5")} />
					<span class={cx("flex-none font-mono text-[11.5px] font-semibold", paper ? "text-ink-2" : "text-fg-2")}>{name}</span>
					<span class={cx("min-w-0 flex-1 truncate font-mono text-[10.5px]", paper ? "text-ink-5" : "text-fg-5")}>{dir}</span>
					<span class={cx("flex-none rounded-full px-[5px] text-[10px]", paper ? "bg-paper-fill text-ink-4" : "bg-hover-3 text-fg-4")}>{group.hits.length}</span>
				</button>
				{#if open}
					{#each group.hits as hit (hit.line)}
						<button
							type="button"
							class={cx("flex w-full items-baseline gap-[6px] rounded-[5px] border-none bg-transparent py-[2px] pl-[20px] pr-[4px] text-left", paper ? "hover:bg-paper" : "hover:bg-hover-2")}
							data-search-hit={`${group.path}:${hit.line}`}
							onclick={() => onopen(group.path, hit.line)}
						>
							<span class={cx("w-[30px] flex-none text-right font-mono text-[10.5px]", paper ? "text-ink-5" : "text-fg-6")}>{hit.line}</span>
							<span class={cx("min-w-0 flex-1 truncate font-mono text-[11.5px]", paper ? "text-ink-3" : "text-fg-3")}>
								{#each splitMatch(hit.text, searchedFor) as part, index (index)}{#if part.hit}<mark class={cx("rounded-[2px]", paper ? "bg-paper-amber/40 text-ink" : "bg-amber/30 text-fg")}>{part.text}</mark>{:else}{part.text}{/if}{/each}
							</span>
						</button>
					{/each}
				{/if}
			</div>
		{/each}
	</div>
</div>
