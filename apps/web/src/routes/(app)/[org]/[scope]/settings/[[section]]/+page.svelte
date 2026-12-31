<script lang="ts">
	import { afterNavigate, beforeNavigate, goto } from "$app/navigation";
	import { page } from "$app/state";
	import { DangerZone, type DangerAction } from "@yard/shared/ui";

	import SectionView from "#lib/settings/SectionView.svelte";
	import SettingsPage from "#lib/settings/SettingsPage.svelte";
	import { noteSettingsReturn, SettingsPageState } from "#lib/settings/settings-page.svelte.ts";
	import { getPanelState } from "#lib/shell/panel/panel.svelte.ts";
	import { pageChrome } from "#lib/shell/panel/slots.svelte.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";

	// A project's settings (plan O9): the same page as the org's, with the Project group about the project in the
	// address, and a switch to another project's same section.
	const shell = getShellState();
	const panel = getPanelState();
	const settings = new SettingsPageState({
		org: page.params.org!,
		orgState: getOrgState(),
		level: "project",
		section: () => page.params.section,
		projectKey: () => page.params.scope ?? null,
		projects: () => shell?.projects ?? [],
		phone: () => viewport.phone,
		// A rename shows in the scope picker, the breadcrumbs and the rail at once.
		onsaved: () => void shell?.loadProjects(),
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

	// The Danger zone's actions keep their confirm dialog in the project's old General tab (drawn under API keys).
	const general = $derived(settings.project?.key ? `/${settings.org}/${settings.project.key}/settings/api-keys` : null);
	const danger = $derived<DangerAction[]>([
		{ id: "archive", label: "Archive this project", description: `Hides ${settings.project?.name ?? "the project"} from the rail and search; everything in it is kept and it can be restored.`, action: "Archive…", icon: "archive" },
		{ id: "delete", label: "Delete this project", description: `Deletes ${settings.project?.name ?? "the project"} with its items, docs, chats and runs, for everyone. This cannot be undone.`, action: "Delete project…", tone: "danger", icon: "trash-2", disabled: !settings.isAdmin, reason: settings.isAdmin ? undefined : `Only admins of ${settings.orgName} can delete a project` },
	]);
	pageChrome("settings", () => ({ title: settings.section?.title ?? null }));
</script>

<svelte:window {onkeydown} />
<svelte:head><title>{settings.section ? `${settings.section.title} · ` : ""}{settings.project?.name ?? "Project"} settings · Yard</title></svelte:head>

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
		project={settings.project?.key ? { value: settings.project.key, options: settings.projectOptions, onchange: (key) => void goto(settings.projectHref(key)) } : null}
		unsaved={settings.unsaved}
		onclose={close}
		onask={panel ? () => panel.ask() : null}
		nothingFound={settings.nothingFound}
	>
		{#if settings.section && settings.ready}
			{#key `${settings.section.level}:${settings.section.id}:${settings.project?.key}`}
				{#if settings.section.level === "project" && settings.section.id === "danger"}
					<SectionView section={settings.section}>
						<DangerZone actions={danger} onaction={() => general && void goto(general)} />
					</SectionView>
				{:else}
					<SectionView section={settings.section} reason={settings.reason} input={settings.input} classic={settings.classic} system={settings.system} />
				{/if}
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
