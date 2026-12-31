<script lang="ts">
	/*
	 * The org home (plan O3, Pane workspace-home.html), `/[org]/all`: the project cards (drag one to reorder, sort
	 * them, drop files on one to add them, archive one from its menu, the archived ones folded below), what is shared
	 * across the org, its agents, the next
	 * automation runs, its machines, the cards mods put on it (`home.card`) and recent activity. A guest sees their
	 * cards and activity, nothing org-wide; an org with nothing yet gets the first-run state. Stateless: the page
	 * hands in the home and acts on the callbacks.
	 */
	import type { OrgHome, OrgHomeProject } from "@yard/shared/contract";
	import { Alert, AvatarStack, Button, EmptyState, Icon, IconButton, Menu, MenuDivider, MenuItem, Skeleton } from "@yard/shared/ui";
	import type { Snippet } from "svelte";
	import type { ProjectDto } from "#lib/project/project-context.svelte.ts";
	import ActivityCard from "./ActivityCard.svelte";
	import AgentsRoster from "./AgentsRoster.svelte";
	import ArchivedFold from "./ArchivedFold.svelte";
	import MachinesCard from "./MachinesCard.svelte";
	import FirstRunChecklist from "./FirstRunChecklist.svelte";
	import NewMenu from "./NewMenu.svelte";
	import NextRuns from "./NextRuns.svelte";
	import { pageChrome } from "#lib/shell/panel/slots.svelte.ts";
	import { firstRunSteps, homeChrome, nextFirstRunStep, projectHref, type NewChoice } from "./org-home.ts";
	import ProjectCard from "./ProjectCard.svelte";
	import SharedTiles from "./SharedTiles.svelte";

	interface Props {
		org: string;
		home: OrgHome | null;
		loading: boolean;
		error: string | null;
		orderError?: string | null;
		archiveError?: string | null;
		/** A project colour as Pane's label hue. */
		hue: (colour: string | null | undefined) => number | null;
		/** A phone: one column. */
		phone?: boolean;
		archived?: ProjectDto[];
		archivedLoaded?: boolean;
		archiving?: string | null;
		recovering?: string | null;
		/** Cards mods put on the org home (`home.card` views). */
		cards?: Snippet;
		/** What the first-run checklist reads besides the home (`OrgHomeState.facts`); null until read. */
		facts?: { machine: string | null; agentSignedIn: boolean } | null;
		onretry: () => void;
		/** Card `id` dropped where card `before` is (null: last). */
		onmove: (id: string, before: string | null) => void;
		/** New: what to make, and for From template › the template's slug. */
		onnew: (choice: NewChoice, template?: string) => void;
		/** The project files dropped on its card are going into. */
		uploading?: string | null;
		/** Files from the computer dropped on a project's card; unset, cards take no files. */
		ondropfiles?: (project: OrgHomeProject, files: File[]) => void;
		onarchive: (project: OrgHomeProject) => void;
		onduplicate: (project: OrgHomeProject) => void;
		/** The Archived fold opened for the first time. */
		onarchivedopen: () => void;
		onrecover: (workspace: ProjectDto) => void;
	}

	let {
		org,
		home,
		loading,
		error,
		orderError = null,
		archiveError = null,
		hue,
		phone = false,
		archived = [],
		archivedLoaded = false,
		archiving = null,
		recovering = null,
		cards,
		facts = null,
		onretry,
		onmove,
		onnew,
		onarchive,
		onduplicate,
		onarchivedopen,
		onrecover,
		uploading = null,
		ondropfiles,
	}: Props = $props();

	let dragging = $state<string | null>(null); // ui-state: the card being dragged
	let over = $state<string | null>(null); // ui-state: the card it would land before
	let archivedOpen = $state(false); // ui-state: the Archived fold is open
	let sort = $state<"custom" | "recent" | "name">("custom"); // ui-state: how the cards are ordered on screen
	let columns = $state<0 | 2 | 3>(0); // ui-state: cards a row (0: as many as fit)
	let sortAt = $state<HTMLElement | null>(null); // ui-state: the sort menu is open under this button
	let moreAt = $state<HTMLElement | null>(null); // ui-state: the projects card's ⋯ menu is open under this button

	const SORTS = { custom: "Your order", recent: "Recently active", name: "Name" } as const;
	/** The cards in the chosen order; dragging reorders only "Your order", the one that is saved. */
	const cardsInOrder = $derived.by(() => {
		const list = [...(home?.projects ?? [])];
		if (sort === "recent") list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
		else if (sort === "name") list.sort((a, b) => a.name.localeCompare(b.name));
		return list;
	});

	const hueClass = (colour: string | null | undefined) => {
		const n = hue(colour);
		return n === null ? "all" : `p-hue${n}`;
	};
	const keyHue = (key: string | null) => {
		const p = home?.projects.find((x) => x.key === key);
		return p ? hueClass(p.colour) : "all";
	};
	// The sidebar's Projects, Shared and Machines groups and the status bar's "5 projects · 9 worktrees" (gaps 1, 2).
	pageChrome("org-home", () => (home ? homeChrome(org, home, hue) : {}));
	const firstRun = $derived(!!home && !home.guest && home.projects.length === 0);
	/** The checklist: shown to members until this computer, a project and an agent are there. */
	const checklist = $derived(
		home && !home.guest
			? firstRunSteps(org, { machine: facts?.machine ?? home.machines.find((m) => m.online)?.name ?? null, projects: home.projects.length, agentSignedIn: facts?.agentSignedIn ?? false, people: home.shared?.people ?? 1 })
			: [],
	);
	const showChecklist = $derived(!!facts && checklist.length > 0 && nextFirstRunStep(checklist) !== null);

	function drop(before: string | null) {
		if (dragging) onmove(dragging, before);
		dragging = null;
		over = null;
	}

	function toggleArchived(open: boolean) {
		archivedOpen = open;
		if (open && !archivedLoaded) onarchivedopen();
	}
