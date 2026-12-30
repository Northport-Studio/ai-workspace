<!--
	The app page's Data tab (A71): what happens to the app's saves (kept, reset daily from `seed/`, none), the
	volumes `app.yaml` keeps across restarts, and the bundle's own files: the seed a daily reset starts from and the
	deploy records in `.meta/`. A file opens in Files. The live contents of a volume are on the runner and are not
	listed here yet (no runner method reads them). Stateless.
-->
<script lang="ts">
	import type { HostedApp } from "@yard/shared/contract";
	import { EmptyState, Icon, KeyValue } from "@yard/shared/ui";
	import type { AppBundleFile } from "./app-page.svelte.ts";
	import { PERSISTENCE_WORDS } from "./hosted.ts";

	interface Props {
		app: Pick<HostedApp, "persistence" | "runsOn">;
		volumes: readonly { name: string; path: string }[];
		seed: string | null;
		seedFiles: readonly AppBundleFile[];
		metaFiles: readonly AppBundleFile[];
		/** Where a bundle file opens (Files); none: the rows are plain. */
		fileHref?: (path: string) => string;
		unread?: string | null;
	}

	let { app, volumes, seed, seedFiles, metaFiles, fileHref, unread = null }: Props = $props();

	const WHAT = { keep: "Its saves are kept between restarts and moved with it.", reset_daily: "Every day its saves start again from the seed data.", none: "Nothing is kept: each start begins empty." } as const;
	const size = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
	const rows = $derived([
		{ key: "Saves", value: PERSISTENCE_WORDS[app.persistence] },
		{ key: "Kept on", value: app.runsOn?.name ?? "No runner" },
		...(app.persistence === "reset_daily" ? [{ key: "Seed", value: seed ? `${seed}/` : "none" }] : []),
	]);
</script>

{#snippet files(title: string, list: readonly AppBundleFile[], empty: string, attr: string)}
	<section class="p-card" data-app-files={attr}>
		<div class="p-card-head">{title}<span class="p-c3">{list.length || ""}</span></div>
		{#if !list.length}
			<p class="p-card-body p-c3">{empty}</p>
		{:else}
			<ul class="p-list lined">
				{#each list as f (f.path)}
					<li class="p-row">
						<Icon name="file" size="sm" />
						{#if fileHref}<a class="p-row-title p-mono" href={fileHref(f.path)}>{f.path}</a>{:else}<span class="p-row-title p-mono">{f.path}</span>{/if}
						<span class="p-row-meta">{size(f.size)}</span>
					</li>
				{/each}
			</ul>
		{/if}
	</section>
{/snippet}

<div class="data" data-app-data>
	<section class="p-card">
		<div class="p-card-body p-vstack gap-2">
			<p>{WHAT[app.persistence]}</p>
			<KeyValue {rows} keyWidth={96} />
		</div>
	</section>

	{#if unread}
		<EmptyState title="The bundle could not be read" icon="database">{unread}</EmptyState>
	{:else}
		<section class="p-card" data-app-volumes>
			<div class="p-card-head">Volumes<span class="p-c3">{volumes.length || ""}</span></div>
			{#if !volumes.length}
				<p class="p-card-body p-c3">No volumes: name one under <span class="p-mono">build.volumes</span> in Config to keep files across restarts.</p>
			{:else}
				<ul class="p-list lined">
					{#each volumes as v (v.name)}
						<li class="p-row">
							<Icon name="hard-drive" size="sm" />
							<span class="p-row-title p-mono">{v.name}</span>
							<span class="p-row-meta p-mono">{v.path}</span>
						</li>
					{/each}
				</ul>
			{/if}
		</section>
		{#if app.persistence === "reset_daily"}
			{@render files("Seed data", seedFiles, seed ? `Nothing in ${seed}/ yet.` : "No seed folder named in app.yaml.", "seed")}
		{/if}
		{@render files("Deploy records", metaFiles, "No records yet.", "meta")}
	{/if}
</div>

<style>
	.data {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.p-card-head .p-c3 {
		margin-left: auto;
		font-weight: 400;
	}
	a.p-row-title {
		color: inherit;
		text-decoration: none;
	}
	a.p-row-title:hover {
		text-decoration: underline;
	}
	p {
		margin: 0;
	}
</style>
