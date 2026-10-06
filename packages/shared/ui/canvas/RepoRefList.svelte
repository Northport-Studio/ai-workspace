<script lang="ts" module>
	import type { PillTone } from "../Pill.svelte";

	/** One pull request or branch in a repo block's window. */
	export interface RepoRefRow {
		id: string;
		/** The pull request's title, or the branch name. */
		title: string;
		/** The branch: shown under a pull request's title. */
		branch?: string;
		/** A pull request's number. */
		number?: number;
		/** Author, target branch, age: one muted line. */
		meta?: string;
		/** The pull request on GitHub. */
		url?: string;
		/** Short states in mono: draft, conflicts, checks failing. */
		tags?: { label: string; tone: PillTone }[];
		/** The branch the workspace reads the repository at. */
		current?: boolean;
		/** Why no project can start from this row (a fork's pull request); the button is off and this says why. */
		blocked?: string;
	}

	export interface RepoRefIntent {
		id: string;
		label: string;
	}
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import Pill from "../Pill.svelte";
	import Spinner from "../Spinner.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		/** What is listed, for the search field and the empty line: "pull requests", "branches". */
		noun: string;
		rows: RepoRefRow[];
		/** What "New project from this" offers on a row. */
		intentsOf: (row: RepoRefRow) => RepoRefIntent[];
		loading?: boolean;
		error?: string | null;
		/** Show the search field. */
		searchable?: boolean;
		query?: string;
		/** The row whose intents are showing. */
		open?: string | null;
		/** What the list says when there is nothing in it. */
		emptyText?: string;
		/** A line under the list. */
		footnote?: string;
		onquery?: (value: string) => void;
		onopen: (id: string | null) => void;
		onstart: (rowId: string, intent: string) => void;
	}

	let { noun, rows, intentsOf, loading = false, error = null, searchable = false, query = "", open = null, emptyText, footnote, onquery, onopen, onstart }: Props = $props();
</script>

<div class="flex min-h-0 flex-1 flex-col text-fg" data-repo-refs={noun}>
	{#if searchable}
		<label class="flex flex-none items-center gap-[8px] border-b border-line px-[14px] py-[9px]">
			<Icon name="search" size={13} class="flex-none text-fg-4" />
			<input
				type="text"
				aria-label="Search {noun}"
				autocomplete="off"
				spellcheck="false"
				value={query}
				placeholder="Search {noun}…"
				class="min-w-0 flex-1 border-none bg-transparent p-0 text-[12.5px] text-fg outline-none placeholder:text-fg-5"
				oninput={(event) => onquery?.(event.currentTarget.value)}
			/>
			{#if loading}<Spinner size={10} />{:else}<span class="flex-none font-mono text-[10px] text-fg-5">{rows.length}</span>{/if}
		</label>
	{/if}

	<ul class="m-0 flex min-h-0 flex-1 list-none flex-col gap-[2px] overflow-y-auto overscroll-contain p-[6px]" aria-label={noun} aria-busy={loading}>
		{#each rows as row (row.id)}
			{@const expanded = open === row.id}
			<li class={cx("flex flex-col gap-[8px] rounded-[8px] px-[10px] py-[9px]", expanded ? "bg-hover-2" : "hover:bg-hover")} data-repo-ref={row.id}>
				<div class="flex items-start gap-[10px]">
					<Icon name="branch" size={13} class={cx("mt-[2px] flex-none", row.current ? "text-accent-text" : "text-fg-5")} />
					<div class="flex min-w-0 flex-1 flex-col gap-[3px]">
						<div class="flex min-w-0 items-center gap-[6px]">
							{#if row.number !== undefined}<span class="flex-none font-mono text-[11.5px] text-fg-4">#{row.number}</span>{/if}
							{#if row.url}
								<a href={row.url} target="_blank" rel="noopener noreferrer" class={cx("min-w-0 truncate text-[13px] text-fg hover:underline", row.number === undefined && "font-mono text-[12px]")}>{row.title}</a>
							{:else}
								<span class={cx("min-w-0 truncate text-[13px]", row.number === undefined && "font-mono text-[12px]")}>{row.title}</span>
							{/if}
							{#if row.current}<span class="flex-none font-mono text-[10px] text-accent-text">current</span>{/if}
						</div>
						{#if row.branch || row.meta || row.tags?.length}
							<div class="flex min-w-0 flex-wrap items-center gap-x-[8px] gap-y-[4px] text-[11.5px] text-fg-4">
								{#if row.branch}<span class="min-w-0 truncate font-mono text-[11px]">{row.branch}</span>{/if}
								{#if row.meta}<span class="min-w-0 truncate">{row.meta}</span>{/if}
								{#each row.tags ?? [] as tag (tag.label)}<Pill tone={tag.tone}>{tag.label}</Pill>{/each}
							</div>
						{/if}
						{#if row.blocked}<span class="text-[11.5px] leading-[1.4] text-fg-4" data-repo-ref-blocked>{row.blocked}</span>{/if}
					</div>
					<Button variant={expanded ? "soft" : "outline"} size="xs" class="flex-none" disabled={!!row.blocked} title={row.blocked} onclick={() => onopen(expanded ? null : row.id)}>New project from this</Button>
				</div>
				{#if expanded}
					<div class="flex flex-wrap items-center gap-[6px] pl-[23px]" role="group" aria-label="What the new project is for">
						{#each intentsOf(row) as intent (intent.id)}
							<Button variant="soft" size="xs" onclick={() => onstart(row.id, intent.id)}><span data-repo-ref-intent={intent.id}>{intent.label}</span></Button>
						{/each}
					</div>
				{/if}
			</li>
		{:else}
			<li class="flex items-center gap-[8px] px-[10px] py-[12px] text-[12.5px] text-fg-4">
				{#if loading}<Spinner size={10} />Reading the {noun}…{:else if query.trim()}Nothing matches “{query.trim()}”.{:else if !error}{emptyText ?? `No ${noun}.`}{/if}
			</li>
		{/each}
	</ul>

	{#if error}
		<span role="alert" class="flex-none break-words border-t border-line px-[14px] py-[8px] text-[12px] leading-[1.4] text-red-text">{error}</span>
	{/if}
	{#if footnote}
		<span class="flex-none border-t border-line px-[14px] py-[8px] text-[11.5px] leading-[1.45] text-fg-4">{footnote}</span>
	{/if}
</div>
