<script lang="ts">
	/*
	 * The project home (plan O, O7; Pane project-home, round 3): `/[org]/[KEY]`. The head (members, Comments,
	 * Playtest, Ask, `#m-run`); the project head (its lede, its channel, who else uses its repositories); where it is
	 * stored; prototypes as poster cards; items with the cycle and Start work; docs; repos and worktrees (`#m-tree`,
	 * `#m-branch-new`); apps with their uptime; automations; and the activity, filtered, with mentions from other
	 * projects keyed. Every card has its own empty state; on a phone the columns stack. Stateless: the page hands in the
	 * home and does what the callbacks ask.
	 */
	import { plural, timeAgo } from "@yard/shared";
	import type { ProjectHome, ProjectHomeActor, ProjectHomeItem, ProjectHomeWorktree } from "@yard/shared/contract";
	import { AgentMark, agentMarkFor, Alert, Avatar, AvatarStack, Badge, Button, EmptyState, Icon, IconButton, Menu, MenuItem, Progress, Skeleton } from "@yard/shared/ui";
	import type { IconName } from "@yard/shared/ui/icons.ts";
	import type { Snippet } from "svelte";
	import { goto } from "$app/navigation";
	import { pageChrome } from "#lib/shell/panel/slots.svelte.ts";
	import { uptimeBars } from "#lib/apps/hosted.ts";
	import { STATUS_MARKS } from "#lib/items/format.ts";
	import BranchNewMenu from "./BranchNewMenu.svelte";
	import {
		ACTIVITY_FILTERS,
		type ActivityFilter,
		activityVerb,
		appState,
		branchMenu,
		canStart,
		cyclePercent,
		endsOn,
		filterActivity,
		homeLinks,
		homeChrome,
		hueOfColour,
		objectMeta,
		runMenu,
		type RunChoice,
		type TreeAction,
		treeMenu,
	} from "./project-home.ts";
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
		/** The prototype cards' posters by prototype id; a card without one shows its icon. */
		posters?: Record<string, string>;
		onretry: () => void;
		onrun: (choice: RunChoice) => void;
		onstop: () => void;
		onask: () => void;
		onplaytest: () => void;
		ontree: (tree: ProjectHomeWorktree, action: TreeAction) => void;
		onbranch: (repo: string) => void;
		/** The head's Comments: the right panel's Comments tab, on the project. */
		oncomments?: () => void;
		/** "Duplicate project…" in the head's ⋯ menu (editors). */
		onduplicate?: () => void;
		/** "Machine offline"'s Wake: Wake-on-LAN through another machine on its network. */
		onwake?: () => void;
		waking?: boolean;
		/** Start work on an item nobody has taken yet (the page's `StartWork` split button). */
		startwork?: Snippet<[ProjectHomeItem]>;
		/** The `project.overview.card` slot: cards mods add, after the project's own. */
		cards?: Snippet;
	}

	let { org, projectKey, name, hue, home, loading, error, running, busy, runError, posters = {}, onretry, onrun, onstop, onask, onplaytest, ontree, onbranch, oncomments, onduplicate, onwake, waking = false, startwork, cards }: Props = $props();

	let moreAt = $state<HTMLElement | null>(null); // ui-state: the head's ⋯ menu is open under this button
	let filterAt = $state<HTMLElement | null>(null); // ui-state: the Activity filter menu is open under this button
	let filter = $state<ActivityFilter>("all"); // ui-state: which lines the Activity card shows

	const links = $derived(homeLinks(org, home?.project.key ?? projectKey));
	// The sidebar's sections and the status bar's items for this project (nothing outside the org layout).
	pageChrome("project-home", () => (home ? homeChrome(home, links, (href) => void goto(href)) : {}));
	const runItems = $derived(home ? runMenu(home) : []);
	const agent = $derived(home?.project.defaultAgent ?? null);
	const canEdit = $derived(home?.project.canEdit ?? false);
	const machineOff = $derived(!!home?.machine && !home.machine.online);
	const boxItem = $derived(runItems.find((i) => i.id === "box"));
	const activity = $derived(home ? filterActivity(home.activity, filter) : []);
	const filterLabel = $derived(ACTIVITY_FILTERS.find((f) => f.id === filter)?.label ?? "Everything");
	const activityIcon: Record<ProjectHome["activity"][number]["kind"], IconName> = { item: "circle-dot", doc: "file-text", prototype: "layout-template", app: "app-window", link: "link" };
	const activityHref = (a: ProjectHome["activity"][number]) =>
		a.ref ? links.item(a.ref) : a.kind === "app" ? links.app(a.id) : a.kind === "doc" ? links.docs : a.kind === "prototype" ? links.prototypes : links.base;
	const prState = (t: ProjectHomeWorktree) => (t.pr?.state === "merged" ? { label: "Merged", tone: "success" as const } : t.pr?.state === "closed" ? { label: "Closed", tone: "neutral" as const } : t.pr ? { label: `PR #${t.pr.number}`, tone: "info" as const } : null);
	const tone = (t: string) => (t === "neutral" ? "p-c3" : `p-t-${t}`);
	const commentsLabel = $derived(home?.project.comments ? `${home.project.comments} ${home.project.comments === 1 ? "comment" : "comments"}` : "Comments");
