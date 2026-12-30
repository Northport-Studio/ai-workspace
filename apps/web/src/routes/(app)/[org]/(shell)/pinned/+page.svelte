<script lang="ts">
	/*
	 * Pinned (W25): `/[org]/pinned`, the person's pins in this org (the sidebar's Pinned, in full), grouped Org and per
	 * project. The page makes `PinsPage` (`#lib/pins/pins.svelte.ts` on `pins-api.ts`); `PinnedView` draws it.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import PinnedView from "#lib/pins/PinnedView.svelte";
	import { PinsPage } from "#lib/pins/pins.svelte.ts";
	import { httpPins } from "#lib/pins/pins-api.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	const org = getOrgState();
	const slug = $derived(page.params.org ?? "");
	const scopes = new ScopeProjects(() => org.org?.id);
	const pins = new PinsPage(httpPins((text, tone) => void toasts.show(text, tone)), () => ({
		org: org.org?.id ?? null,
		slug,
		user: auth.user?.id ?? null,
		projects: scopes.projects.map((p) => ({ id: p.id, key: p.key ?? p.name, name: p.name })),
	}));

	$effect(() => {
		if (org.org?.id) void scopes.load();
	});
	$effect(() => {
		if (!org.org?.id) return;
		void auth.user?.id;
		untrack(() => void pins.load());
		return untrack(() => pins.follow());
	});
</script>

<svelte:head><title>Pinned · Yard</title></svelte:head>

<div class="page" data-page="pinned">
	<header class="head"><h1 class="p-h2">Pinned</h1><span class="p-c3">{org.org?.name ?? ""}</span></header>
	<PinnedView
		groups={pins.groups}
		loading={!pins.loaded}
		error={pins.error}
		onopen={(row) => void goto(row.href)}
		onunpin={(_, row) => void pins.unpin(row.id)}
		onmove={(group, id, to) => void pins.move(group, id, to)}
		ondrop={(group, text) => void pins.drop(group, text, location.origin)}
	/>
</div>

<style>
	.page {
		flex: 1;
		min-width: 0;
		overflow: auto;
		padding: var(--s5) var(--s6) var(--s6);
		display: flex;
		flex-direction: column;
		gap: var(--s4);
		max-width: 1120px;
		width: 100%;
		margin: 0 auto;
	}
	.head {
		display: flex;
		align-items: baseline;
		gap: var(--s2);
	}
	.head h1 {
		margin: 0;
	}
	@media (max-width: 640px) {
		.page {
			padding: var(--s3);
		}
	}
</style>
