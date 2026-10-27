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
		/** A line under a branch's name: its last commit (`2 days ago · Fix the export`). */
		details?: Record<string, string>;
		/** Small tags after a branch's name: `default`, `PR #176`, `in a project`. */
		tags?: Record<string, string[]>;
		/**
		 * What leads each row: a branch icon, with `currentLabel` and a check on the right of the checked one (`branch`),
		 * or only a check before the checked one (`check`).
		 */
		marker?: "branch" | "check";
		/** What the checked row says. */
		currentLabel?: string;
		/** The line under the list; null for none. */
		hint?: string | null;
		onquery?: (value: string) => void;
		onpick: (branch: string) => void;
	}

	let { branches, current, loading = false, searchable = false, query = "", busy = null, error = null, details, tags, marker = "branch", currentLabel = "Current", hint = "The workspace reads this branch from now on. New projects start from it and merge into it.", onquery, onpick }: Props = $props();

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
		<label data-field="inset" class="flex items-center gap-2 border-b border-line px-3 py-2">
			<Icon name="search" size={16} class="flex-none text-fg-muted" />
			<input
				type="text"
				aria-label="Search branches"
				autocomplete="off"
				spellcheck="false"
				value={query}
				placeholder="Search branches…"
				class="min-w-0 flex-1 border-none bg-transparent p-0 font-mono text-small text-fg placeholder:font-sans placeholder:text-fg-muted"
				oninput={(event) => onquery?.(event.currentTarget.value)}
				onkeydown={searchKey}
			/>
			{#if loading}<Spinner size={14} />{:else}<span class="flex-none text-small text-fg-muted">{branches.length}</span>{/if}
		</label>
	{/if}

	<!-- With nothing to list and a reason why, the reason below is all there is to show. The listbox holds only options: what stands in for them sits outside it. -->
	{#if branches.length > 0}
		<div bind:this={list} role="listbox" aria-label="Branches" aria-busy={loading} class="flex max-h-[min(264px,45vh)] flex-col gap-px overflow-y-auto overscroll-contain p-1">
			{#each branches as branch (branch)}
				{@const checked = branch === current}
				{@const named = tags?.[branch] ?? []}
				<button
					type="button"
					role="option"
					aria-selected={checked}
					data-branch={branch}
					disabled={busy !== null}
					class={cx("flex min-h-8 items-center gap-2 rounded-control border-none px-2 py-1 text-left hover:bg-surface-hover focus-visible:bg-surface-hover disabled:hover:bg-transparent", checked ? "bg-surface-active" : "bg-transparent", busy !== null && busy !== branch && "opacity-50")}
					onclick={() => onpick(branch)}
				>
					{#if marker === "check"}
						<span class="grid w-4 flex-none place-items-center self-start pt-0.5 text-accent-text" aria-hidden="true">{#if checked && busy !== branch}<Icon name="check" size={14} />{/if}</span>
					{:else}
						<Icon name="branch" size={16} class="flex-none text-fg-muted" />
					{/if}
					<span class="flex min-w-0 flex-1 flex-col">
						<span class="flex min-w-0 items-center gap-1.5">
							<span class="min-w-0 truncate font-mono text-small">{branch}</span>
							{#each named as tag (tag)}<span class="inline-flex h-5 flex-none items-center rounded-control border border-line px-1.5 text-small text-fg-muted" data-branch-tag={tag}>{tag}</span>{/each}
						</span>
						{#if details?.[branch]}<span class="min-w-0 truncate text-small text-fg-muted">{details[branch]}</span>{/if}
					</span>
					{#if busy === branch}
						<Spinner size={14} />
					{:else if checked && marker === "branch"}
						<span class="flex flex-none items-center gap-1 text-small text-fg-muted"><Icon name="check" size={16} />{currentLabel}</span>
					{/if}
				</button>
			{/each}
		</div>
	{:else if !(error && !loading && !query.trim())}
		<span class="flex items-center gap-2 px-3 py-3.5 text-small text-fg-muted">
			{#if loading}<Spinner size={14} />Reading the branches…{:else if query.trim()}No branch matches “{query.trim()}”.{:else}This repository has no branches yet.{/if}
		</span>
	{/if}

	{#if error}
		<span role="alert" class="break-words border-line px-3 py-2 text-small text-danger-text [&:not(:first-child)]:border-t">{error}</span>
	{/if}
	{#if hint}<span class="border-t border-line px-3 py-2 text-small text-fg-muted">{hint}</span>{/if}
</div>
