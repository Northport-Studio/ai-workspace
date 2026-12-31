<script lang="ts">
	/*
	 * The org home (plan O3, Pane workspace-home.html), `/[org]/all`: the project cards (drag one to reorder, archive
	 * one from its menu, the archived ones folded below), what is shared across the org, its agents, the next
	 * automation runs, its machines, the cards mods put on it (`home.card`) and recent activity. A guest sees their
	 * cards and activity, nothing org-wide; an org with nothing yet gets the first-run state. Stateless: the page
	 * hands in the home and acts on the callbacks.
	 */
	import type { OrgHome, OrgHomeProject } from "@yard/shared/contract";
	import { Alert, Button, EmptyState, Icon, Skeleton } from "@yard/shared/ui";
	import type { Snippet } from "svelte";
	import type { WorkspaceDto } from "#lib/state/workspace.svelte.ts";
	import ActivityCard from "./ActivityCard.svelte";
	import AgentsRoster from "./AgentsRoster.svelte";
	import ArchivedFold from "./ArchivedFold.svelte";
	import MachinesCard from "./MachinesCard.svelte";
	import NewMenu from "./NewMenu.svelte";
	import NextRuns from "./NextRuns.svelte";
	import { projectHref, type NewChoice } from "./org-home.ts";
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
		archived?: WorkspaceDto[];
		archivedLoaded?: boolean;
		archiving?: string | null;
		recovering?: string | null;
		/** Cards mods put on the org home (`home.card` views). */
		cards?: Snippet;
		onretry: () => void;
		/** Card `id` dropped where card `before` is (null: last). */
		onmove: (id: string, before: string | null) => void;
		onnew: (choice: NewChoice) => void;
		onarchive: (project: OrgHomeProject) => void;
		onduplicate: (project: OrgHomeProject) => void;
		/** The Archived fold opened for the first time. */
		onarchivedopen: () => void;
		onrecover: (workspace: WorkspaceDto) => void;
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
		onretry,
		onmove,
		onnew,
		onarchive,
		onduplicate,
		onarchivedopen,
		onrecover,
	}: Props = $props();

	let dragging = $state<string | null>(null); // ui-state: the card being dragged
	let over = $state<string | null>(null); // ui-state: the card it would land before
	let archivedOpen = $state(false); // ui-state: the Archived fold is open

	const hueClass = (colour: string | null | undefined) => {
		const n = hue(colour);
		return n === null ? "all" : `p-hue${n}`;
	};
	const keyHue = (key: string | null) => {
		const p = home?.projects.find((x) => x.key === key);
		return p ? hueClass(p.colour) : "all";
	};
	const firstRun = $derived(!!home && !home.guest && home.projects.length === 0);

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

<div class="p-main-head">
	<div class="p-main-title org-title">
		<span class="p-avatar sm p-orgmark p-hue5" aria-hidden="true">{(home?.org.name ?? org).slice(0, 2).toUpperCase()}</span>
		{home?.org.name ?? org}
	</div>
	{#if home && home.needsYou > 0}
		<a class="p-chip needs" href={`/${org}/inbox`} data-home-needs-you><Icon name="hand" class="p-i" /><span class="p-chip-title">{home.needsYou} {home.needsYou === 1 ? "item needs" : "items need"} you</span></a>
	{/if}
	<div class="p-main-actions">
		{#if !phone}<Button href={`/${org}/settings/members`} icon="user-plus" variant="ghost">Invite</Button>{/if}
		<NewMenu guest={home?.guest ?? false} onpick={onnew} />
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
				<EmptyState title="Create your first project" icon="box">
					A project holds items, docs, files and automations, with the repos and machines they use.
					{#snippet action()}
						<span class="p-hstack p-gap2">
						<Button variant="primary" icon="plus" onclick={() => onnew("project")}>New project</Button>
						{#if home.machines.length === 0}<Button icon="server" href={`/${org}/settings/machines`}>Connect a machine</Button>{/if}
					</span>
					{/snippet}
				</EmptyState>
				<div class={["p-cols p-cols-2", phone && "phone"]}>
					<MachinesCard {org} machines={home.machines} />
					{#if home.shared}<AgentsRoster {org} agents={home.agents} />{/if}
				</div>
			</div>
		{:else if home}
			{#if orderError}<Alert tone="warning" title="The new order was not saved">{orderError}</Alert>{/if}
			{#if archiveError}<Alert tone="danger" title="Archive">{archiveError}</Alert>{/if}
			<div class={["p-cols p-home-cols", phone && "phone"]}>
				<div class="p-vstack p-gap14">
					<section class="p-card projects" aria-label="Projects">
						<div class="p-card-head">
							<Icon name="box" class="p-i" />Projects<span class="p-c3">{home.projects.length} · {home.guest ? "the ones shared with you" : "everything else is grouped by these"}</span>
						</div>
						{#if home.projects.length === 0}
							<EmptyState title="Nothing is shared with you yet" icon="box" size="sm">When someone shares a project with you, it shows here.</EmptyState>
						{/if}
						<div
							class="p-projgrid"
							role="list"
							aria-label="Project cards"
							ondragover={(e) => e.preventDefault()}
							ondrop={(e) => {
								e.preventDefault();
								drop(null);
							}}
						>
							{#each home.projects as p (p.id)}
								<ProjectCard
									project={p}
									href={projectHref(org, p)}
									hueClass={hueClass(p.colour)}
									draggable={!home.guest && !phone}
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

					{#if home.shared}<SharedTiles {org} shared={home.shared} />{/if}

					<div class={["p-cols p-cols-2", phone && "phone"]}>
						{#if !home.guest}<AgentsRoster {org} agents={home.agents} />{/if}
						<NextRuns {org} runs={home.nextRuns} {keyHue} />
					</div>
				</div>

				<div class="p-vstack p-gap14">
					{#if !home.guest}<MachinesCard {org} machines={home.machines} />{/if}
					{#if cards}<div class="p-vstack p-gap14" data-slot-host="home.card">{@render cards()}</div>{/if}
					<ActivityCard {org} activity={home.activity} guest={home.guest} {keyHue} />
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
	.needs {
		flex: 0 1 auto;
		min-width: 0;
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
