<script lang="ts">
	/*
	 * The rows search found: Search lists them, and Files lists them under its own rows ("Found in files") with the
	 * "Files" kinds selected. Each row opens the thing, says where the match is, and shows its Linked count; the count
	 * opens the Linked panel beside the list.
	 */
	import type { SearchResult } from "@yard/shared/contract";
	import { Button, Icon } from "@yard/shared/ui";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { resultHref, resultKind, snippetParts } from "./search.svelte.ts";

	interface Props {
		results: SearchResult[];
		base: string;
		projectSlug?: (id: string) => string | undefined;
		/** The row whose Linked panel is open. */
		linked?: string | null;
		onlinked?: (result: SearchResult) => void;
		searching?: boolean;
		more?: boolean;
		onmore?: () => void;
		empty?: string;
	}

	let { results, base, projectSlug, linked = null, onlinked, searching = false, more = false, onmore, empty = "Nothing found." }: Props = $props();
</script>

<ul class="flex flex-col divide-y divide-line rounded-panel border border-line bg-surface" data-search-list>
	{#each results as result (result.ref)}
		{@const kind = resultKind(result)}
		<li class="flex items-start gap-3 px-4 py-3" data-search-result={result.ref}>
			<Icon name={kind.icon} class="mt-0.5 flex-none text-fg-muted" />
			<a class="flex min-w-0 flex-1 flex-col gap-0.5" href={resultHref(result, base, projectSlug)}>
				<span class="truncate text-body font-medium text-fg">{result.title || "Untitled"}</span>
				{#if result.snippet}
					<span class="line-clamp-2 text-small text-fg-muted" data-search-snippet>
						{#each snippetParts(result.snippet) as part, i (i)}{#if part.match}<mark class="bg-transparent font-semibold text-fg">{part.text}</mark>{:else}{part.text}{/if}{/each}
					</span>
				{/if}
				<span class="text-small text-fg-muted">{kind.label}{result.by ? ` · ${result.by}` : ""} · {relativeTime(result.updatedAt)}</span>
			</a>
			{#if onlinked}
				<Button variant="ghost" size="sm" class="flex-none" pressed={linked === result.ref} onclick={() => onlinked?.(result)} data-search-linked={result.links}>{result.links} linked</Button>
			{:else}
				<span class="flex-none text-small text-fg-muted" data-search-linked={result.links}>{result.links} linked</span>
			{/if}
		</li>
	{:else}
		<li class="px-4 py-4 text-body text-fg-muted" data-search-empty>{searching ? "Searching…" : empty}</li>
	{/each}
	{#if more && onmore}
		<li class="px-4 py-2"><Button variant="ghost" size="sm" onclick={onmore} data-search-more>Show more</Button></li>
	{/if}
</ul>
