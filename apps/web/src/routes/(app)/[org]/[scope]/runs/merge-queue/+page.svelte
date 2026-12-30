<script lang="ts">
	/*
	 * Runs › Merge queue (W45): `/[org]/[scope]/runs/merge-queue`, the queue of each project in the scope (one, or
	 * every project in `all`): position, item, method, who queued it, state, Retry, Remove, drag to reorder, and a
	 * link to the queue's settings. The page makes `MergeQueues` (`#lib/runs/merge-queue.svelte.ts` on
	 * `merge-queue-api.ts`); `MergeQueueList` draws each project's.
	 */
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import { EmptyState, PageShell } from "@yard/shared/ui";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import { MergeQueues } from "#lib/runs/merge-queue.svelte.ts";
	import { httpMergeQueue } from "#lib/runs/merge-queue-api.ts";
	import MergeQueueList from "#lib/runs/MergeQueueList.svelte";
	import RunsTabs from "#lib/runs/RunsTabs.svelte";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";

	const org = getOrgState();
	const slug = $derived(page.params.org ?? "");
	const scope = $derived(page.params.scope ?? "all");
	const scopes = new ScopeProjects(() => org.org?.id);
	const project = $derived(scopes.of(scope));
	const chosen = $derived(project ? [project] : project === null ? scopes.projects : []);
	const ready = $derived(!!org.org?.id && scopes.loaded && project !== undefined);

	const queues = new MergeQueues(httpMergeQueue((text, tone) => void toasts.show(text, tone)), () => ({ projects: chosen.map((p) => ({ id: p.id, key: p.key ?? p.name, name: p.name })) }));
	// In `all`, a project with nothing queued and nothing just finished is left out.
	const shown = $derived(project ? queues.projects : queues.projects.filter((p) => (queues.queues[p.id]?.items.length ?? 0) > 0));

	$effect(() => {
		if (org.org?.id) void scopes.load();
	});
	$effect(() => {
		if (!ready) return;
		void chosen;
		untrack(() => void queues.load());
		return untrack(() => queues.follow());
	});
</script>

<svelte:head><title>Merge queue · {project ? project.name : "All projects"}</title></svelte:head>

<PageShell title="Runs">
	{#snippet bar()}
		<RunsTabs org={slug} {scope} current="merge-queue" range={page.url.searchParams.get("range")} />
	{/snippet}
	<div class="page" data-runs-merge-queue>
		{#if scopes.error || queues.error}
			<EmptyState title="The merge queue could not be read" icon="triangle-alert">{scopes.error ?? queues.error}</EmptyState>
		{:else if scopes.loaded && project === undefined}
			<EmptyState title="No such project" icon="folder-open">There is no project “{scope}” in this org, or you cannot open it.</EmptyState>
		{:else if queues.loaded && !shown.length}
			<EmptyState title="Nothing is queued to merge" icon="list-ordered">Items › Ready to ship lists the Done items; queue them there and they merge one after another.</EmptyState>
		{:else}
			{#each shown as p (p.id)}
				<MergeQueueList
					queue={queues.queues[p.id]}
					project={p.id}
					title={project ? null : p.name}
					busy={queues.busy}
					phone={viewport.phone}
					settingsHref="/{slug}/{p.key}/settings"
					onmove={(id, before) => void queues.move(p.id, id, before)}
					onstep={(id, by) => void queues.step(p.id, id, by)}
					onretry={(id) => void queues.retry(p.id, id)}
					onremove={(id) => void queues.remove(p.id, id)}
					onpause={() => void queues.pause(p.id)}
					onresume={() => void queues.resume(p.id)}
				/>
			{/each}
		{/if}
	</div>
</PageShell>

<style>
	.page {
		display: flex;
		flex-direction: column;
		gap: var(--s5);
		padding: var(--s4) var(--s5);
		overflow: auto;
	}
	@media (max-width: 640px) {
		.page {
			padding: var(--s3);
		}
	}
</style>
