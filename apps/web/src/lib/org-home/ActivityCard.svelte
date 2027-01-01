<script lang="ts">
	/*
	 * Recent activity over the org's projects (plan O3): who did what to which item, newest first. An item's chip drags
	 * into a chat, a doc or a canvas; the filter narrows it to one project. Stateless but for the filter.
	 */
	import { timeAgo } from "@yard/shared";
	import type { OrgHome } from "@yard/shared/contract";
	import { AgentMark, agentMarkFor, Avatar, Icon, IconButton, Menu, MenuItem, setItemDrag } from "@yard/shared/ui";
	import { activityVerb } from "./org-home.ts";

	interface Props {
		org: string;
		activity: OrgHome["activity"];
		guest: boolean;
		keyHue: (key: string | null) => string;
		/** The org's agents, to draw an agent actor with its own mark. */
		agents?: OrgHome["agents"];
	}

	let { org, activity, guest, keyHue, agents = [] }: Props = $props();

	let scope = $state<string | null>(null); // ui-state: the one project the list is narrowed to
	let filterAt = $state<HTMLElement | null>(null); // ui-state: the filter menu is open under this button

	const keys = $derived([...new Set(activity.map((a) => a.projectKey))].sort());
	const shown = $derived(scope ? activity.filter((a) => a.projectKey === scope) : activity);
	const providerOf = (name: string) => agents.find((a) => a.name === name)?.provider ?? name.toLowerCase();
</script>

<section class="p-card" aria-label="Recent activity">
	<div class="p-card-head">
		<Icon name="history" class="p-i" />Recent activity<span class="p-c3">{scope ?? (guest ? "your projects" : "all projects")}</span>
		{#if keys.length > 1}
			<span class="p-card-actions">
				<IconButton label="Filter by project" size={24} haspopup="menu" expanded={!!filterAt} onclick={(e) => (filterAt = e.currentTarget as HTMLElement)}><Icon name="list-filter" class="p-i" /></IconButton>
			</span>
		{/if}
	</div>
	{#if filterAt}
		<Menu anchor={filterAt} label="Filter by project" placement="bottom-end" onclose={() => (filterAt = null)} data={{ menu: "m-scope" }}>
			<MenuItem checked={scope === null} onselect={() => ((scope = null), (filterAt = null))}>All projects</MenuItem>
			{#each keys as k (k)}
				<MenuItem checked={scope === k} onselect={() => ((scope = k), (filterAt = null))}>
					{#snippet leading()}<span class={["p-pdot", keyHue(k)]} aria-hidden="true"></span>{/snippet}
					{k}
				</MenuItem>
			{/each}
		</Menu>
	{/if}
	{#if shown.length}
		<div class="p-activity-list">
			{#each shown as a (a.ref + a.at)}
				{@const href = `/${org}/${a.projectKey}/items/${a.ref}`}
				<div class="p-activity">
					{#if a.actor?.agent}
						{@const mark = agentMarkFor(providerOf(a.actor.name))}
						<AgentMark {...mark} size="sm" title={a.actor.name} aria-hidden="true" />
					{:else if a.actor}
						<Avatar name={a.actor.name} size={20} />
					{:else}
						<Icon name="circle-dot" class="p-i" />
					{/if}
					<span class="p-ell">
						{#if a.actor}<b>{a.actor.name}</b> {activityVerb(a)}{/if}
						<a
							class="p-chip"
							data-type="issue"
							{href}
							draggable={a.id ? "true" : undefined}
							ondragstart={(e) => a.id && setItemDrag(e.dataTransfer, { type: "item", id: a.id, label: `${a.ref} ${a.title}`, source: {}, data: { ref: a.ref, href } })}
						><Icon name="circle-dot" class="p-i" /><span class="p-chip-id">{a.ref}</span></a>
						{a.title}
					</span>
					<span class="p-proj"><span class={["p-pdot", keyHue(a.projectKey)]} aria-hidden="true"></span>{a.projectKey}</span>
					<span class="p-activity-time">{timeAgo(a.at)}</span>
				</div>
			{/each}
		</div>
	{:else}
		<p class="p-c3 p-sm empty">Nothing has changed lately.</p>
	{/if}
</section>

<style>
	.empty {
		padding: var(--s3) var(--s4);
		margin: 0;
	}
</style>
