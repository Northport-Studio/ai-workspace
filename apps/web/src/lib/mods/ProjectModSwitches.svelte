<script lang="ts">
	/*
	 * A project's mod switches (plan 16): each mod on or off for this project, over the workspace's choice. The
	 * project's own mods (its repo's `.yard/mods`) come first, tagged Project. Logic: `project-mods.svelte.ts`.
	 */
	import { Icon, Status, Tag, Toggle } from "@yard/shared/ui";
	import type { ModSwitch } from "./project-mods.svelte.ts";

	interface Props {
		switches: ModSwitch[];
		loading: boolean;
		error: string | null;
		canEdit: boolean;
		busy: string | null;
		/** The mod's page, from this project. */
		href: (id: string) => string;
		/** The Mods page as this project sees it. */
		allHref: string;
		onturn: (id: string, enabled: boolean) => void;
	}
	let { switches, loading, error, canEdit, busy, href, allHref, onturn }: Props = $props();
</script>

<section class="flex flex-col gap-3" aria-labelledby="project-mod-switches" data-project-mod-switches>
	<div class="flex flex-wrap items-center gap-2">
		<h2 id="project-mod-switches" class="m-0 text-h3 font-semibold">Mods in this project</h2>
		<span class="flex-1"></span>
		<a href={allHref} class="text-small">Open on the Mods page</a>
	</div>
	<p class="m-0 max-w-[68ch] text-small text-fg-muted">A switch here wins over the workspace's. Mods in this project's <code>.yard/mods</code> are on here by default and change in the repo.</p>
	{#if loading}
		<p class="m-0 text-body text-fg-muted">Loading mods…</p>
	{:else if error}
		<p class="m-0 text-body text-danger" role="alert">{error}</p>
	{:else if !switches.length}
		<p class="m-0 text-body text-fg-muted">No mods here yet.</p>
	{:else}
		<ul class="m-0 flex list-none flex-col divide-y divide-line rounded-card border border-line p-0">
			{#each switches as mod (mod.id)}
				<li class="flex items-center gap-3 px-4 py-3" data-project-mod={mod.id}>
					<a href={href(mod.id)} class="flex min-w-0 flex-1 items-start gap-3 text-fg no-underline">
						<span class="mt-0.5 flex size-8 flex-none items-center justify-center rounded-control bg-surface text-fg-muted max-sm:hidden"><Icon name="puzzle" size={16} /></span>
						<span class="flex min-w-0 flex-col gap-1">
							<span class="flex flex-wrap items-center gap-2">
								<span class="font-semibold">{mod.name}</span>
								<Tag>{mod.source}</Tag>
								{#if mod.problems}<Status tone="danger" label={`${mod.problems} problem${mod.problems === 1 ? "" : "s"}`} />{/if}
								{#if !mod.ownSwitch}<span class="text-small text-fg-muted">As the workspace</span>{/if}
							</span>
							{#if mod.description}<span class="line-clamp-2 text-small text-fg-muted">{mod.description}</span>{/if}
						</span>
					</a>
					<Toggle checked={mod.on} label={`${mod.name} in this project`} disabled={!canEdit || mod.problems > 0 || busy === mod.id} onchange={(on) => onturn(mod.id, on)} />
				</li>
			{/each}
		</ul>
	{/if}
</section>