</script>

<div class="p-main-head home-head">
	<div class="p-main-title org-title">
		<span class="p-avatar sm p-orgmark p-hue5" aria-hidden="true">{(home?.org.name ?? org).slice(0, 2).toUpperCase()}</span>
		{home?.org.name ?? org}
	</div>
	{#if home?.github && !phone}
		<a class="p-chip github" data-type="repo" href={`/${org}/settings/integrations`} title={`GitHub org linked · ${home.github.repos} ${home.github.repos === 1 ? "repo" : "repos"}`} data-home-github
			><Icon name="folder-git-2" class="p-i" /><span class="p-chip-title">github.com/{home.github.login}</span></a
		>
	{/if}
	{#if home && home.needsYou > 0}
		<a class="p-chip needs" href={`/${org}/inbox`} data-home-needs-you><Icon name="hand" class="p-i" /><span class="p-chip-title">{home.needsYou} {home.needsYou === 1 ? "item needs" : "items need"} you</span></a>
	{/if}
	<div class="p-main-actions">
		{#if home?.members?.length && !phone}<a class="people" href={`/${org}/settings/members`} aria-label={`${home.shared?.people ?? home.members.length} people`}><AvatarStack people={home.members} max={5} /></a>{/if}
		{#if !phone}<Button href={`/${org}/settings/members`} icon="user-plus" variant="ghost">Invite</Button>{/if}
		<NewMenu orgName={home?.org.name ?? org} guest={home?.guest ?? false} templates={home?.templates ?? []} github={home?.github?.login ?? null} {phone} onpick={onnew} />
	</div>
</div>

<div class="p-main-body home-body" data-page="org-home">
	<div class="p-pg">
		{#if error && !home}
			<Alert tone="danger" title="The org home did not load">
				{error}
				{#snippet action()}<Button size="sm" icon="refresh-cw" onclick={onretry}>Try again</Button>{/snippet}
			</Alert>
		{:else if loading && !home}
			<div class={["p-cols p-home-cols", phone && "phone"]} aria-busy="true">
				<div class="p-vstack p-gap14">
					<div class="p-card"><div class="p-card-head">Projects</div><div class="p-projgrid">{#each [1, 2, 3] as n (n)}<div class="p-projcard"><Skeleton shape="title" width="50%" /><Skeleton /><Skeleton width="70%" /></div>{/each}</div></div>
				</div>
				<div class="p-vstack p-gap14"><div class="p-card"><Skeleton /><Skeleton width="60%" /></div></div>
			</div>
		{:else if home && firstRun}
			<div class="first" data-home-empty>
				{#if facts}
					<FirstRunChecklist steps={checklist} onnew={() => onnew("project")} />
				{:else}
					<EmptyState title="Create your first project" icon="box">
						A project holds items, docs, files and chat, kept on a machine you connect.
						{#snippet action()}<Button variant="primary" icon="plus" onclick={() => onnew("project")}>New project</Button>{/snippet}
					</EmptyState>
				{/if}
				<div class={["p-cols p-cols-2", phone && "phone"]}>
					<MachinesCard {org} machines={home.machines} yours={facts?.machine ?? null} />
					{#if home.shared}<AgentsRoster {org} agents={home.agents} />{/if}
				</div>
			</div>
		{:else if home}
			{#if orderError}<Alert tone="warning" title="The new order was not saved">{orderError}</Alert>{/if}
			{#if archiveError}<Alert tone="danger" title="Archive">{archiveError}</Alert>{/if}
			{#if showChecklist}<FirstRunChecklist steps={checklist} onnew={() => onnew("project")} />{/if}
			<div class={["p-cols p-home-cols", phone && "phone"]}>
				<div class="p-vstack p-gap14">
					<section class="p-card projects" aria-label="Projects">
						<div class="p-card-head">
							<Icon name="box" class="p-i" />Projects<span class="p-c3">{home.projects.length} · {home.guest ? "the ones shared with you" : "everything else is grouped by these"}</span>
							{#if home.projects.length > 1 || !home.guest}
								<span class="p-card-actions">
									{#if home.projects.length > 1}
										<IconButton label={`Sort: ${SORTS[sort].toLowerCase()}`} size={24} haspopup="menu" expanded={!!sortAt} onclick={(e) => (sortAt = e.currentTarget as HTMLElement)}><Icon name="arrow-up-down" class="p-i" /></IconButton>
									{/if}
									{#if !home.guest}
										<IconButton label="More" size={24} haspopup="menu" expanded={!!moreAt} onclick={(e) => (moreAt = e.currentTarget as HTMLElement)}><Icon name="ellipsis" class="p-i" /></IconButton>
									{/if}
								</span>
							{/if}
						</div>
						{#if sortAt}
							<Menu anchor={sortAt} label="Sort projects" placement="bottom-end" onclose={() => (sortAt = null)}>
								{#each Object.entries(SORTS) as [id, label] (id)}
									<MenuItem checked={sort === id} onselect={() => ((sort = id as typeof sort), (sortAt = null))}>{label}</MenuItem>
								{/each}
							</Menu>
						{/if}
						{#if moreAt}
							<Menu anchor={moreAt} label="Projects" placement="bottom-end" onclose={() => (moreAt = null)} data={{ menu: "m-proj-more" }}>
								<MenuItem checked={archivedOpen} toggle onselect={() => ((moreAt = null), toggleArchived(!archivedOpen))}>Show archived</MenuItem>
								<MenuDivider />
								<MenuItem icon="sliders-horizontal" submenuLabel="Columns">
									Columns
									{#snippet submenu()}
										<MenuItem checked={columns === 0} onselect={() => ((columns = 0), (moreAt = null))}>As many as fit</MenuItem>
										<MenuItem checked={columns === 2} onselect={() => ((columns = 2), (moreAt = null))}>2</MenuItem>
										<MenuItem checked={columns === 3} onselect={() => ((columns = 3), (moreAt = null))}>3</MenuItem>
									{/snippet}
								</MenuItem>
							</Menu>
						{/if}
						{#if home.projects.length === 0}
							<EmptyState title="Nothing is shared with you yet" icon="box" size="sm">When someone shares a project with you, it shows here.</EmptyState>
						{/if}
						<div
							class={["p-projgrid", columns && `cols-${columns}`]}
							role="list"
							aria-label="Project cards"
							ondragover={(e) => e.preventDefault()}
							ondrop={(e) => {
								e.preventDefault();
								drop(null);
							}}
						>
							{#each cardsInOrder as p (p.id)}
								<ProjectCard
									project={p}
									href={projectHref(org, p)}
									hueClass={hueClass(p.colour)}
									draggable={!home.guest && !phone && sort === "custom"}
									uploading={uploading === p.id}
									ondropfiles={!home.guest && ondropfiles ? (files) => ondropfiles(p, files) : undefined}
									dragging={dragging === p.id}
									over={over === p.id && !!dragging}
									canArchive={!home.guest}
									archiving={archiving === p.id}
									ondragstart={() => (dragging = p.id)}
									ondragend={() => ((dragging = null), (over = null))}
									ondragover={() => (over = p.id)}
									ondrop={() => drop(p.id)}
									onarchive={() => onarchive(p)}
									onduplicate={() => onduplicate(p)}
								/>
							{/each}
							{#if !home.guest}
								<div role="listitem" class="new-slot">
									<button type="button" class="p-projcard new" onclick={() => onnew("project")} data-home-new-card>
										<Icon name="plus" class="p-i" /><span>New project</span><small>Items, docs, files and automations, with repos and a machine</small>
									</button>
								</div>
							{/if}
						</div>
					</section>

					{#if !home.guest}
						<ArchivedFold open={archivedOpen} loaded={archivedLoaded} {archived} error={null} busyId={recovering} ontoggle={toggleArchived} {onrecover} />
					{/if}

					{#if home.shared}<SharedTiles {org} shared={home.shared} agents={home.agents} />{/if}

					<div class={["p-cols p-cols-2", phone && "phone"]}>
						{#if !home.guest}<AgentsRoster {org} agents={home.agents} {keyHue} />{/if}
						<NextRuns {org} runs={home.nextRuns} total={home.automations} {keyHue} />
					</div>
				</div>

				<div class="p-vstack p-gap14">
					{#if !home.guest}<MachinesCard {org} machines={home.machines} yours={facts?.machine ?? null} projects={home.projects} runDefault={home.runDefault} />{/if}
					{#if cards}<div class="p-vstack p-gap14" data-slot-host="home.card">{@render cards()}</div>{/if}
					<ActivityCard {org} activity={home.activity} guest={home.guest} {keyHue} agents={home.agents} />
					{#if ondropfiles && !home.guest && home.projects.length && !phone}
						<div class="p-dropzone" data-home-dropzone><Icon name="upload" class="p-i" />Drop files or folders on a project to add them</div>
					{/if}
				</div>
			</div>
		{/if}
	</div>
</div>

<style>
	.first {
		display: flex;
		flex-direction: column;
		gap: var(--s4);
	}
	button.p-projcard.new {
		font: inherit;
		cursor: pointer;
	}
	.phone {
		grid-template-columns: minmax(0, 1fr);
	}
	/* "5 items need you" gives way before the org's name, Invite and New do. */
	.org-title {
		flex: 0 0 auto;
		max-width: 60%;
	}
	.needs,
	.github {
		flex: 0 1 auto;
		min-width: 0;
	}
	.people {
		display: inline-flex;
		text-decoration: none;
	}
	/* A tablet-wide head keeps the name, what needs you, Invite and New: the people strip and GitHub go first. */
	.home-head {
		container-type: inline-size;
	}
	@container (max-width: 640px) {
		.people,
		.github {
			display: none;
		}
	}
	/* Columns… holds where the card has room; a narrow one still drops to two, then one. */
	@container (min-width: 561px) {
		.projects :global(.p-projgrid.cols-2) {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		.projects :global(.p-projgrid.cols-3) {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}
	/* The columns follow the room the page has, not the window: one column in a narrow pane or a phone-wide frame. */
	.home-body {
		container-type: inline-size;
	}
	@container (max-width: 720px) {
		.home-body :global(.p-home-cols),
		.home-body :global(.p-cols-2) {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	.home-body :global(.p-cols > *) {
		min-width: 0;
	}
	/* Three cards a row while each has room for its counts; fewer in a narrow column (a docked panel, a small window). */
	.projects {
		container-type: inline-size;
	}
	/* The New project card's list item: the card fills its grid cell. */
	.new-slot {
		display: grid;
	}
	@container (max-width: 560px) {
		.projects :global(.p-projgrid) {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
	@container (max-width: 340px) {
		.projects :global(.p-projgrid) {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
