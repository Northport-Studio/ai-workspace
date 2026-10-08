<script lang="ts">
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		/** Branches that match the search, in the order to show them. */
		branches: string[];
		/** The branch that is checked out. */
		current: string;
		/** The list is still being fetched. */
		loading?: boolean;
		/** Show the search field: the repository has more branches than fit at a glance. */
		searchable?: boolean;
		query?: string;
		/** The branch being checked out right now; its row shows a spinner and nothing else can be picked. */
		busy?: string | null;
		/** Why the list could not be read, or why the last switch did not work. */
		error?: string | null;
		onquery?: (value: string) => void;
		onpick: (branch: string) => void;
	}

	let { branches, current, loading = false, searchable = false, query = "", busy = null, error = null, onquery, onpick }: Props = $props();

	let list = $state<HTMLDivElement>();

	const rows = () => (list ? [...list.querySelectorAll<HTMLElement>("[data-branch]")] : []);

	/** Arrow keys walk the rows, from the search field too. */
	function keydown(event: KeyboardEvent) {
		if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
		const all = rows();
		if (all.length === 0) return;
		event.preventDefault();
		const at = all.indexOf(document.activeElement as HTMLElement);
		const next = event.key === "Home" ? 0 : event.key === "End" ? all.length - 1 : event.key === "ArrowDown" ? (at + 1) % all.length : at <= 0 ? all.length - 1 : at - 1;
		all[next]?.focus();
	}

	function searchKey(event: KeyboardEvent) {
		if (event.key !== "Enter") return;
		event.preventDefault();
		// Enter takes the only match, or the one typed in full.
		const hit = branches.length === 1 ? branches[0] : branches.find((branch) => branch === query.trim());
		if (hit && !busy) onpick(hit);
	}
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="flex flex-col text-fg" onkeydown={keydown} data-branch-picker>
	{#if searchable}
		<label class="flex items-center gap-[8px] border-b border-line px-[11px] py-[9px]">
			<Icon name="search" size={13} class="flex-none text-fg-muted" />
			<input
				type="text"
				aria-label="Search branches"
				autocomplete="off"
				spellcheck="false"
				value={query}
				placeholder="Search branches…"
				class="min-w-0 flex-1 border-none bg-transparent p-0 font-mono text-small text-fg outline-none placeholder:font-sans placeholder:text-fg-muted"
				oninput={(event) => onquery?.(event.currentTarget.value)}
				onkeydown={searchKey}
			/>
			{#if loading}<Spinner size={10} />{:else}<span class="flex-none font-mono text-small text-fg-muted">{branches.length}</span>{/if}
		</label>
	{/if}

	<!-- With nothing to list and a reason why, the reason below is all there is to show. -->
	<div bind:this={list} role="listbox" aria-label="Branches" aria-busy={loading} class={cx("max-h-[min(264px,45vh)] flex-col gap-[1px] overflow-y-auto overscroll-contain p-[5px]", branches.length === 0 && error && !loading && !query.trim() ? "hidden" : "flex")}>
		{#each branches as branch (branch)}
			{@const checked = branch === current}
			<button
				type="button"
				role="option"
				aria-selected={checked}
				data-branch={branch}
				disabled={busy !== null}
				class={cx("flex items-center gap-[8px] rounded-control border-none bg-transparent px-[8px] py-[7px] text-left outline-none hover:bg-surface-active focus-visible:bg-surface-active disabled:hover:bg-transparent", busy !== null && busy !== branch && "opacity-50")}
				onclick={() => onpick(branch)}
			>
				<Icon name="branch" size={12} class={cx("flex-none", checked ? "text-accent-text" : "text-fg-muted")} />
				<span class="min-w-0 flex-1 truncate font-mono text-small">{branch}</span>
				{#if busy === branch}
					<Spinner size={10} />
				{:else if checked}
					<span class="flex-none font-mono text-small text-accent-text">current</span>
				{/if}
			</button>
		{:else}
			<span class="flex items-center gap-[8px] px-[8px] py-[10px] text-small text-fg-muted">
				{#if loading}<Spinner size={10} />Reading the branches…{:else if query.trim()}No branch matches “{query.trim()}”.{:else if !error}This repository has no branches yet.{/if}
			</span>
		{/each}
	</div>

	{#if error}
		<span role="alert" class="break-words border-line px-[11px] py-[8px] text-small text-danger-text [&:not(:first-child)]:border-t">{error}</span>
	{/if}
	<span class="border-t border-line px-[11px] py-[7px] text-small text-fg-muted">The workspace reads this branch from now on. New projects start from it.</span>
</div>