</script>

{#snippet actor(who: ProjectHomeActor)}
	{#if who.kind === "agent"}<AgentMark {...agentMarkFor(who.name.toLowerCase())} size="sm" title={who.name} />{:else}<Avatar name={who.name} size={18} />{/if}
{/snippet}

{#snippet itemLine(i: ProjectHomeItem)}
	{@const mark = STATUS_MARKS[i.status]}
	<Icon name={mark.icon} class={`p-i ${tone(mark.tone)}`} />
	<span class="p-mono p-c3 p-key">{i.ref}</span>
	<span class="p-row-main"><span class="p-row-title">{i.title}</span></span>
	{#if i.assignee}<span class="p-c3 p-sm p-ell assignee">{#if i.assignee.kind === "agent"}<Icon name="bot" size="sm" class="p-i sm" />{/if}{i.assignee.name}</span>{/if}
{/snippet}

<div class="ph">
<div class="p-main-head" data-project-head>
	<div class="p-main-title">
		<span class={["p-pdot", hue === null ? "all" : `p-hue${hue}`]} aria-hidden="true"></span>
		{home?.project.name ?? name}
		{#if home?.project.key}<span class="p-scope-key">{home.project.key}</span>{/if}
	</div>
	<div class="p-main-actions">
		{#if home && home.members.length}<span class="members" title={home.members.map((m) => m.name).join(", ")}><AvatarStack people={home.members} max={4} /></span>{/if}
		{#if home && oncomments}<IconButton label={commentsLabel} onclick={oncomments} data-project-comments><Icon name="message-square" class="p-i" /></IconButton>{/if}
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
			<div class="p-projhead projhead" data-projhead>
				<span class={["p-projhead-dot", hue !== null && `p-hue${hue}`]} aria-hidden="true"></span>
				<div class="p-projhead-main">
					<h1>{home.project.name}{#if home.project.key}<span class="p-scope-key">{home.project.key}</span>{/if}</h1>
					{#if home.project.description}<span class="p-c3 lede" title={home.project.description}>{home.project.description}</span>{/if}
				</div>
				{#if home.channel || home.usedBy.length}
					<span class="p-chips p-nowrap chips">
						{#if home.channel}<a class="p-chip" data-type="message" href={links.chat(home.channel.id)} data-channel><Icon name="hash" class="p-i" /><span class="p-chip-title">{home.channel.name}</span></a>{/if}
						{#each home.usedBy as other (other.id)}
							{@const otherHue = hueOfColour(other.colour)}
							<a class="p-chip" data-type="project" href={links.project(other)} data-used-by={other.key ?? other.slug}><span class={["p-pdot", otherHue === null ? "all" : `p-hue${otherHue}`]} aria-hidden="true"></span><span class="p-chip-title">Used by {other.name}</span></a>
						{/each}
					</span>
				{/if}
			</div>

			{#if machineOff && home.machine}
				<Alert tone="warning" title="Machine offline" data-machine-offline>
					{home.machine.name} is offline, so agents and runs here wait for it.
					{#snippet action()}
						{#if home.machine?.kind === "computer"}<Button size="sm" icon="alarm-clock" disabled={!onwake} loading={waking} title="Wake-on-LAN, sent by another of your machines on its network" onclick={onwake} data-machine-wake>Wake</Button>{/if}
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
							<span class="head-end"><Button size="sm" variant="ghost" icon="plus" href={links.prototypes} disabled={!canEdit}>Build prototype</Button><Button size="sm" variant="ghost" href={links.prototypes}>All</Button></span>
						</div>
						{#if home.prototypes.rows.length}
							<div class="p-protos protos">
								{#each home.prototypes.rows as p (p.id)}
									<a class="p-proto" href={links.prototype(p.path)} data-prototype={p.id}>
										<span class="p-proto-thumb">
											{#if posters[p.id]}<img src={posters[p.id]} alt="" />{:else}<span class="thumb-none"><Icon name="layout-template" class="p-i" /></span>{/if}
										</span>
										<span class="p-proto-title"><Icon name="layout-template" class="p-i" /><span class="p-ell">{p.title}</span></span>
										<span class="p-proto-meta">{objectMeta(p, timeAgo(p.updatedAt))}</span>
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
							<span class="head-end">
								<Button size="sm" variant="ghost" icon="plus" href={links.newItem} disabled={!canEdit}>New item</Button>
								<Button size="sm" variant="ghost" icon="kanban" href={links.board} data-board>Board</Button>
								<Button size="sm" variant="ghost" href={links.items}>All</Button>
							</span>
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
									{#if startwork && canEdit && canStart(i)}
										<div class="p-row startable" data-item={i.ref}>
											<a class="row-link" href={links.item(i.ref)}>{@render itemLine(i)}</a>
											<span class="start">{@render startwork(i)}</span>
										</div>
									{:else}
										<a class="p-row" href={links.item(i.ref)} data-item={i.ref}>{@render itemLine(i)}</a>
									{/if}
								{/each}
							</div>
						{:else}
							<EmptyState title="Nothing open" size="sm">New items show here until they are done.</EmptyState>
						{/if}
					</section>

					<section class="p-card" aria-label="Docs" data-card="docs">
						<div class="p-card-head">
							<Icon name="file-text" class="p-i o-doc" />Docs<span class="p-c3">{home.docs.count}</span>
							<span class="head-end"><Button size="sm" variant="ghost" icon="plus" href={links.newDoc} disabled={!canEdit} data-new-doc>New doc</Button><Button size="sm" variant="ghost" href={links.docs}>All</Button></span>
						</div>
						{#if home.docs.rows.length}
							<div class="p-list">
								{#each home.docs.rows as d (d.id)}
									<a class="p-row" href={links.doc(d.path)}>
										<Icon name="file-text" class="p-i o-doc" />
										<span class="p-row-main"><span class="p-row-title">{d.title}</span></span>
										{#if d.madeFor}<span class="p-mono p-c3 p-sm tag" title="Made for {d.madeFor}">{d.madeFor}</span>{/if}
										<span class="p-row-meta">{objectMeta({ author: d.author, madeFor: null }, timeAgo(d.updatedAt))}</span>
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
										{#if t.agent}<AgentMark {...agentMarkFor(t.agent.provider ?? t.agent.name.toLowerCase())} size="sm" title={`${t.agent.name} works here`} data-tree-agent />{/if}
										{#if t.ahead}<span class="p-c3 p-sm p-num" title={`${plural(t.ahead, "commit")} ahead of ${t.base}`}>↑{t.ahead}</span>{/if}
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
										{#if a.uptime.length}<span class="p-uptime p-uptime-sm" role="img" aria-label="Uptime, last {a.uptime.length} days" data-uptime>{#each uptimeBars(a.uptime) as bar, n (n)}<i class={bar}></i>{/each}</span>{/if}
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
				</div>
			</div>

			<section class="p-card" aria-label="Activity" data-card="activity">
				<div class="p-card-head">
					<Icon name="history" class="p-i" />Activity in {home.project.name}<span class="p-c3">{filter === "all" ? "mentions from other projects show their key" : filterLabel}</span>
					<span class="p-card-actions head-end">
						<IconButton label="Filter: {filterLabel}" size={24} haspopup="menu" expanded={!!filterAt} active={filter !== "all"} onclick={(e) => (filterAt = filterAt ? null : (e.currentTarget as HTMLElement))} data-activity-filter><Icon name="list-filter" class="p-i" /></IconButton>
					</span>
					{#if filterAt}
						<Menu anchor={filterAt} label="Show activity" placement="bottom-end" onclose={() => (filterAt = null)}>
							{#each ACTIVITY_FILTERS as f (f.id)}
								<MenuItem icon={f.icon} checked={filter === f.id} onselect={() => ((filter = f.id), (filterAt = null))}>{f.label}</MenuItem>
							{/each}
						</Menu>
					{/if}
				</div>
				{#if activity.length}
					<div class="p-activity-list p-cols-2 p-activity-2 acts">
						{#each activity as a (`${a.kind}:${a.id}:${a.at}`)}
							<a class="p-activity" href={activityHref(a)} data-activity={a.kind}>
								{#if a.actor}{@render actor(a.actor)}{:else}<Icon name={activityIcon[a.kind]} class="p-i" />{/if}
								<span class="p-ell">
									{#if a.actor}<b>{a.actor.name}</b> {activityVerb(a)}{" "}{/if}<b>{a.ref ?? a.title}</b>{#if a.ref}{" "}{a.title}{/if}
									{#if a.from}
										in <span class="p-chip xproj" data-type="project"><span class="p-chip-id"><span class={["p-pdot", hueOfColour(a.from.colour) === null ? "all" : `p-hue${hueOfColour(a.from.colour)}`]} aria-hidden="true"></span>{a.from.key ?? a.from.name}</span></span>
									{/if}
								</span>
								<span class="p-activity-time">{timeAgo(a.at)}</span>
							</a>
						{/each}
					</div>
				{:else if filter !== "all"}
					<EmptyState title="Nothing of that kind" size="sm">Nothing here matches "{filterLabel}". <button type="button" class="p-link" onclick={() => (filter = "all")}>Show everything</button></EmptyState>
				{:else}
					<EmptyState title="Nothing yet" size="sm">Changes to items, docs, prototypes and apps show here, and mentions from other projects.</EmptyState>
				{/if}
			</section>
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
	.projhead {
		padding: var(--s1) 0 var(--s2);
	}
	.chips {
		flex: none;
	}
	/* In a column of the home, not the page's width: as many posters as fit, at least ~150px each. */
	.protos {
		grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
	}
	.thumb-none {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 100%;
		height: 100%;
		background: var(--surface-2);
		color: var(--o-prototype);
	}
	.p-proto-thumb > img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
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
	/* A row with Start work: the link fills it and the split button sits at its end (no button inside a link). */
	.startable {
		gap: var(--s2);
	}
	.row-link {
		display: flex;
		align-items: center;
		gap: inherit;
		flex: 1;
		min-width: 0;
		color: inherit;
		text-decoration: none;
	}
	.start {
		flex: none;
	}
	.tag {
		flex: none;
	}
	.acts > .p-activity {
		text-decoration: none;
		border-radius: var(--r-2);
	}
	.acts > .p-activity:hover {
		background: var(--hover);
	}
	.skel {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		padding: var(--s4);
	}
	@container (max-width: 760px) {
		.cols,
		.acts {
			grid-template-columns: minmax(0, 1fr);
		}
		.projhead {
			flex-wrap: wrap;
		}
		.lede {
			white-space: normal;
		}
		.chips {
			flex-wrap: wrap;
			flex-basis: 100%;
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
	@container (max-width: 480px) {
		/* On a phone the Start work button keeps its row: the assignee and the account give way. */
		.startable .assignee,
		.start :global(.p-acct) {
			display: none;
		}
	}
</style>
