<script lang="ts">
	import { page } from "$app/state";
	import { PageHeader, SettingsLayout } from "@yard/shared/ui";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { SETTINGS_SECTIONS } from "#lib/state/settings-sections.ts";

	let { children } = $props();

	const orgState = getOrgState();
	const base = $derived(`/${page.params.org ?? ""}/settings`);
	const path = $derived(page.url.pathname.replace(/\/$/, ""));
	const items = $derived(
		SETTINGS_SECTIONS.filter((section) => !section.admin || orgState.isAdmin || path === `${base}/${section.id}`).map((section) => ({
			id: section.id,
			label: section.label,
			href: `${base}/${section.id}`,
			active: path === `${base}/${section.id}`,
		})),
	);
</script>

<PageHeader title="Settings" />

<SettingsLayout {items} label="Settings">
	{@render children()}
</SettingsLayout>
