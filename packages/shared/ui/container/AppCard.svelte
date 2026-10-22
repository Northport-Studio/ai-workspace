<script lang="ts">
	/*
	 * The App card of a project's page: the project's apps that were started, each with its address and state. The
	 * Apps view has the rest (logs, data, the environment). Drawn only when there is one: a project without apps has no card.
	 */
	import Icon from "../Icon.svelte";
	import Status from "../Status.svelte";
	import { appStateInfo } from "../app/AppRow.svelte";
	import PageCard from "./PageCard.svelte";
	import type { ResolvedApp } from "../../src/contract/apps.ts";

	interface Props {
		apps: ResolvedApp[];
		/** The Apps view's address. */
		appsHref: string;
	}

	let { apps, appsHref }: Props = $props();

	const single = $derived(apps.length === 1 ? appStateInfo(apps[0]!.instance?.state ?? null) : null);
	/** A team app is opened through Yard, which signs the visitor in to its host first. */
	const hrefOf = (link: { url: string; visibility: "team" | "public" }) => (link.visibility === "team" ? `/open-app?url=${encodeURIComponent(link.url)}` : link.url);
	const host = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/$/, "");
</script>

<PageCard title={apps.length === 1 ? "App" : "Apps"} data={{ "data-project-card": "app", "data-project-apps": String(apps.length) }}>
	{#snippet aside()}
		{#if single}<Status variant="plain" label={single.label} tone={single.tone} />{:else}<a href={appsHref} class="text-accent-text underline underline-offset-2 hover:text-fg">Open Apps</a>{/if}
	{/snippet}
	<ul class="m-0 flex list-none flex-col gap-1 p-0">
		{#each apps as app (`${app.repo}/${app.name}`)}
			{@const info = appStateInfo(app.instance?.state ?? null)}
			{@const link = app.instance?.urls[0]}
			<li class="flex min-h-8 min-w-0 items-center gap-2" data-project-app={`${app.repo}/${app.name}`} data-app-state={app.instance?.state ?? "none"}>
				<Icon name="globe" size={16} class="flex-none text-fg-muted" />
				<a href={appsHref} class="min-w-0 flex-1 truncate font-mono text-small text-fg no-underline hover:underline" title={link ? link.url : app.name}>{link ? host(link.url) : app.name}</a>
				{#if !single}<Status variant="plain" label={info.label} tone={info.tone} />{/if}
				{#if link}<a href={hrefOf(link)} target="_blank" rel="noopener noreferrer" aria-label="Open {app.name} in a new tab" data-tip="Open in a new tab" class="grid size-8 flex-none place-items-center rounded-control text-fg-muted hover:bg-surface-hover hover:text-fg max-sm:size-11"><Icon name="external" size={16} /></a>{/if}
			</li>
		{/each}
	</ul>
</PageCard>
