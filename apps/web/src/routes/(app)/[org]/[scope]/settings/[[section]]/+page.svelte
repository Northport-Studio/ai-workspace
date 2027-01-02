<script lang="ts">
	import { afterNavigate, beforeNavigate, goto } from "$app/navigation";
	import { page } from "$app/state";
	import { DangerZone, type DangerAction } from "@yard/shared/ui";

	import SectionScreens from "#lib/settings/SectionScreens.svelte";
	import SettingsPage from "#lib/settings/SettingsPage.svelte";
	import SettingsSide from "#lib/settings/SettingsSide.svelte";
	import { noteSettingsReturn, SettingsPageState } from "#lib/settings/settings-page.svelte.ts";
	import { pageChrome } from "#lib/shell/panel/slots.svelte.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";

	// A project's settings (plan O9): the same page as the org's, listing only the project's own sections, a switch to
	// another project's same section, and the way to your and the org's settings.
	const shell = getShellState();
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

	// The Danger zone's actions keep their confirm dialog in the project's old General tab (Work settings).
	const general = $derived(settings.project?.key ? `/${settings.org}/${settings.project.key}/settings/work` : null);
	const danger = $derived<DangerAction[]>([
		{ id: "archive", label: "Archive this project", description: `Hides ${settings.project?.name ?? "the project"} from the rail and search; everything in it is kept and it can be restored.`, action: "Archive…", icon: "archive" },
		{ id: "delete", label: "Delete this project", description: `Deletes ${settings.project?.name ?? "the project"} with its items, docs, chats and runs, for everyone. This cannot be undone.`, action: "Delete project…", tone: "danger", icon: "trash-2", disabled: !settings.isAdmin, reason: settings.isAdmin ? undefined : `Only admins of ${settings.orgName} can delete a project` },
	]);
	pageChrome("settings", () => ({ title: settings.section?.title ?? null }));
	pageChrome("settings.list", () => ({ side: viewport.phone ? null : side }));
</script>

<svelte:window {onkeydown} />
<svelte:head><title>{settings.section ? `${settings.section.title} · ` : ""}{settings.project?.name ?? "Project"} settings · Yard</title></svelte:head>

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
		project={settings.project?.key ? { value: settings.project.key, options: settings.projectOptions, onchange: (key) => void goto(settings.projectHref(key)) } : null}
	/>
{/snippet}

{#snippet drawn()}
	<DangerZone actions={danger} onaction={() => general && void goto(general)} />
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
		<SectionScreens screens={settings.screens} orgName={settings.orgName} onsettled={settings.settled} {drawn} />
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
