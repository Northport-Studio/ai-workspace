<script lang="ts" module>
	export interface DocsListRow {
		key: string;
		title: string;
		href: string;
		/** Where it is kept: `.yard/docs/recorder-spec.ydoc`. */
		path: string;
		/** "2h", "3d". */
		updated: string;
		/** The item it was drafted in (`SHED-41`). */
		madeBy: string | null;
		/** Its project, in the `all` scope. */
		project?: string;
		broken?: boolean;
	}
</script>

<script lang="ts">
	/*
	 * The Docs app's list (plan §2.2): one row per doc with where it is kept, when it changed and the item it was
	 * drafted in; "No docs in Shed yet" with New doc when there are none. Stateless.
	 */
	import { Button, EmptyState, Icon, Spinner } from "@yard/shared/ui";

	interface Props {
		rows: DocsListRow[];
		loaded: boolean;
		/** "Shed", or "All projects". */
		where: string;
		/** Something is searched for: an empty list says so. */
		query?: string;
		onnew?: () => void;
	}

	let { rows, loaded, where, query = "", onnew }: Props = $props();
</script>

{#if !loaded}
	<div class="wait"><Spinner size={18} /></div>
{:else if !rows.length}
	<EmptyState size="page" icon="file-text" title={query ? `No docs match “${query}”` : `No docs in ${where} yet`} data={{ "data-docs-empty": "" }}>
		{query ? "Try another word, or clear the search." : "A doc is a page your team and agents write together: specs, plans, notes."}
		{#snippet action()}
			{#if onnew && !query}<Button variant="primary" icon="square-pen" onclick={onnew}>New doc</Button>{/if}
		{/snippet}
	</EmptyState>
{:else}
	<nav class="p-list docs" aria-label="Docs" data-docs-list>
		{#each rows as row (row.key)}
			<a class="p-row tall" href={row.href}>
				<Icon name={row.broken ? "circle-alert" : "file-text"} class="p-i" />
				<span class="p-row-main">
					<span class="title">{row.title}</span>
					<span class="p-row-sub">{row.project ? `${row.project} · ` : ""}{row.path}</span>
				</span>
				{#if row.madeBy}<span class="p-chip" data-type="issue"><Icon name="circle-dot" class="p-i sm" /><span class="p-chip-id">{row.madeBy}</span></span>{/if}
				<span class="p-row-meta">{row.updated}</span>
			</a>
		{/each}
	</nav>
{/if}

<style>
	.wait {
		display: grid;
		place-items: center;
		padding: var(--s6);
	}
	.docs {
		padding: var(--s2) var(--s3);
	}
	.docs .p-row {
		color: inherit;
		text-decoration: none;
		border-radius: var(--r-2);
	}
	.title {
		font-weight: 500;
	}
</style>
