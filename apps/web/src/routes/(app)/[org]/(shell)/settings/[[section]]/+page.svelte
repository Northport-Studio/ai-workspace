<script lang="ts">
	import { afterNavigate, beforeNavigate, goto } from "$app/navigation";
	import { page } from "$app/state";
	import SectionView from "#lib/settings/SectionView.svelte";
	import SettingsPage from "#lib/settings/SettingsPage.svelte";
	import { noteSettingsReturn, SettingsPageState } from "#lib/settings/settings-page.svelte.ts";
	import { getPanelState } from "#lib/shell/panel/panel.svelte.ts";
	import { pageChrome } from "#lib/shell/panel/slots.svelte.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";

	// You and Org settings (plan O9): the settings nav with Find a setting beside the open section. The Project group
	// is the last project in scope's, and links to `/[org]/[KEY]/settings/…`.
	const shell = getShellState();
	const panel = getPanelState();
	const settings = new SettingsPageState({
		org: page.params.org!,
		orgState: getOrgState(),
		level: "org-page",
		section: () => page.params.section,
		projectKey: () => (shell && shell.linkScope !== "all" ? shell.linkScope : null),
		projects: () => shell?.projects ?? [],
		phone: () => viewport.phone,
	});

	afterNavigate((nav) => noteSettingsReturn(nav.from?.url));
	$effect(settings.syncFacts);
	beforeNavigate((nav) => {
		if (settings.dirty && nav.to && nav.to.url.pathname !== page.url.pathname && !confirm("Leave without saving your changes?")) nav.cancel();
	});

	let root = $state<HTMLElement>(); // ui-state: the page's element, to focus Find
	const focusFind = () => root?.querySelector<HTMLInputElement>("[data-settings-navs] input")?.focus();
	const close = () => void goto(settings.closeHref);
	function onkeydown(event: KeyboardEvent) {
		if (settings.key(event, { focusFind, close })) event.preventDefault();
	}
	pageChrome("settings", () => ({ title: settings.section?.title ?? null }));
</script>

<svelte:window {onkeydown} />
<svelte:head><title>{settings.section ? `${settings.section.title} · ` : ""}Settings · Yard</title></svelte:head>

<div class="route" bind:this={root}>
	<SettingsPage
		orgName={settings.orgName}
		groups={settings.groups}
		current={settings.current}
		query={settings.query}
		onquery={(v) => (settings.query = v)}
		onfind={() => {
			const href = settings.find();
			if (href) void goto(href);
		}}
		section={settings.section}
		phone={settings.phone}
		listHref={settings.listHref}
		unsaved={settings.unsaved}
		onclose={close}
		onask={panel ? () => panel.ask() : null}
		nothingFound={settings.nothingFound}
	>
		{#if settings.section && settings.ready}
			{#key settings.section.id}
				<SectionView section={settings.section} reason={settings.reason} input={settings.input} classic={settings.classic} system={settings.system} />
			{/key}
		{/if}
	</SettingsPage>
</div>

<style>
	.route {
		display: flex;
		flex: 1;
		min-height: 0;
		min-width: 0;
		height: 100%;
	}
</style>
