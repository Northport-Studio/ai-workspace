<script lang="ts">
	/* Draws the global palette (F40): Pane's Palette in every mode, its file finder in files mode. */
	import { FileFinder, Palette } from "@yard/shared/ui";
	import type { GlobalPalette } from "./palette.svelte.ts";

	interface Props {
		palette: GlobalPalette;
		/** Drawn in place (the catalog). */
		inline?: boolean;
	}

	let { palette, inline = false }: Props = $props();
</script>

{#if palette.mode === "files"}
	{#if palette.open || inline}
		<FileFinder
			variant="palette"
			open={palette.open || inline}
			{inline}
			query={palette.query}
			groups={palette.groups}
			loading={palette.loading}
			placeholder={palette.placeholder}
			onquery={(q) => palette.setQuery(q)}
			onpick={(id, { split }) => palette.select(id, { newTab: split })}
			onclose={() => palette.close()}
		/>
	{/if}
{:else}
	<Palette
		open={palette.open}
		{inline}
		query={palette.query}
		placeholder={palette.placeholder}
		scopes={palette.scopes}
		scope={palette.mode === "search" ? undefined : palette.mode}
		items={palette.items}
		loading={palette.loading}
		onSelect={(item, opts) => palette.select(item.id, opts)}
		onQuery={(q) => palette.setQuery(q)}
		onScope={(key) => palette.setScope(key)}
		onClose={() => palette.close()}
	>
		{#snippet empty()}
			{#if palette.mode === "search" && !palette.query}Type to search, or <kbd class="p-kbd">&gt;</kbd> commands, <kbd class="p-kbd">@</kbd> people, <kbd class="p-kbd">#</kbd> items{:else}No results{#if palette.query} for "{palette.query}"{/if}{/if}
		{/snippet}
	</Palette>
{/if}
