<script lang="ts">
	/*
	 * Items › Ready to ship (W22): per project, the Done projects not queued yet (Queue to merge, one or all), then
	 * that project's merge queue (`MergeQueueList`: drag to reorder, Retry, Remove). Stateless: the rows come from
	 * `ProjectsWork.ready`, the queues from `MergeQueues`; the page wires the actions.
	 */
	import type { MergeQueue } from "@yard/shared/contract";
	import { Button, EmptyState, Icon } from "@yard/shared/ui";
	import MergeQueueList from "#lib/runs/MergeQueueList.svelte";
	import { rowOf, type WorkContainer } from "./projects-table.ts";

	interface Section {
		id: string;
		name: string;
		ready: WorkContainer[];
		queue: MergeQueue | undefined;
		settingsHref: string;
	}

	interface Props {
		sections: Section[];
		/** Several projects: each gets its name as a heading. */
		titled?: boolean;
		queuing?: string[];
		busy?: string | null;
		phone?: boolean;
		loading?: boolean;
		openHref: (project: string, containerId: string) => string;
		onenqueue: (project: string, containerIds: string[]) => void;
		onmove: (project: string, containerId: string, before: string | null) => void;
		onstep: (project: string, containerId: string, by: -1 | 1) => void;
		onretry: (project: string, containerId: string) => void;
		onremove: (project: string, containerId: string) => void;
		onpause: (project: string) => void;
		onresume: (project: string) => void;
	}

	let { sections, titled = false, queuing = [], busy = null, phone = false, loading = false, openHref, onenqueue, onmove, onstep, onretry, onremove, onpause, onresume }: Props = $props();

	const shown = $derived(titled ? sections.filter((s) => s.ready.length || s.queue?.items.length) : sections);
</script>

<div class="ship" data-ready-to-ship>
	{#if !loading && !shown.length}
		<EmptyState title="Nothing is ready to ship" icon="upload">When an agent's work is reviewed and its checks pass, it shows here to be queued to merge.</EmptyState>
	{/if}
	{#each shown as s (s.id)}
		<section class="project" aria-label={s.name}>
			{#if titled}<h2 class="p-h3 name">{s.name}</h2>{/if}
			<div class="ready">
				<header class="head">
					<span class="t">Ready to ship</span>
					<span class="p-c3 p-num">{s.ready.length}</span>
					{#if s.ready.length > 1}
						<Button size="sm" icon="list-ordered" disabled={s.ready.some((c) => queuing.includes(c.id))} onclick={() => onenqueue(s.id, s.ready.map((c) => c.id))} data-ship-all>Queue all</Button>
					{/if}
				</header>
				{#if s.ready.length}
					<ul class="rows">
						{#each s.ready as c (c.id)}
							{@const row = rowOf(c)}
							<li class="row" data-ship-row={c.id}>
								<a class="title" href={openHref(s.id, c.id)}>
									<span class="t">{row.title}</span>
									<span class="p-c3 sub">{row.branches.join(", ") || row.sub}</span>
								</a>
								<span class="p-diffstat p-num"><span class="add">+{row.additions}</span> <span class="del">−{row.deletions}</span></span>
								{#if row.pr}
									<a class="p-c3 p-mono pr" href={row.pr.url} target="_blank" rel="noreferrer"><Icon name="git-pull-request" class="p-i" />#{row.pr.number}</a>
								{/if}
								{#if row.checks}
									<span class="p-badge {row.checks.state === 'pass' ? 'success' : row.checks.state === 'fail' ? 'danger' : 'info'}">{row.checks.label}</span>
								{/if}
								<Button size="sm" variant="primary" icon="git-merge" disabled={queuing.includes(c.id)} onclick={() => onenqueue(s.id, [c.id])} data-ship-queue>{phone ? "Queue" : "Queue to merge"}</Button>
							</li>
						{/each}
					</ul>
				{:else}
					<p class="p-c3 none">No Done item is waiting to be queued.</p>
				{/if}
			</div>
			<MergeQueueList
				queue={s.queue}
				project={s.id}
				title="Merge queue"
				{busy}
				{phone}
				settingsHref={s.settingsHref}
				onmove={(id, before) => onmove(s.id, id, before)}
				onstep={(id, by) => onstep(s.id, id, by)}
				onretry={(id) => onretry(s.id, id)}
				onremove={(id) => onremove(s.id, id)}
				onpause={() => onpause(s.id)}
				onresume={() => onresume(s.id)}
			/>
		</section>
	{/each}
</div>

<style>
	.ship {
		display: flex;
		flex-direction: column;
		gap: var(--s5);
		padding: var(--s4);
	}
	.project {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
	}
	.name {
		margin: 0;
	}
	.t {
		font-weight: var(--w-medium);
	}
	.ready {
		border: 1px solid var(--line);
		border-radius: var(--r-3);
		background: var(--panel);
	}
	.head {
		display: flex;
		align-items: center;
		gap: var(--s2);
		padding: var(--s2) var(--s3);
		border-bottom: 1px solid var(--line);
	}
	.head :global([data-ship-all]) {
		margin-left: auto;
	}
	.rows {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.row {
		display: flex;
		align-items: center;
		gap: var(--s3);
		padding: var(--s2) var(--s3);
		min-height: 44px;
	}
	.row + .row {
		border-top: 1px solid var(--line);
	}
	.title {
		display: flex;
		flex-direction: column;
		min-width: 0;
		flex: 1;
		color: inherit;
		text-decoration: none;
	}
	.title:hover .t {
		text-decoration: underline;
	}
	.sub,
	.title .t {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.pr {
		display: inline-flex;
		align-items: center;
		gap: var(--s1);
		color: var(--text-3);
		text-decoration: none;
	}
	.none {
		margin: 0;
		padding: var(--s3);
	}
	@media (max-width: 640px) {
		.ship {
			padding: var(--s3);
		}
		.row {
			flex-wrap: wrap;
		}
		.title {
			flex-basis: 100%;
		}
	}
</style>
