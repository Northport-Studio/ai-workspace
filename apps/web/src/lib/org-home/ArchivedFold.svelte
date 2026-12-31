<script lang="ts">
	/* The org's archived projects (plan O3), folded under the cards: each with when it was archived and Recover. Stateless. */
	import { timeAgo } from "@yard/shared";
	import { Alert, Button, Icon, Skeleton } from "@yard/shared/ui";
	import type { ProjectDto } from "#lib/project/project-context.svelte.ts";

	interface Props {
		open: boolean;
		loaded: boolean;
		archived: ProjectDto[];
		error: string | null;
		/** The project being recovered. */
		busyId: string | null;
		ontoggle: (open: boolean) => void;
		onrecover: (workspace: ProjectDto) => void;
	}

	let { open, loaded, archived, error, busyId, ontoggle, onrecover }: Props = $props();
</script>

<section class="p-card" aria-label="Archived projects" data-home-archived>
	<button type="button" class="p-card-head fold" aria-expanded={open} onclick={() => ontoggle(!open)}>
		<Icon name={open ? "chevron-down" : "chevron-right"} class="p-i" /><Icon name="archive" class="p-i" />Archived
		<span class="p-c3">{loaded ? `${archived.length} · files kept for the retention period` : "projects you put away"}</span>
	</button>
	{#if open}
		{#if error}<Alert tone="danger" title="Archived projects">{error}</Alert>{/if}
		{#if !loaded}
			<div class="pad"><Skeleton /><Skeleton width="60%" /></div>
		{:else}
			<div class="p-list">
				{#each archived as w (w.id)}
					<div class="p-row tall" data-archived={w.slug}>
						<span class="p-kind sm"><Icon name="box" class="p-i" /></span>
						<div class="p-row-main"><span class="p-row-title">{w.name}</span><span class="p-row-sub">{w.archivedAt ? `Archived ${timeAgo(w.archivedAt)}` : "Archived"}</span></div>
						<Button size="sm" icon="archive-restore" loading={busyId === w.id} disabled={!!busyId} onclick={() => onrecover(w)}>Recover</Button>
					</div>
				{:else}
					<p class="p-c3 p-sm pad">Nothing is archived.</p>
				{/each}
			</div>
		{/if}
	{/if}
</section>

<style>
	.fold {
		width: 100%;
		border: 0;
		background: none;
		font: inherit;
		color: inherit;
		text-align: left;
		cursor: pointer;
	}
	.pad {
		padding: var(--s3) var(--s4);
		margin: 0;
	}
</style>
