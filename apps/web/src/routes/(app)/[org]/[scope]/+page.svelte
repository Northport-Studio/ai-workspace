<script lang="ts">
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import type { ProjectHomeWorktree } from "@yard/shared/contract";
	import { Count, Icon } from "@yard/shared/ui";
	import { commands } from "#lib/commands/registry.svelte.ts";

	import PlaytestSheet from "#lib/project-home/PlaytestSheet.svelte";
	import ProjectHome from "#lib/project-home/ProjectHome.svelte";
	import { homeLinks, runMenu, type RunChoice, type TreeAction } from "#lib/project-home/project-home.ts";
	import { ProjectHomeState } from "#lib/project-home/project-home.svelte.ts";
	import { PLACES } from "#lib/shell/places.ts";
	import { getShellState, hueOf } from "#lib/shell/shell.svelte.ts";
	import ViewSlot from "#lib/views/ViewSlot.svelte";
	import { viewRegistry } from "#lib/views/registry.svelte.ts";
	import OrgHome from "./OrgHome.svelte";
	import { OrgHomeState } from "./org-home.svelte.ts";

	// The scope's Home (plan F37). All projects' Home is the org home (plan O2); a project's is its home (plan O7).
	const shell = getShellState();
	const places = $derived(PLACES.filter((p) => p.id !== "home" && !shell?.frame.hiddenRail.includes(p.id)));
	const orgHome = new OrgHomeState(page.params.org!);
	$effect(() => {
		if (page.params.scope === "all") void orgHome.load();
	});

	const org = $derived(page.params.org!);
	const scope = $derived(page.params.scope!);
	const project = $derived(scope === "all" ? null : (shell?.projects.find((p) => p.key === scope) ?? null));
	let home = $state<ProjectHomeState | null>(null);
	$effect(() => {
		const id = project?.id;
		if (!id) return;
		if (!home) {
			home = new ProjectHomeState(id);
			void home.load();
		} else home.use(id);
	});
	const links = $derived(homeLinks(org, home?.home?.project.key ?? scope));

	function choose(choice: RunChoice) {
		if (!home) return;
		if (choice === "local" || choice === "box") void home.run(choice);
		else if (choice === "playtest") home.playtest = true;
		else void goto(links.deploy);
	}

	function tree(t: ProjectHomeWorktree, action: TreeAction) {
		if (action === "open") void goto(links.code(t));
		else if (action === "pr" && t.pr?.url) window.open(t.pr.url, "_blank", "noopener");
		// Renaming, removing and handing over are the item's: its page has them.
		else if (t.itemRef) void goto(links.item(t.itemRef));
	}

	// "New" (C) is a new item here, and Deploy demo deploys this project's app.
	$effect(() => {
		if (!project) return;
		const offs = [commands.provide("compose", () => void goto(links.newItem)), commands.provide("apps.deploy", () => void goto(links.deploy))];
		return () => offs.forEach((off) => off());
	});

	// ⌘R runs the project on this computer (stops it when it runs there), ⌥⌘R on the box (`run.local`, `run.box` in
	// the commands table); the browser's reload stays on the other pages.
	function runKey(where: "local" | "box"): boolean {
		const h = home;
		if (!h?.home) return false;
		const choice = runMenu(h.home).find((i) => i.id === where);
		if (!choice || choice.disabled) return false;
		void (where === "local" && h.runningLocally ? h.stop() : h.run(where));
		return true;
	}
	$effect(() => {
		if (!project) return;
		const offs = [commands.provide("run.local", () => runKey("local")), commands.provide("run.box", () => runKey("box"))];
		return () => offs.forEach((off) => off());
	});
</script>

<svelte:head><title>{page.params.scope === "all" ? (orgHome.home?.org.name ?? "Home") : (shell?.currentScope.name ?? "Home")} · Yard</title></svelte:head>

{#if page.params.scope === "all"}
	<OrgHome org={page.params.org!} home={orgHome.home} loading={orgHome.loading} error={orgHome.error} orderError={orgHome.orderError} hue={hueOf} onretry={() => void orgHome.load()} onmove={(id, before) => void orgHome.move(id, before)} />
{:else if shell && project && home}
	<ProjectHome
		{org}
		projectKey={scope}
		name={shell.currentScope.name}
		hue={shell.currentScope.hue}
		home={home.home}
		loading={home.loading}
		error={home.error}
		running={home.runningLocally}
		busy={home.busy}
		runError={home.runError}
		onretry={() => void home?.load()}
		onrun={choose}
		onstop={() => void home?.stop()}
		onask={() => commands.run("ask")}
		onplaytest={() => home && (home.playtest = true)}
		ontree={tree}
		onbranch={(repo) => void goto(`${links.newItem}&repo=${encodeURIComponent(repo)}`)}
	>
		{#snippet cards()}
			<ViewSlot registry={viewRegistry} workspaceId={project.id} slot="project.overview.card" context={{ project: project.id }} open={(ref) => typeof ref === "object" && ref && "href" in ref && typeof ref.href === "string" && void goto(ref.href)} />
		{/snippet}
	</ProjectHome>
	{#if home.playtest && home.home}
		<PlaytestSheet
			name={home.home.project.name}
			app={home.app}
			box={runMenu(home.home).find((i) => i.id === "box")}
			busy={home.busy === "box"}
			error={home.runError}
			copied={home.copied}
			deployHref={links.deploy}
			onrunbox={() => void home?.run("box")}
			oncopy={(url) => void home?.copy(url)}
			onclose={() => home && (home.playtest = false)}
		/>
	{/if}
{:else if shell}
	<div class="p-main-head">
		<div class="p-main-title">
			<span class={["p-pdot", shell.currentScope.hue === null ? "all" : `p-hue${shell.currentScope.hue}`]} aria-hidden="true"></span>
			{shell.currentScope.name}
		</div>
	</div>
	<div class="home">
		{#each places as place (place.id)}
			<a class="p-card place" href={shell.hrefOf(place.id)}>
				<Icon name={place.icon} class="p-i" />
				<span class="label">{place.label}</span>
				{#if place.count && shell.count(place.id)}<Count value={shell.count(place.id)} tone="muted" />{/if}
			</a>
		{/each}
	</div>
{/if}

<style>
	.home {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
		gap: var(--s3);
		padding: var(--s5);
	}
	.place {
		display: flex;
		align-items: center;
		gap: var(--s2);
		padding: var(--s3) var(--s4);
		color: var(--text);
		text-decoration: none;
	}
	.place:hover {
		background: var(--hover);
	}
	.label {
		flex: 1;
		font-weight: 500;
	}
</style>
