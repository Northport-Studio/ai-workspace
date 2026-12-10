<script lang="ts">
	/*
	 * What the mods on here say beside their nav rows (`mod-nav.ts`). A row with a `badge` in `mod.json` counts the
	 * mod's own entities; a mod whose views draw one of Yard's modules with a `lib/Nav.svelte` runs it, and it says
	 * what it likes for the mod's rows. Mounted once by the workspace layout; nothing of it shows. A mod turned off
	 * takes its rows and what they said with it.
	 */
	import type { ActiveMod } from "@yard/shared/contract";
	import type { Component } from "svelte";
	import { untrack } from "svelte";
	import { api } from "#lib/api.ts";
	import { NAV_HOOKS } from "#lib/mods/shipped.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { modulesUsed, navKey, type NavBadge, type NavHookProps } from "./mod-nav.ts";

	interface Props {
		session: WorkspaceSession;
		/** The mods on here. */
		mods: readonly ActiveMod[];
		/** Where the person is: the counts are read again on every move between places. */
		place: string;
	}

	let { session, mods, place }: Props = $props();

	const workspaceId = $derived(session.workspace?.id ?? null);

	// The rows that count entities: `<mod>.<kind>` matching `where`, read again on every move between places.
	const counted = $derived(mods.flatMap((mod) => mod.nav.filter((row) => row.badge).map((row) => ({ key: navKey(mod.id, row.id), kind: `${mod.id}.${row.badge!.kind}`, where: row.badge!.where }))));
	$effect(() => {
		void place;
		const ws = workspaceId;
		const rows = counted;
		if (!ws) return;
		let stale = false;
		untrack(() => {
			for (const row of rows)
				api.GET("/v1/workspaces/{ws}/entities", { params: { path: { ws }, query: { kind: row.kind, ...(row.where ? { where: row.where } : {}), limit: 200 } } })
					.then((res) => {
						if (!stale && res.data) session.setNavBadge(row.key, res.data.entities.length ? { count: res.data.entities.length } : null);
					})
					.catch(() => {});
		});
		return () => (stale = true);
	});

	// A mod's rows only: what a mod turned off said goes with it.
	$effect(() => {
		const keys = new Set(mods.flatMap((mod) => mod.nav.map((row) => navKey(mod.id, row.id))));
		untrack(() => {
			for (const key of Object.keys(session.navBadges)) if (!keys.has(key)) session.setNavBadge(key, null);
		});
	});

	/** Each mod with Yard's code for its rows: the first module its views draw that has a `lib/Nav.svelte`. */
	const hooked = $derived(
		mods.flatMap((mod) => {
			const src = mod.nav.length ? modulesUsed(mod).find((name) => NAV_HOOKS[name]) : undefined;
			return src ? [{ mod, src, load: NAV_HOOKS[src]! }] : [];
		}),
	);

	const loaded = new Map<string, Promise<Component<NavHookProps>>>();
	const componentOf = (src: string, load: (typeof NAV_HOOKS)[string]) => {
		let found = loaded.get(src);
		if (!found) loaded.set(src, (found = load().then((module) => module.default as Component<NavHookProps>)));
		return found;
	};
	const propsOf = (mod: ActiveMod, ws: string): NavHookProps => ({
		mod: { id: mod.id, workspaceId: ws },
		session,
		place,
		set: (row: string, badge: NavBadge | null) => {
			if (mod.nav.some((own) => own.id === row)) session.setNavBadge(navKey(mod.id, row), badge);
		},
	});
</script>

{#if workspaceId}
	{#each hooked as { mod, src, load } (`${workspaceId}:${mod.id}`)}
		{#await componentOf(src, load) then Hook}
			<Hook {...propsOf(mod, workspaceId)} />
		{/await}
	{/each}
{/if}
