<script lang="ts">
	/*
	 * The project home (plan O, O7; Pane project-home): `/[org]/[KEY]`. The head (members, Playtest, Ask, `#m-run`), where
	 * the project is stored, then its prototypes, items with the cycle, docs, repos and worktrees (`#m-tree`,
	 * `#m-branch-new`), automations and apps, and recent activity. Every card has its own empty state; on a phone the
	 * columns stack. Stateless: the page hands in the home and does what the callbacks ask.
	 */
	import { timeAgo } from "@yard/shared";
	import type { ProjectHome, ProjectHomeWorktree } from "@yard/shared/contract";
	import { Alert, AvatarStack, Badge, Button, EmptyState, Icon, IconButton, Menu, MenuItem, Progress, Skeleton } from "@yard/shared/ui";
	import type { IconName } from "@yard/shared/ui/icons.ts";
	import type { Snippet } from "svelte";
	import { STATUS_MARKS } from "#lib/items/format.ts";
	import BranchNewMenu from "./BranchNewMenu.svelte";
	import { appState, branchMenu, cyclePercent, endsOn, homeLinks, runMenu, type RunChoice, type TreeAction, treeMenu } from "./project-home.ts";
	import RunMenu from "./RunMenu.svelte";
	import StorageStrip from "./StorageStrip.svelte";
	import TreeMenu from "./TreeMenu.svelte";

	interface Props {
		org: string;
		/** The project's key in the URL (`SHED`), for its links before the home loads. */
		projectKey: string;
		/** The name the shell knows, for the head before the home loads. */
		name: string;
		hue: number | null;
		home: ProjectHome | null;
		loading: boolean;
		error: string | null;
		running: boolean;
		busy: RunChoice | "stop" | null;
		runError: string | null;
		onretry: () => void;
		onrun: (choice: RunChoice) => void;
		onstop: () => void;
		onask: () => void;
		onplaytest: () => void;
		ontree: (tree: ProjectHomeWorktree, action: TreeAction) => void;
		onbranch: (repo: string) => void;
		/** "Duplicate project…" in the head's ⋯ menu (editors). */
		onduplicate?: () => void;
		/** The `project.overview.card` slot: cards mods add, after the project's own. */
		cards?: Snippet;
	}

	let { org, projectKey, name, hue, home, loading, error, running, busy, runError, onretry, onrun, onstop, onask, onplaytest, ontree, onbranch, onduplicate, cards }: Props = $props();

	let moreAt = $state<HTMLElement | null>(null); // ui-state: the head's ⋯ menu is open under this button

	const links = $derived(homeLinks(org, home?.project.key ?? projectKey));
	const runItems = $derived(home ? runMenu(home) : []);
	const agent = $derived(home?.project.defaultAgent ?? null);
	const canEdit = $derived(home?.project.canEdit ?? false);
	const machineOff = $derived(!!home?.machine && !home.machine.online);
	const boxItem = $derived(runItems.find((i) => i.id === "box"));
	const activityIcon: Record<ProjectHome["activity"][number]["kind"], IconName> = { item: "circle-dot", doc: "file-text", prototype: "layout-template", app: "app-window" };
	const activityHref = (a: ProjectHome["activity"][number]) =>
		a.kind === "item" && a.ref ? links.item(a.ref) : a.kind === "app" ? links.app(a.id) : a.kind === "doc" ? links.docs : links.prototypes;
	const prState = (t: ProjectHomeWorktree) => (t.pr?.state === "merged" ? { label: "Merged", tone: "success" as const } : t.pr?.state === "closed" ? { label: "Closed", tone: "neutral" as const } : t.pr ? { label: `PR #${t.pr.number}`, tone: "info" as const } : null);
	const tone = (t: string) => (t === "neutral" ? "p-c3" : `p-t-${t}`);
</script>

