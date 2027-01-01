<!--
	The prototypes of a project as tiles (A44): each with its picture, its title, its rounds and screens, and where it
	is kept (a `.yproto` bundle, or still a block of the canvas). Stateless: the page passes `PrototypesListState`'s
	shown rows and builds each row's address.
-->
<script lang="ts">
	import { EmptyState, Icon, Skeleton } from "@yard/shared/ui";
	import { rowWhen, type PrototypeRow } from "./prototypes-list.svelte.ts";

	interface Props {
		rows: readonly PrototypeRow[];
		/** A row's page. */
		href: (row: PrototypeRow) => string;
		loading?: boolean;
		error?: string | null;
		/** The list is narrowed by the filter or the search. */
		filtered?: boolean;
		now?: number;
	}

	let { rows, href, loading = false, error = null, filtered = false, now = Date.now() }: Props = $props();
</script>

{#if error}
	<div class="p-alert danger" role="alert"><div class="p-alert-title">The prototypes could not be read</div><div>{error}</div></div>
{:else if loading && !rows.length}
	<div class="p-protos tiles" aria-busy="true">
		{#each [1, 2, 3, 4] as n (n)}<div class="p-proto"><Skeleton width="100%" height="120px" /><Skeleton width="60%" height="14px" /></div>{/each}
	</div>
{:else if !rows.length}
	<EmptyState title={filtered ? "No prototype matches" : "No prototypes yet"} icon="pen-tool">
		{#if filtered}
			Clear the search or pick All to see every prototype.
		{:else}
			A prototype is a `.yproto` in the project's `.yard/prototypes` folder: screens, a video and a voice-over in rounds. Ask an agent for one from an item.
		{/if}
	</EmptyState>
{:else}
	<ul class="p-protos tiles" data-prototypes-list={rows.length}>
		{#each rows as row (row.source + row.id)}
			<li>
				<a class="p-proto" href={href(row)} data-prototype-row={row.key} data-source={row.source}>
					<span class="p-proto-thumb thumb">
						{#if row.image}
							<img src={row.image} alt="" loading="lazy" />
						{:else}
							<span class="none"><Icon name={row.broken ? "triangle-alert" : "pen-tool"} /></span>
						{/if}
					</span>
					<span class="p-proto-title">
						<Icon name="pen-tool" size="sm" />
						<span class="p-ell">{row.title}</span>
						{#if row.source === "canvas"}<span class="p-badge outline" title="Still a block of the canvas; it becomes a .yproto when the project is moved">Canvas</span>{/if}
						{#if row.archived}<span class="p-badge outline">Archived</span>{/if}
					</span>
					<span class="p-proto-meta">{row.broken && row.broken !== "broken" ? row.broken : row.meta}</span>
					{#if rowWhen(row, now)}<span class="p-proto-meta">{rowWhen(row, now)}</span>{/if}
				</a>
			</li>
		{/each}
	</ul>
{/if}

<style>
	.tiles {
		grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
		gap: 16px;
		padding: 0;
		margin: 0;
		list-style: none;
	}
	.thumb {
		background: var(--sunken);
		position: relative;
	}
	.thumb img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
		object-position: top;
	}
	.none {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		color: var(--text-3);
	}
</style>
