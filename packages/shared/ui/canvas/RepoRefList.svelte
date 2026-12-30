<script lang="ts" module>
	import type { StatusTone } from "../Status.svelte";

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
		/** Short states: Draft, Conflicts, Checks failing. */
		tags?: { label: string; tone: StatusTone }[];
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
	import Spinner from "../Spinner.svelte";
	import Status from "../Status.svelte";
	import Tag from "../Tag.svelte";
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
		<label data-field="inset" class="flex flex-none items-center gap-2 border-b border-line px-[14px] py-2">
			<Icon name="search" size={16} class="flex-none text-(--text-2)" />
			<input
				type="text"
				aria-label="Search {noun}"
				autocomplete="off"
				spellcheck="false"
				value={query}
				placeholder="Search {noun}…"
				class="min-w-0 flex-1 border-none bg-transparent p-0 text-(length:--text-md)/(--lh) text-fg placeholder:text-(--text-2)"
				oninput={(event) => onquery?.(event.currentTarget.value)}
			/>
			{#if loading}<Spinner size={14} />{:else}<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">{rows.length}</span>{/if}
		</label>
	{/if}

	<ul class="m-0 flex min-h-0 flex-1 list-none flex-col gap-0.5 overflow-y-auto overscroll-contain p-1.5" aria-label={noun} aria-busy={loading}>
		{#each rows as row (row.id)}
			{@const expanded = open === row.id}
			<li class={cx("flex flex-col gap-2 rounded-(--r-2) px-2.5 py-2", expanded ? "bg-(--hover)" : "hover:bg-(--hover)")} data-repo-ref={row.id}>
				<div class="flex items-start gap-2.5">
					<Icon name={row.number === undefined ? "branch" : "pull-request"} size={16} class="mt-0.5 flex-none text-(--text-2)" />
					<div class="flex min-w-0 flex-1 flex-col gap-1">
						<div class="flex min-w-0 items-center gap-1.5">
							{#if row.number !== undefined}<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">#{row.number}</span>{/if}
							{#if row.url}
								<a href={row.url} target="_blank" rel="noopener noreferrer" class={cx("min-w-0 truncate text-(length:--text-md)/(--lh) font-medium text-fg hover:underline", row.number === undefined && "font-mono text-(length:--text-sm)/(--lh)")}>{row.title}</a>
							{:else}
								<span class={cx("min-w-0 truncate", row.number === undefined ? "font-mono text-(length:--text-sm)/(--lh)" : "text-(length:--text-md)/(--lh) font-medium")}>{row.title}</span>
							{/if}
							{#if row.current}<Tag>Current</Tag>{/if}
						</div>
						{#if row.branch || row.meta || row.tags?.length}
							<div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-(length:--text-sm)/(--lh) text-(--text-2)">
								{#if row.branch}<span class="min-w-0 truncate font-mono text-(length:--text-sm)/(--lh)">{row.branch}</span>{/if}
								{#if row.meta}<span class="min-w-0 truncate">{row.meta}</span>{/if}
								{#each row.tags ?? [] as tag (tag.label)}<Status label={tag.label} tone={tag.tone} />{/each}
							</div>
						{/if}
						{#if row.blocked}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-repo-ref-blocked>{row.blocked}</span>{/if}
					</div>
					<Button variant="secondary" size="sm" class="flex-none" disabled={!!row.blocked} title={row.blocked} onclick={() => onopen(expanded ? null : row.id)}>New project from this</Button>
				</div>
				{#if expanded}
					<div class="flex flex-wrap items-center gap-1.5 pl-[26px]" role="group" aria-label="What the new project is for">
						{#each intentsOf(row) as intent (intent.id)}
							<Button variant="secondary" size="sm" onclick={() => onstart(row.id, intent.id)}><span data-repo-ref-intent={intent.id}>{intent.label}</span></Button>
						{/each}
					</div>
				{/if}
			</li>
		{:else}
			<li class="flex items-center gap-2 px-2.5 py-3 text-(length:--text-sm)/(--lh) text-(--text-2)">
				{#if loading}<Spinner size={14} />Reading the {noun}…{:else if query.trim()}Nothing matches “{query.trim()}”.{:else if !error}{emptyText ?? `No ${noun}.`}{/if}
			</li>
		{/each}
	</ul>

	{#if error}
		<span role="alert" class="flex-none break-words border-t border-line px-[14px] py-2 text-(length:--text-sm)/(--lh) text-danger-text">{error}</span>
	{/if}
	{#if footnote}
		<span class="flex-none border-t border-line px-[14px] py-2 text-(length:--text-sm)/(--lh) text-(--text-2)">{footnote}</span>
	{/if}
</div>