<div class="ph">
<div class="p-main-head" data-project-head>
	<div class="p-main-title">
		<span class={["p-pdot", hue === null ? "all" : `p-hue${hue}`]} aria-hidden="true"></span>
		{home?.project.name ?? name}
		{#if home?.project.key}<span class="p-scope-key">{home.project.key}</span>{/if}
	</div>
	<div class="p-main-actions">
		{#if home && home.members.length}<span class="members" title={home.members.map((m) => m.name).join(", ")}><AvatarStack people={home.members} max={4} /></span>{/if}
		<Button variant="ghost" icon="gamepad-2" disabled={!home} onclick={onplaytest} data-playtest>Playtest</Button>
		<Button variant="ghost" icon="bot" onclick={onask} title="⌘J">{agent ? `Ask ${agent}` : "Ask"}</Button>
		{#if home}<RunMenu items={runItems} {running} {busy} name={home.project.name} {onrun} {onstop} />{/if}
		{#if home && canEdit && onduplicate}
			<IconButton label="More for {home.project.name}" haspopup="menu" expanded={!!moreAt} onclick={(e) => (moreAt = moreAt ? null : (e.currentTarget as HTMLElement))} data-project-more><Icon name="ellipsis" class="p-i" /></IconButton>
			{#if moreAt}
				<Menu anchor={moreAt} label="{home.project.name} actions" placement="bottom-end" onclose={() => (moreAt = null)}>
					<MenuItem icon="copy" onselect={() => ((moreAt = null), onduplicate())}>Duplicate project…</MenuItem>
				</Menu>
			{/if}
		{/if}
	</div>
</div>

<div class="p-main-body" data-page="project-home">
	<div class="p-pg">
		{#if error && !home}
			<Alert tone="danger" title="The project home did not load">
				{error}
				{#snippet action()}<Button size="sm" icon="refresh-cw" onclick={onretry}>Try again</Button>{/snippet}
			</Alert>
		{:else if loading && !home}
			<div class="p-cols p-home-cols cols" aria-busy="true">
				<div class="p-vstack p-gap14">
					{#each [1, 2, 3] as n (n)}<div class="p-card skel"><Skeleton shape="title" width="40%" /><Skeleton /><Skeleton width="70%" /></div>{/each}
				</div>
				<div class="p-vstack p-gap14"><div class="p-card skel"><Skeleton /><Skeleton width="60%" /></div></div>
			</div>
		{:else if home}
			{#if machineOff && home.machine}
				<Alert tone="warning" title="Machine offline" data-machine-offline>
					{home.machine.name} is offline, so agents and runs here wait for it.
					{#snippet action()}
						<Button size="sm" icon="laptop" disabled title="Wake it from Yard for desktop on that machine">Wake</Button>
						<Button size="sm" icon="server" disabled={!!boxItem?.disabled} title={boxItem?.reason ?? undefined} onclick={() => onrun("box")}>{boxItem?.label ?? "Run on box"}</Button>
					{/snippet}
				</Alert>
			{/if}
			{#if runError}<Alert tone="danger" title="It did not run" data-run-error>{runError}</Alert>{/if}

			<StorageStrip name={home.project.name} storage={home.storage} filesHref={links.files} />

			<div class="p-cols p-home-cols cols">
				<div class="p-vstack p-gap14">
					<section class="p-card" aria-label="Prototypes" data-card="prototypes">
						<div class="p-card-head">
							<Icon name="layout-template" class="p-i o-prototype" />Prototypes<span class="p-c3">{home.prototypes.count}</span>
							<span class="head-end"><Button size="sm" variant="ghost" icon="plus" href={links.prototypes} disabled={!canEdit}>Build prototype</Button></span>
						</div>
						{#if home.prototypes.rows.length}
							<div class="p-list">
								{#each home.prototypes.rows as p (p.id)}
									<a class="p-row" href={links.prototype(p.path)}>
										<Icon name="layout-template" class="p-i o-prototype" />
										<span class="p-row-main"><span class="p-row-title">{p.title}</span></span>
										<span class="p-c3 p-sm">{timeAgo(p.updatedAt)}</span>
									</a>
								{/each}
							</div>
						{:else}
							<EmptyState title="No prototypes yet" size="sm">Describe a screen and an agent builds a clickable prototype.</EmptyState>
						{/if}
					</section>

					<section class="p-card" aria-label="Items" data-card="items">
						<div class="p-card-head">
							<Icon name="circle-dot" class="p-i o-issue" />Items<span class="p-c3">{home.items.count} open</span>
							<span class="head-end"><Button size="sm" variant="ghost" icon="plus" href={links.newItem} disabled={!canEdit}>New item</Button></span>
						</div>
						{#if home.items.cycle}
							{@const c = home.items.cycle}
							<div class="cycle" data-cycle>
								<span class="p-sm">{c.name}</span>
								<Progress value={cyclePercent(c)} tone="success" label={`${c.name}: ${c.done} of ${c.total} done`} />
								<span class="p-c3 p-sm p-num">{c.done} of {c.total} · ends {endsOn(c.endsOn)}</span>
							</div>
						{/if}
						{#if home.items.rows.length}
							<div class="p-list">
								{#each home.items.rows as i (i.id)}
									{@const mark = STATUS_MARKS[i.status]}
									<a class="p-row" href={links.item(i.ref)}>
										<Icon name={mark.icon} class={`p-i ${tone(mark.tone)}`} />
										<span class="p-mono p-c3">{i.ref}</span>
										<span class="p-row-main"><span class="p-row-title">{i.title}</span></span>
										{#if i.assignee}<span class="p-c3 p-sm p-ell assignee">{#if i.assignee.kind === "agent"}<Icon name="bot" size="sm" class="p-i sm" />{/if}{i.assignee.name}</span>{/if}
									</a>
								{/each}
							</div>
						{:else}
							<EmptyState title="Nothing open" size="sm">New items show here until they are done.</EmptyState>
						{/if}
					</section>

					<section class="p-card" aria-label="Docs" data-card="docs">
						<div class="p-card-head"><Icon name="file-text" class="p-i o-doc" />Docs<span class="p-c3">{home.docs.count}</span><span class="head-end"><Button size="sm" variant="ghost" href={links.docs}>All docs</Button></span></div>
						{#if home.docs.rows.length}
							<div class="p-list">
								{#each home.docs.rows as d (d.id)}
									<a class="p-row" href={links.doc(d.path)}>
										<Icon name="file-text" class="p-i o-doc" />
										<span class="p-row-main"><span class="p-row-title">{d.title}</span></span>
										<span class="p-c3 p-sm">{timeAgo(d.updatedAt)}</span>
									</a>
								{/each}
							</div>
						{:else}
							<EmptyState title="No docs yet" size="sm">Plans, specs and notes for the project live here.</EmptyState>
						{/if}
					</section>

					<section class="p-card" aria-label="Repos and worktrees" data-card="repos">
						<div class="p-card-head">
							<Icon name="git-branch" class="p-i" />Repos<span class="p-c3">{home.repos.length} · {home.worktrees.length} {home.worktrees.length === 1 ? "worktree" : "worktrees"}</span>
							<span class="head-end"><BranchNewMenu rows={branchMenu(home.repos)} disabled={!canEdit} onselect={onbranch} /></span>
						</div>
						{#if home.worktrees.length}
							<div class="p-list">
								{#each home.worktrees as t (t.id)}
									{@const pr = prState(t)}
									<div class="p-row tall" data-worktree={t.branch}>
										<Icon name="git-branch" class="p-i" />
										<span class="p-row-main">
											<span class="p-row-title p-mono">{t.branch}</span>
											<span class="p-row-sub">{t.repo} · from {t.base}{t.itemRef ? ` · ${t.itemRef}` : ""}</span>
										</span>
										{#if t.ahead}<span class="p-c3 p-sm p-num" title={`${t.ahead} commits ahead of ${t.base}`}>↑{t.ahead}</span>{/if}
										{#if t.dirty}<span class="p-t-warning p-sm p-num" title={`${t.dirty} changed files`}>●{t.dirty}</span>{/if}
										{#if pr}<Badge tone={pr.tone} icon={pr.label === "Merged" ? "git-merge" : "git-pull-request"}>{pr.label}</Badge>{/if}
										<TreeMenu branch={t.branch} items={treeMenu(t, canEdit, agent)} onselect={(a) => ontree(t, a)} />
									</div>
								{/each}
							</div>
						{:else if home.repos.length}
							<EmptyState title="No worktrees" size="sm">Start work on an item and its branch shows here.</EmptyState>
						{:else}
							<EmptyState title="No repositories" size="sm">Connect a repository in the project's settings. <a href={links.settings}>Settings</a></EmptyState>
						{/if}
					</section>
					{@render cards?.()}
				</div>

				<div class="p-vstack p-gap14">
					<section class="p-card" aria-label="Apps" data-card="apps">
						<div class="p-card-head"><Icon name="app-window" class="p-i" />Apps<span class="p-c3">{home.apps.length}</span><span class="head-end"><Button size="sm" variant="ghost" icon="rocket" href={links.deploy} disabled={!canEdit}>Deploy</Button></span></div>
						{#if home.apps.length}
							<div class="p-list">
								{#each home.apps as a (a.id)}
									{@const s = appState(a)}
									<a class="p-row tall" href={links.app(a.id)}>
										<span class="p-kind sm k-app"><Icon name="app-window" class="p-i" /></span>
										<span class="p-row-main"><span class="p-row-title">{a.title}</span><span class="p-row-sub">{a.runsOn ? `on ${a.runsOn.name}` : "not placed"}</span></span>
										<Badge tone={s.tone}>{s.label}</Badge>
									</a>
								{/each}
							</div>
						{:else}
							<EmptyState title="No apps" size="sm">Deploy a demo and it gets a link; Run locally and Playtest run it.</EmptyState>
						{/if}
					</section>

					<section class="p-card" aria-label="Automations" data-card="automations">
						<div class="p-card-head"><Icon name="workflow" class="p-i" />Automations<span class="p-c3">{home.automations.length}</span><span class="head-end"><Button size="sm" variant="ghost" href={links.automations}>All</Button></span></div>
						{#if home.automations.length}
							<div class="p-list">
								{#each home.automations as a (a.id)}
									<a class="p-row tall" href={a.fromOrg ? links.orgAutomations : links.automations} data-automation={a.slug}>
										<span class="p-kind sm k-auto"><Icon name="clock" class="p-i" /></span>
										<span class="p-row-main">
											<span class="p-row-title">{a.title}</span>
											<span class="p-row-sub">{!a.enabled ? "Paused" : a.nextRunAt ? `Next ${new Date(a.nextRunAt).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" })}` : "On a trigger"}</span>
										</span>
										{#if a.fromOrg}<Badge icon="building-2">from org</Badge>{/if}
										{#if a.lastHealth === "failing"}<Badge tone="danger">Failing</Badge>{/if}
									</a>
								{/each}
							</div>
						{:else}
							<EmptyState title="No automations" size="sm">Schedules and triggers that run agents or scripts for the project.</EmptyState>
						{/if}
					</section>

					<section class="p-card" aria-label="Activity" data-card="activity">
						<div class="p-card-head"><Icon name="activity" class="p-i" />Activity</div>
						{#if home.activity.length}
							<div class="p-list">
								{#each home.activity as a (`${a.kind}:${a.id}`)}
									<a class="p-row" href={activityHref(a)}>
										<Icon name={activityIcon[a.kind]} class="p-i p-c3" />
										<span class="p-row-main"><span class="p-row-title">{a.ref ? `${a.ref} ` : ""}{a.title}</span></span>
										<span class="p-c3 p-sm">{timeAgo(a.at)}</span>
									</a>
								{/each}
							</div>
						{:else}
							<EmptyState title="Nothing yet" size="sm">Changes to items, docs, prototypes and apps show here.</EmptyState>
						{/if}
					</section>
				</div>
			</div>
		{/if}
	</div>
</div>
</div>

<style>
	/* The home stacks by its own width (a phone, a narrow pane), not the window's. */
	.ph {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-height: 0;
		min-width: 0;
		container-type: inline-size;
	}
	.head-end {
		margin-left: auto;
		display: inline-flex;
		gap: var(--s1);
	}
	.members {
		display: inline-flex;
		margin-right: var(--s2);
	}
	.cycle {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: center;
		gap: var(--s3);
		padding: var(--s2) var(--s4);
	}
	.assignee {
		display: inline-flex;
		align-items: center;
		gap: var(--s1);
		max-width: 40%;
	}
	.skel {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		padding: var(--s4);
	}
	@container (max-width: 760px) {
		.cols {
			grid-template-columns: minmax(0, 1fr);
		}
		.cycle {
			grid-template-columns: minmax(0, 1fr);
			gap: var(--s1);
		}
		.p-main-head {
			flex-wrap: wrap;
			height: auto;
			row-gap: var(--s2);
			padding-block: var(--s2);
		}
		.p-main-actions {
			flex-wrap: wrap;
		}
		.members {
			display: none;
		}
	}
</style>
