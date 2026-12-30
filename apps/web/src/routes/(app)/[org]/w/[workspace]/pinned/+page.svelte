<script lang="ts">
	/*
	 * Pinned: what this person pinned in the workspace, a card each; drop anything on it to pin it, and a pin whose
	 * thing is gone is a muted card to unpin. Home's Pinned cards moved here when Home became Needs you and Recent
	 * files; the sidebar's Pinned row lists the same pins and leads here.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Icon, PinnedGrid } from "@yard/shared/ui";
	import { OverviewState } from "#lib/workspace/overview.svelte.ts";
	import { useSidebar } from "#lib/workspace/sidebar.svelte.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";

	const session = useSession();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const workspace = $derived(session.workspace!);
	const sidebar = useSidebar();
	const overview = untrack(() => new OverviewState(session, sidebar, () => base));
</script>

<svelte:head><title>Pinned · {workspace.name} · Yard</title></svelte:head>

<div class="min-h-0 min-w-0 flex-1 overflow-y-auto" data-view="pinned" data-scroll>
	<div class="mx-auto flex w-full max-w-[1064px] flex-col gap-6 px-6 pb-16 pt-8 max-sm:px-4 max-sm:pt-4">
		<section class="flex flex-col gap-4" aria-labelledby="overview-pinned" data-overview-section="pinned">
			<div class="flex items-baseline gap-2">
				<h1 id="overview-pinned" class="m-0 text-h1 font-bold max-sm:text-h2">Pinned</h1>
				<span class="text-(length:--text-md)/(--lh) text-(--text-2)" data-overview-pinned-count>{overview.pinned.length}</span>
				<span class="flex-1"></span>
				{#if session.canEdit}<span class="flex items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2) max-sm:hidden"><Icon name="pin" size={16} />Drag anything here to pin it</span>{/if}
			</div>
			<PinnedGrid items={overview.pinned} missing={overview.missingPinned} canEdit={session.canEdit} onnavigate={(href) => void goto(href)} ondrop={(refs, at) => overview.pin(refs, at)} onunpin={(card) => overview.unpin(card)} />
		</section>
	</div>
</div>
