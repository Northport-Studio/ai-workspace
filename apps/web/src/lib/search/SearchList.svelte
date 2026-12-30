<script lang="ts">
	/*
	 * The rows search found, in the same table as Files (`ListTable` and `ListRow`): Search lists them, and Files lists
	 * them under its own rows ("Found inside files") with the "Files" kinds selected. Each row opens the thing, says
	 * where the match is, shows its Linked count (which opens the Linked panel beside the list), and has the row actions
	 * Files rows have (`resultActions`): Open, Linked and comments, Copy link, Download for a file.
	 */
	import type { SearchResult } from "@yard/shared/contract";
	import { Button, Icon, ListRow, ListTable, Menu, MenuItem, type ListItem, type MenuPoint } from "@yard/shared/ui";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { resultActions, type ResultActionId } from "./result-actions.ts";
	import { entityHref } from "@yard/shared/entity";
	import { resultKind, snippetParts } from "./search.svelte.ts";

	interface Props {
		results: SearchResult[];
		base: string;
		projectSlug?: (id: string) => string | undefined;
		/** The row whose Linked panel is open. */
		linked?: string | null;
		onlinked?: (result: SearchResult) => void;
		/** A row action other than Open and Linked (those the list does itself). */
		onaction?: (id: Exclude<ResultActionId, "open" | "linked">, result: SearchResult) => void;
		onopen?: (href: string) => void;
		searching?: boolean;
		more?: boolean;
		onmore?: () => void;
		empty?: string;
	}

	let { results, base, projectSlug, linked = null, onlinked, onaction, onopen, searching = false, more = false, onmore, empty = "Nothing found." }: Props = $props();

	const COLUMNS = "minmax(0,1fr) 140px 96px 112px";
	const byRef = $derived(new Map(results.map((result) => [result.ref, result])));
	let menu = $state<{ ref: string; anchor: HTMLElement; point?: MenuPoint } | null>(null); // ui-state: the row menu that is open
	const menuResult = $derived(menu ? byRef.get(menu.ref) : undefined);

	function act(id: ResultActionId, result: SearchResult) {
		menu = null;
		if (id === "open") onopen?.(entityHref(result.ref, base, { projectSlug }));
		else if (id === "linked") onlinked?.(result);
		else onaction?.(id, result);
	}
</script>

{#snippet name(item: ListItem)}
	{@const result = byRef.get(item.id)!}
	<a class="flex min-w-0 flex-1 items-start gap-2 py-1.5 no-underline" href={entityHref(result.ref, base, { projectSlug })} data-list-title>
		<Icon name={resultKind(result).icon} size={16} class="mt-0.5 flex-none text-(--text-2)" />
		<span class="flex min-w-0 flex-col gap-0.5">
			<span class="truncate text-(length:--text-md)/(--lh) font-medium text-fg">{result.title || "Untitled"}</span>
			{#if result.snippet}
				<span class="line-clamp-2 text-(length:--text-sm)/(--lh) font-normal text-(--text-2)" data-search-snippet>
					{#each snippetParts(result.snippet) as part, i (i)}{#if part.match}<mark class="bg-transparent font-semibold text-fg">{part.text}</mark>{:else}{part.text}{/if}{/each}
				</span>
			{/if}
		</span>
	</a>
{/snippet}

{#snippet cells(item: ListItem)}
	{@const result = byRef.get(item.id)!}
	<span class="truncate text-(--text-2)" data-search-kind>{resultKind(result).label}{result.by ? ` · ${result.by}` : ""}</span>
	{#if onlinked}
		<span><Button variant="ghost" size="xs" pressed={linked === result.ref} onclick={(event) => (event.stopPropagation(), onlinked?.(result))} data-search-linked={result.links}>{result.links} linked</Button></span>
	{:else}
		<span class="text-(--text-2)" data-search-linked={result.links}>{result.links} linked</span>
	{/if}
{/snippet}

{#snippet sub(item: ListItem)}
	{@const result = byRef.get(item.id)!}
	{resultKind(result).label} · {result.links} linked
{/snippet}

{#if results.length}
	<ListTable label="Results" columns={COLUMNS} heads={[{ label: "Name" }, { label: "Kind" }, { label: "Linked" }, { label: "Edited", end: true }]} data={{ "data-search-list": "" }}>
		{#each results as result, at (result.ref)}
			<ListRow
				item={{ id: result.ref, title: result.title || "Untitled", icon: resultKind(result).icon }}
				columns={COLUMNS}
				href={entityHref(result.ref, base, { projectSlug })}
				tabbable={at === 0}
				selected={linked === result.ref}
				onopen={() => onopen?.(entityHref(result.ref, base, { projectSlug }))}
				{name}
				{cells}
				{sub}
				end={relativeTime(result.updatedAt)}
				onmenu={(anchor, point) => (menu = { ref: result.ref, anchor, point })}
				menuOpen={menu?.ref === result.ref}
				data={{ "data-search-result": result.ref }}
			/>
		{/each}
		{#snippet foot()}
			<span>{results.length} {results.length === 1 ? "result" : "results"}</span>
			{#if more && onmore}<Button variant="ghost" size="xs" onclick={onmore} data-search-more>Show more</Button>{/if}
		{/snippet}
	</ListTable>
{:else}
	<p class="m-0 rounded-(--r-3) border border-line bg-(--panel) px-4 py-4 text-(length:--text-md)/(--lh) text-(--text-2)" data-search-empty={searching ? "searching" : ""}>{searching ? "Searching…" : empty}</p>
{/if}

{#if menu && menuResult}
	{@const result = menuResult}
	<Menu anchor={menu.anchor} point={menu.point} placement="bottom-end" width={228} label={`Actions for ${result.title || "Untitled"}`} onclose={() => (menu = null)}>
		{#each resultActions(result) as action (action.id)}
			{#if (action.id !== "linked" || onlinked) && (action.id === "open" || action.id === "linked" || onaction)}
				<MenuItem onselect={() => act(action.id, result)}><span data-result-action={action.id}>{action.label}</span></MenuItem>
			{/if}
		{/each}
	</Menu>
{/if}
