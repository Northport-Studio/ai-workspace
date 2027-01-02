<script lang="ts">
	import { afterNavigate, beforeNavigate, goto } from "$app/navigation";
	import { page } from "$app/state";
	import SectionScreens from "#lib/settings/SectionScreens.svelte";
	import SettingsPage from "#lib/settings/SettingsPage.svelte";
	import SettingsSide from "#lib/settings/SettingsSide.svelte";
	import { noteSettingsReturn, SettingsPageState } from "#lib/settings/settings-page.svelte.ts";
	import { pageChrome } from "#lib/shell/panel/slots.svelte.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";

	// Your and the org's settings (plan O9): the list with Find a setting is the shell's sidebar, the open section the
	// page. Find also answers with the sections of the last project in scope, at `/[org]/[KEY]/settings/…`.
	const shell = getShellState();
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
	$effect(settings.syncScreen);
	beforeNavigate((nav) => {
		if (settings.dirty && nav.to && nav.to.url.pathname !== page.url.pathname && !confirm("Leave without saving your changes?")) nav.cancel();
	});

	// Find is in the shell's sidebar (on a phone in the page).
	const focusFind = () => document.querySelector<HTMLInputElement>("[data-settings-navs] input")?.focus();
	const close = () => void goto(settings.closeHref);
	function onkeydown(event: KeyboardEvent) {
		if (settings.key(event, { focusFind, close })) event.preventDefault();
	}
	pageChrome("settings", () => ({ title: settings.section?.title ?? null }));
	pageChrome("settings.list", () => ({ side: viewport.phone ? null : side }));
</script>

<svelte:window {onkeydown} />
<svelte:head><title>{settings.section ? `${settings.section.title} · ` : ""}Settings · Yard</title></svelte:head>

{#snippet side()}
	<SettingsSide
		groups={settings.groups}
		current={settings.current}
		query={settings.query}
		onquery={(v) => (settings.query = v)}
		onfind={() => {
			const href = settings.find();
			if (href) void goto(href);
		}}
		nothingFound={settings.nothingFound}
	/>
{/snippet}

<div class="route">
	<SettingsPage
		orgName={settings.orgName}
		{side}
		section={settings.section}
		shown={settings.screens[0]?.section ?? null}
		phone={settings.phone}
		unsaved={settings.unsaved}
		onclose={close}
	>
		<SectionScreens screens={settings.screens} orgName={settings.orgName} onsettled={settings.settled} />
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
