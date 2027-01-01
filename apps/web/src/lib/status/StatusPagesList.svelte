<!--
	A project's status pages (A63) as a Pane list: each with its overall state, whether it is published, its
	components and open incidents; a field to make a new one at the foot. Stateless: the Status page passes
	`StatusPagesState`'s pages and takes the picks.
-->
<script lang="ts">
	import type { StatusPage } from "@yard/shared/contract";
	import { plural } from "@yard/shared";
	import { overallView } from "@yard/shared/status";
	import { Badge, Button, EmptyState, Icon, TextField } from "@yard/shared/ui";
	import { badgeTone, toneColor } from "./look.ts";

	interface Props {
		pages: readonly StatusPage[];
		selected: string | null;
		loading?: boolean;
		error?: string | null;
		newTitle: string;
		busy?: boolean;
		onselect: (id: string) => void;
		ontitle: (title: string) => void;
		oncreate: () => void;
	}

	let p: Props = $props();
</script>

<div class="p-card pages" data-status-pages>
	<div class="p-card-head"><Icon name="signal" class="p-i" /><span class="p-h4">Status pages</span></div>
	{#if p.error}
		<div class="p-card-body"><div class="p-alert danger" role="alert"><Icon name="triangle-alert" class="p-i" /><div class="p-alert-body"><div class="p-alert-title">{p.error}</div></div></div></div>
	{:else if p.loading}
		<div class="p-card-body p-c3">Loading status pages…</div>
	{:else if !p.pages.length}
		<EmptyState title="No status pages yet" icon="signal">A status page shows the health of your checks and heartbeats to anyone, with incidents, maintenance and 90 days of history. It stays a draft until you publish it.</EmptyState>
	{:else}
		<div class="p-list lined">
			{#each p.pages as page (page.id)}
				{@const overall = overallView(page.components)}
				<button type="button" class="p-row tall" class:is-selected={page.id === p.selected} data-status-page-row={page.id} onclick={() => p.onselect(page.id)}>
					<span class="p-dot-c" style:--c={page.components.length ? toneColor(overall.tone) : "var(--text-3)"}></span>
					<span class="p-row-main">
						<span class="p-row-title">{page.title}</span>
						<span class="p-row-sub p-mono">/status/{page.slug} · {plural(page.components.length, "component")}</span>
					</span>
					{#if page.openIncidents}<Badge tone="danger">{plural(page.openIncidents, "incident")}</Badge>{/if}
					<Badge tone={page.published ? badgeTone(overall.tone) : "outline"}>{page.published ? (page.components.length ? overall.label : "No components") : "Draft"}</Badge>
				</button>
			{/each}
		</div>
	{/if}
	<div class="p-card-foot">
		<div class="grow"><TextField value={p.newTitle} size="sm" placeholder="New page title" ariaLabel="New status page title" oninput={p.ontitle} onenter={p.oncreate} /></div>
		<Button size="sm" icon="plus" loading={p.busy} disabled={!p.newTitle.trim()} onclick={p.oncreate}>New page</Button>
	</div>
</div>

<style>
	.pages {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	button.p-row {
		width: 100%;
		border: 0;
		background: transparent;
		text-align: left;
		font: inherit;
		color: inherit;
		cursor: pointer;
	}
	/* A narrow column: the path and the count wrap under the title rather than end in an ellipsis. */
	button.p-row.tall {
		height: auto;
		min-height: 44px;
		padding-block: var(--s1);
	}
	.p-row-main > .p-row-sub {
		white-space: normal;
		overflow-wrap: anywhere;
	}
	.grow {
		flex: 1;
		min-width: 0;
	}
</style>
