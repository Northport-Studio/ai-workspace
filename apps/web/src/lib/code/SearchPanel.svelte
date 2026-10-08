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
			class={cx("w-full rounded-control border px-[7px] py-[5px] font-mono text-small outline-none", paper ? "border-line-strong bg-surface text-fg focus:border-accent" : "border-line bg-surface text-fg focus:border-accent")}
			oninput={(event) => oninput(event.currentTarget.value)}
			onkeydown={(event) => {
				if (event.key === "Enter") {
					event.preventDefault();
					onsubmit();
				}
			}}
		/>
		<div class={cx("flex min-h-[22px] items-center gap-[6px] px-[2px] pt-[4px] text-small", paper ? "text-fg-muted" : "text-fg-muted")} aria-live="polite">
			{#if searching}
				<Spinner size={10} />Searching…
			{:else if error}
				<span class={paper ? "text-danger-text" : "text-danger-text"}>{error}</span>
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
				<button type="button" class={cx("flex w-full items-center gap-[4px] rounded-control border-none bg-transparent px-[4px] py-[3px] text-left", paper ? "hover:bg-surface" : "hover:bg-surface-hover")} title={group.path} onclick={() => fold(group.path)}>
					<Icon name={open ? "chevron-down" : "chevron-right"} size={11} class={cx("flex-none", paper ? "text-fg-muted" : "text-fg-muted")} />
					<span class={cx("flex-none font-mono text-small font-semibold", paper ? "text-fg" : "text-fg")}>{name}</span>
					<span class={cx("min-w-0 flex-1 truncate font-mono text-small", paper ? "text-fg-muted" : "text-fg-muted")}>{dir}</span>
					<span class={cx("flex-none rounded-full px-[5px] text-small", paper ? "bg-surface-hover text-fg-muted" : "bg-surface-active text-fg-muted")}>{group.hits.length}</span>
				</button>
				{#if open}
					{#each group.hits as hit (hit.line)}
						<button
							type="button"
							class={cx("flex w-full items-baseline gap-[6px] rounded-control border-none bg-transparent py-[2px] pl-[20px] pr-[4px] text-left", paper ? "hover:bg-surface" : "hover:bg-surface-hover")}
							data-search-hit={`${group.path}:${hit.line}`}
							onclick={() => onopen(group.path, hit.line)}
						>
							<span class={cx("w-[30px] flex-none text-right font-mono text-small", paper ? "text-fg-muted" : "text-fg-muted")}>{hit.line}</span>
							<span class={cx("min-w-0 flex-1 truncate font-mono text-small", paper ? "text-fg-muted" : "text-fg-muted")}>
								{#each splitMatch(hit.text, searchedFor) as part, index (index)}{#if part.hit}<mark class={cx("rounded-control", paper ? "bg-warn-bg text-fg" : "bg-warn-bg text-fg")}>{part.text}</mark>{:else}{part.text}{/if}{/each}
							</span>
						</button>
					{/each}
				{/if}
			</div>
		{/each}
	</div>
</div>
