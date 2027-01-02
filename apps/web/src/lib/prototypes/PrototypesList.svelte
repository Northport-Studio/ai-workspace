<!--
	The prototypes of a project as cards (A44): each with its picture, its name, where it stands, its rounds and
	screens and when it changed. Right-click holds what can be done with one. Stateless: the page passes
	`PrototypesListState`'s shown rows and builds each card's address.
-->
<script lang="ts">
	import { ContextMenu, EmptyState, Icon, Skeleton, type ContextMenuItem } from "@yard/shared/ui";
	import { rowWhen, type PrototypeRow } from "./prototypes-list.svelte.ts";

	export type PrototypeAction = "open" | "browser" | "copy" | "files" | "trash";

	interface Props {
		rows: readonly PrototypeRow[];
		/** A card's page. */
		href: (row: PrototypeRow) => string;
		loading?: boolean;
		error?: string | null;
		/** The list is narrowed by the search. */
		filtered?: boolean;
		now?: number;
		onaction?: (action: PrototypeAction, row: PrototypeRow) => void;
	}

	let { rows, href, loading = false, error = null, filtered = false, now = Date.now(), onaction }: Props = $props();

	const menu = (row: PrototypeRow): ContextMenuItem[] => [
		{ id: "open", label: "Open", icon: "arrow-right" },
		{ id: "browser", label: "Open in browser tab", icon: "external-link" },
		{ id: "copy", label: "Copy link", icon: "link" },
		...(row.path ? ([{ id: "files", label: "Show in Files", icon: "folder" }, { id: "line", separator: true }, { id: "trash", label: "Move to Trash", icon: "trash-2", danger: true }] satisfies ContextMenuItem[]) : []),
	];
</script>

{#if error && !rows.length}
	<div class="p-alert danger" role="alert"><div class="p-alert-title">The prototypes could not be read</div><div>{error}</div></div>
{:else if loading && !rows.length}
	<div class="cards" aria-busy="true">
		{#each [1, 2, 3, 4] as n (n)}<div class="card"><Skeleton width="100%" height="150px" /><Skeleton width="60%" height="14px" /></div>{/each}
	</div>
{:else if !rows.length}
	<EmptyState size="page" title={filtered ? "No prototype matches" : "No prototypes yet"} icon="pen-tool">
		{#if filtered}
			Try other words.
		{:else}
			A prototype shows a change before anyone builds it: screens you can look at, comment on and send back for another round. Ask an agent in Chat, for example “prototype bulk select on the assets page”.
		{/if}
	</EmptyState>
{:else}
	<ul class="cards" data-prototypes-list={rows.length}>
		{#each rows as row (row.id)}
			<li>
				<ContextMenu items={menu(row)} label="Actions for {row.title}" class="target" onselect={(id) => onaction?.(id as PrototypeAction, row)}>
					<a class="card" href={href(row)} data-prototype-row={row.key}>
						<span class="thumb">
							{#if row.image}<img src={row.image} alt="" />{:else}<Icon name={row.broken ? "triangle-alert" : "pen-tool"} />{/if}
						</span>
						<span class="title">
							<span class="p-ell">{row.title}</span>
							{#if row.state}<span class="p-badge {row.state.tone}" data-prototype-state>{row.state.label}</span>{/if}
						</span>
						<span class="p-c3 p-sm p-ell">{row.broken ?? row.meta}</span>
						<span class="p-c3 p-sm p-ell">{rowWhen(row, now)}</span>
					</a>
				</ContextMenu>
			</li>
		{/each}
	</ul>
{/if}

<style>
	.cards {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
		gap: 20px;
		padding: 0;
		margin: 0;
		list-style: none;
	}
	.cards > li {
		min-width: 0;
	}
	.cards :global(.target) {
		border-radius: var(--r-3);
	}
	.card {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
		/* A card with less to say is as tall as the others: what is read later moves nothing. */
		min-height: 224px;
		color: var(--text);
		text-decoration: none;
		border-radius: var(--r-3);
	}
	.thumb {
		display: grid;
		place-items: center;
		aspect-ratio: 16 / 10;
		margin-bottom: 6px;
		border-radius: var(--r-3);
		overflow: hidden;
		background: var(--sunken);
		color: var(--text-3);
		box-shadow: 0 0 0 1px var(--line);
	}
	.card:hover .thumb {
		box-shadow: 0 0 0 1px var(--line-strong), var(--shadow-2);
	}
	.thumb img {
		display: block;
		width: 100%;
		height: 100%;
		min-height: 0;
		object-fit: cover;
		object-position: top;
	}
	.title {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
		font-weight: 500;
	}
	.title .p-ell {
		flex: 1;
		min-width: 0;
	}
	.title .p-badge {
		flex: none;
		font-weight: 400;
	}
	@media (max-width: 640px) {
		.cards {
			grid-template-columns: minmax(0, 1fr);
		}
		.card {
			min-height: 0;
		}
	}
</style>
