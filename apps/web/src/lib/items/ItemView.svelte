<script lang="ts">
	/*
	 * An item, as its page and the list's split detail show it (step W9): the head (status, the title edited in place
	 * with F2, key and why it has its status, Start work, Close or Reopen, ⋯) over the tabs (Conversation, Plan,
	 * Changes, Outputs, Preview, Terminals, Runs, More). The head is a link zone: drop a thing on it to link it.
	 * Loading, not found, deleted (with Restore) and a setup failure are drawn here too. The page makes the systems.
	 */
	import { page as appPage } from "$app/state";
	import type { Snippet } from "svelte";
	import { AgentMark, agentMarkFor, Alert, agentName, Badge, Button, ConfirmDelete, DropTarget, EmptyState, Icon, IconButton, InlineEdit, Menu, MenuDivider, MenuItem, Skeleton, StartWork, StartWorkSheet, TabBar, type DropState } from "@yard/shared/ui";
	import { copyText } from "@yard/shared/ui/dnd/clipboard.ts";
	import type { AppsView } from "#lib/apps/apps.svelte.ts";
	import type { ProjectPreviews } from "#lib/container/previews.svelte.ts";
	import { goto } from "$app/navigation";
	import { agentSettingsHrefs, menuChoices, type StartWorkState } from "#lib/patterns/start-work.svelte.ts";
	import SetupFailureDetails from "#lib/project/SetupFailureDetails.svelte";
	import type { TerminalList } from "#lib/terminal/list.svelte.ts";
	import type { WorktreeGit } from "#lib/code/git.svelte.ts";
	import ChangesTab from "./ChangesTab.svelte";
	import ItemReposPicker from "./ItemReposPicker.svelte";
	import ItemStatusIcon from "./ItemStatusIcon.svelte";
	import MoreTab from "./MoreTab.svelte";
	import OutputsTab from "./OutputsTab.svelte";
	import PlanTab from "./PlanTab.svelte";
	import type { ItemOutputsView } from "./outputs.svelte.ts";
	import type { RunCardTests } from "#lib/runs/run-card.ts";
	import { readOnlyPlan, type PlanView } from "./plan.svelte.ts";
	import PreviewTab from "./PreviewTab.svelte";
	import TerminalsTab from "./TerminalsTab.svelte";
	import { isWorking } from "./item-step.ts";
	import type { NextStepView } from "./pr.svelte.ts";
	import { PRIORITY_MARKS, stateWords, runLabel, shortAgo, STATUS_MARKS } from "./format.ts";
	import ItemLabelsPicker from "./ItemLabelsPicker.svelte";
	import type { ItemLabels } from "./item-labels.svelte.ts";
	import type { ItemRepos } from "./item-repos.svelte.ts";
	import type { ItemPageState } from "./item.svelte.ts";
	import { overflowTabs, shownTabs, TAB_LABELS, tabValue, type MoreTab as MoreTabId } from "./tabs.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";

	interface Props {
		page: ItemPageState<AppsView, ProjectPreviews, TerminalList>;
		start?: StartWorkState | null;
		/** The repositories its box checks out (`ItemRepos`), made by the page; null leaves them out of the head. */
		repos?: ItemRepos | null;
		/** Its labels (`ItemLabels`), made by the page; null leaves them out of the head. */
		labels?: ItemLabels | null;
		/** The head's repositories picker drawn open (the catalog). */
		reposOpen?: boolean;
		/** In the list's split detail: a compact head with Open full page and Close. */
		split?: boolean;
		fullHref?: string;
		/** Bumped by F2 / ⌘K Rename: opens the title's edit. */
		renameRequest?: number;
		link?: { target: string; state: DropState } | null;
		childHref: (key: string) => string;
		fileHref?: (path: string) => string | null;
		filesHref?: string | null;
		/** The item's conversation (W10, `ItemConversation`), made by the page. */
		conversation?: Snippet;
		/** The Details tab (`DetailsTab`), made by the page. */
		details?: Snippet;
		/** The Plan tab's system (W12, `ItemPlan`); without it the plan is read-only. */
		plan?: PlanView | null;
		/** What the item asks for now (`item-detail.svelte.ts`): the head's one action, on every tab. */
		next?: NextStepView | null;
		/** ⋯ Add description, or Edit description once there is one (`described`). */
		ondescription?: () => void;
		described?: boolean;
		/** More › Screens (W19, `ItemScreens`). */
		screens?: Snippet;
		/** The Raw view (W19, ⌥R): shown instead of the tabs while `rawOpen`. */
		raw?: Snippet;
		rawOpen?: boolean;
		/** Jump to the Plan tab from a step that waits on a person. */
		onanswer?: () => void;
		mods?: Snippet;
		/** The Outputs tab's report, pictures and recordings (W13), and how the last tests went; null leaves only the list. */
		outputs?: ItemOutputsView | null;
		tests?: RunCardTests | null;
		onfollowup?: (title: string, detail: string) => void;
		/** Make item on the Changes tab: a new item from the repository's branch, or its pull request. */
		onmakeitem?: (git: WorktreeGit) => void;
		ontab: (value: string | null) => void;
		onstart?: () => void;
		oncopy?: () => void;
		onclose?: () => void;
		onerror?: (text: string) => void;
		onbacktolist?: () => void;
		/** A phone (W20): Start work opens a sheet, the head wraps, targets are 44px. */
		phone?: boolean;
		/** ⋯ Copy link: the item's address. */
		onlink?: () => void;
		/** ⋯ Open worktree in editor, and the storage box's: its first worktree in Code. */
		editorHref?: string | null;
		/** ⋯ Move to project: the org's other projects; the item goes to the one picked. */
		projects?: readonly { id: string; name: string }[];
		onmoveproject?: (projectId: string) => void;
		/** ⋯ Stop the agent, while it works. */
		onstopagent?: () => void;
	}

	let { page, start = null, repos = null, labels = null, reposOpen = false, split = false, fullHref, renameRequest = 0, link = null, childHref, fileHref, filesHref = null, conversation, details, plan = null, next = null, ondescription, described = false, screens, raw, rawOpen = false, onanswer, mods, outputs = null, tests = null, onfollowup, onmakeitem, ontab, onstart, oncopy, onclose, onerror, onbacktolist, phone = false, onlink, editorHref = null, projects = [], onmoveproject, onstopagent }: Props = $props();
	let startSheet = $state(false); // ui-state: the phone's Start work sheet is open
	const planView = $derived(plan ?? readOnlyPlan(page.container));

	let menuAnchor = $state<HTMLElement | null>(null); // ui-state: the ⋯ menu's button while it is open
	let copiedFailure = $state(false); // ui-state: the setup failure's Copy said Copied
	let menuRename = $state(0); // ui-state: ⋯ Rename's own request, added to the page's
	let titleOpen = $state(false); // ui-state: a phone shows the whole title, not its first two lines
	let phoneRenaming = $state(false); // ui-state: a phone's title is open as its edit (Rename or F2)
	let renameSeen = 0; // ui-state: the rename requests already acted on
	$effect(() => {
		const asked = renameRequest + menuRename;
		if (asked > renameSeen) phoneRenaming = true;
		renameSeen = asked;
	});

	const item = $derived(page.item);
	const mark = $derived(STATUS_MARKS[item?.status ?? "planned"]);
	const priority = $derived(item ? PRIORITY_MARKS[item.priority] : null);
	// The project's mods: Preview off leaves its tab out (plan 05). No shell (the catalog): every tab.
	const shellState = getShellState();
	const shellFrame = shellState?.frame ?? null;
	// The start menu's "Connect another account…" and "Project default…".
	const agentHrefs = $derived(agentSettingsHrefs(shellState?.slug ?? "", shellState?.project?.key));
	const previewOn = $derived(shellFrame?.parts.preview ?? true);
	const made = $derived(page.detail?.outputs ?? null);
	const tabs = $derived(
		shownTabs({ preview: previewOn, box: !!item?.containerId, split, outputs: !!(made?.files.length || made?.reportAt), current: page.tab }).map((id) => ({
			value: id,
			label: TAB_LABELS[id].label,
			icon: TAB_LABELS[id].icon,
			count: id === "changes" && page.diffStat && page.diffStat.add + page.diffStat.del > 0 ? `+${page.diffStat.add} −${page.diffStat.del}` : id === "more" && item && page.detail?.children.length ? page.detail.children.length : undefined,
		})),
	);
	// Pane's tabs overflow: a strip too narrow for every tab (the split detail) keeps the first ones that fit, the
	// chosen one always, and lists the rest in a menu at its end. Widths are kept from when each tab last showed.
	let strip = $state<HTMLElement | null>(null); // ui-state: the tab strip's box, measured
	let stripWidth = $state(0); // ui-state: its width, followed
	let cut = $state<string[]>([]); // ui-state: the tabs in the overflow menu
	let cutAnchor = $state<HTMLElement | null>(null); // ui-state: the overflow button while its menu is open
	const tabWidths = new Map<string, number>(); // ui-state: each tab's drawn width, gap included
	const OVERFLOW_BUTTON = 40;
	$effect(() => {
		const width = stripWidth;
		const order = tabs.map((t) => t.value);
		const current = page.tab;
		const list = strip?.querySelector<HTMLElement>("[role='tablist']");
		if (!list || !width) return;
		const buttons = [...list.querySelectorAll<HTMLElement>(":scope > .p-tab")];
		buttons.forEach((b, i) => {
			if (!b.hidden && order[i]) tabWidths.set(order[i]!, b.offsetWidth + 2);
		});
		const style = getComputedStyle(list);
		const room = list.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
		const next = overflowTabs(order, tabWidths, room, OVERFLOW_BUTTON, current);
		buttons.forEach((b, i) => (b.hidden = next.includes(order[i] ?? "")));
		if (next.join() !== cut.join()) cut = next;
	});
	const working = $derived(!!item && isWorking(item));
	/** Who works on it; the rest (where, for how long, for whom, its last run) is the mark's tooltip. */
	const box = $derived(page.container);
	const worktree = $derived(box?.repos.find((r) => r.mode !== "readonly") ?? null);
	const who = $derived(box?.agent.provider ? agentName(box.agent.provider) : null);
	const runLine = $derived(
		box && !box.unstarted
			? [worktree?.branch, `${shortAgo(box.createdAt)}`, box.createdBy ? `asked by ${box.createdBy.name}` : null, item ? runLabel(item.run) : null].filter((part): part is string => !!part)
			: [],
	);
	const otherProjects = $derived(projects.filter((p) => p.id !== item?.projectId));
	/** The next step's own button, while it has one. */
	const step = $derived(next?.actions.find((a) => a.primary) ?? null);
	/** No agent works on it yet: starting one is the head's action. Known before its box has loaded, so nothing flips. */
	const startNow = $derived(!!start && !(page.container ? !page.container.unstarted : item?.containerId));

	// The box's use and the crew are read when their tab first shows.
	$effect(() => {
		if (page.tab === "terminals" && page.container && !page.boxLoaded) void page.loadBox();
	});
	$effect(() => {
		if (page.tab === "more" && page.more === "crew" && page.container) void page.loadCrew();
	});

	const pick = (value: string) => ontab(tabValue({ tab: value as never, more: value === "more" ? "context" : null, mod: null }));
	const pickMore = (more: MoreTabId) => ontab(tabValue({ tab: "more", more, mod: null }));

	async function rename(title: string) {
		phoneRenaming = false;
		await page.rename(title);
	}

	function copyFailure() {
		const detail = page.failure?.detail;
		if (!detail) return;
		void copyText([page.failure?.message, detail.output ?? ""].filter(Boolean).join("\n\n")).then((ok) => {
			if (!ok) return;
			copiedFailure = true;
			setTimeout(() => (copiedFailure = false), 1500);
		});
	}
</script>

<div class="item" class:split data-item-view={page.status}>
	{#if page.status === "loading"}
		<div class="loading" aria-busy="true"><Skeleton shape="title" width="60%" /><Skeleton width="40%" /><Skeleton height={240} /></div>
	{:else if page.status === "not-found"}
		<EmptyState title="No such item" icon="search" size="page">
			There is no item {page.key} here, or you cannot open it.
			{#snippet action()}{#if onbacktolist}<Button onclick={onbacktolist}>Back to Items</Button>{/if}{/snippet}
		</EmptyState>
	{:else if page.status === "error"}
		<EmptyState title="The item could not be read" icon="triangle-alert" size="page">
			{page.error}
			{#snippet action()}<Button onclick={() => void page.refresh()}>Try again</Button>{/snippet}
		</EmptyState>
	{:else if item}
		<DropTarget label={item.key} kind={link ? "link" : undefined} target={link?.target} state={link?.state ?? "idle"} hint={link ? `Link to ${item.key}` : undefined} hintIcon="link" class="head-zone">
			<!-- Two lines of a fixed height, whatever there is to say: the title with the one action, then the facts. -->
			<header class="head" data-item-head>
				<div class="top">
					<ItemStatusIcon status={item.status} size={18} />
					<span class="key p-mono p-c3" data-item-key>{item.key}</span>
					<div class="title">
						{#if phone && !phoneRenaming}
							<!-- A phone: the title wraps to two lines at most; a tap shows all of it (Rename is in ⋯, or F2). -->
							<button type="button" class="ptitle" class:open={titleOpen} aria-expanded={titleOpen} title={page.title} onclick={() => (titleOpen = !titleOpen)} data-item-title>{page.title}</button>
						{/if}
						<!-- Kept mounted on a phone too, hidden until Rename asks for it, so the request opens its edit. -->
						<div class="edit" title={page.title} hidden={phone && !phoneRenaming} onfocusout={(e) => phone && !(e.currentTarget as HTMLElement).querySelector(".is-error") && (phoneRenaming = false)}>
							<InlineEdit value={page.title} label="Title" requested={renameRequest + menuRename} disabled={page.deleted} validate={(v) => (v.trim() ? (v.length > (page.legacy ? 80 : 300) ? `At most ${page.legacy ? 80 : 300} characters` : null) : "A title is needed")} oncommit={rename} oncancel={() => (phoneRenaming = false)} />
						</div>
					</div>
					<div class="actions">
						{#if page.deleted}<!-- Restore is in the notice under the head. -->
						{:else if page.closed}
							<Button size="sm" icon="rotate-ccw" loading={page.busy === "move"} onclick={() => void (page.container?.closedAt ? page.reopenBox() : page.reopen())} data-item-reopen>Reopen</Button>
						{:else if working}
							{#if onstopagent}<Button size="sm" icon="square" onclick={onstopagent} data-item-stop>Stop</Button>{/if}
						{:else if startNow && start && phone}
							<Button size="sm" variant="primary" icon={start.planFirst ? "list-checks" : "play"} loading={start.starting} onclick={() => (startSheet = true)} data-item-start>{start.planFirst ? "Plan" : "Start"}</Button>
						{:else if startNow && start}
							<StartWork
								agent={start.choice?.agent ?? "claude"}
								account={start.choice?.account ?? ""}
								accounts={menuChoices(start.choices)}
								primary
								onconnect={() => void goto(agentHrefs.connect)}
								ondefault={agentHrefs.projectDefault ? () => void goto(agentHrefs.projectDefault!) : undefined}
								planFirst={start.planFirst}
								places={start.places}
								place={start.place.id}
								busy={start.starting}
								onstart={onstart}
								onpick={(c) => start.pick(c)}
								onplanfirst={(on) => (start.planFirst = on)}
								onplace={(id) => start.pickPlace(id)}
								data-item-start
							/>
						{:else if step && next && page.tab !== "conversation"}
							<!-- On the conversation the same step is in the bar over the composer. -->
							<Button size="sm" variant="primary" disabled={!!step.reason || !!step.pending || !!next.busy} loading={step.loading || step.pending} title={step.reason} onclick={() => void next.act(step.id)} data-item-step={step.id}>{step.label}</Button>
						{/if}
						<IconButton label="More actions" size={28} haspopup="menu" expanded={!!menuAnchor} onclick={(e) => (menuAnchor = menuAnchor ? null : (e.currentTarget as HTMLElement))} data-item-menu>
							<Icon name="ellipsis" class="p-i" />
						</IconButton>
						{#if split}
							{#if fullHref}<IconButton label="Open full page (⇧↵)" size={28} onclick={() => fullHref && void goto(fullHref)} data-item-full><Icon name="maximize-2" class="p-i" /></IconButton>{/if}
							{#if onclose}<IconButton label="Close (Esc)" size={28} onclick={onclose} data-item-close-side><Icon name="x" class="p-i" /></IconButton>{/if}
						{/if}
					</div>
				</div>
				<div class="meta" data-item-meta>
					<span class={["state", mark.tone]} title={item.statusOverride ? "Set by hand" : undefined} data-item-state>{stateWords(item)}</span>
					{#if who && box?.agent.provider}<span class="fact" title={runLine.join(" · ")} data-item-who><AgentMark {...agentMarkFor(box.agent.provider)} size="sm" />{who}</span>{/if}
					{#if priority?.icon}<span class={["fact", priority.tone]} data-item-priority><Icon name={priority.icon} size={13} />{priority.label}</span>{/if}
					{#if item.blockedBy?.length}<span class="wk-blocked" title={`Merge waits on ${item.blockedBy.map((b) => b.key).join(", ")}`} data-item-blocked><Icon name="circle-slash" size={12} />Blocked by {item.blockedBy.map((b) => b.key).join(", ")}</span>{/if}
					{#if !split}
						{#if labels}<ItemLabelsPicker {labels} />{/if}
						{#if repos && !page.deleted}<ItemReposPicker {repos} org={shellState?.org?.id ?? ""} open={reposOpen} />{/if}
					{/if}
				</div>
			</header>
		</DropTarget>

		{#if page.deleted}
			<Alert tone="warning" title="This item is in the trash" bar>
				It is kept for 30 days, then deleted for good.
				{#snippet action()}<Button size="sm" loading={page.busy === "restore"} onclick={() => void page.restore()} data-item-restore>Restore</Button>{/snippet}
			</Alert>
		{/if}
		{#if page.failure}
			<Alert tone="danger" title="The box could not be set up" bar>
				{page.failure.message}
				{#if page.failure.detail}
					<SetupFailureDetails detail={page.failure.detail} expanded={page.failureOpen} ontoggle={() => page.toggleFailure()} copied={copiedFailure} oncopy={copyFailure} />
				{/if}
			</Alert>
		{/if}

		{#if rawOpen && raw}
			{@render raw()}
		{:else}
		<div class="strip" bind:this={strip} bind:clientWidth={stripWidth}>
			<TabBar items={tabs} value={page.tab} label="Item" onchange={pick} class="tabs" data-item-tabs />
			{#if cut.length}
				{@const names = cut.map((v) => tabs.find((t) => t.value === v)?.label ?? v).join(", ")}
				<button type="button" class="p-tab overflow" aria-haspopup="menu" aria-expanded={!!cutAnchor} aria-label={`More tabs: ${names}`} title={names} onclick={(e) => (cutAnchor = cutAnchor ? null : e.currentTarget)} data-item-tabs-overflow>
					<Icon name="chevron-down" class="p-i" />
				</button>
			{/if}
		</div>
		{#if cutAnchor}
			<Menu anchor={cutAnchor} label="More tabs" placement="bottom-end" onclose={() => (cutAnchor = null)}>
				{#each tabs.filter((t) => cut.includes(t.value)) as t (t.value)}
					<MenuItem icon={t.icon} hint={t.count !== undefined ? String(t.count) : undefined} onselect={() => { cutAnchor = null; pick(t.value); }}>{t.label}</MenuItem>
				{/each}
			</Menu>
		{/if}

		<div class="tab" data-item-tab={page.tab}>
			{#if page.tab === "conversation"}
				{#if conversation}{@render conversation()}{:else}
					<EmptyState title="The conversation is on its way" icon="message-square">The item's thread with its agents and people opens here in a coming release. Use Start work to begin.</EmptyState>
				{/if}
			{:else if page.tab === "details"}
				{@render details?.()}
			{:else if page.tab === "plan"}
				<PlanTab plan={planView} {fileHref} {onanswer} />
			{:else if page.tab === "changes"}
				{#if page.changes}<ChangesTab changes={page.changes} canEdit={!page.deleted} {phone} {onmakeitem} focusConflict={appPage.url.searchParams.get("conflict")} />{:else}<EmptyState size="page" class="flex-1" title="No worktree" icon="git-compare">This item has no box with a repository, so there are no changes to show.</EmptyState>{/if}
			{:else if page.tab === "outputs"}
				<OutputsTab outputs={page.detail?.outputs ?? null} {fileHref} view={outputs} {tests} canEdit={!page.deleted} {onfollowup} />
			{:else if page.tab === "preview" && !previewOn}
				<EmptyState title="Preview is off" icon="app-window">This project turned the Preview mod off. Turn it on in the project's mods to see the app the agent runs.</EmptyState>
			{:else if page.tab === "preview"}
				<PreviewTab apps={page.apps} previews={page.previews} repos={page.repos.map((r) => r.slug)} readOnly={page.deleted} />
			{:else if page.tab === "terminals"}
				<TerminalsTab terminals={page.terminals} box={page.box} boxLoaded={page.boxLoaded || !page.container} {onerror} />
			{:else if page.tab === "runs"}
				<EmptyState title="No runs yet" icon="play">Runs of this item's checks and automations show here.</EmptyState>
			{:else if page.tab === "more"}
				<MoreTab more={page.more ?? "context"} container={page.container} children={page.detail?.children ?? []} crew={page.crew} {childHref} {fileHref} {filesHref} onmore={pickMore} {mods} {screens} />
			{/if}
		</div>
		{/if}

		<ConfirmDelete open={page.confirming} name={`${item.key} ${page.title}`} detail="It goes to the trash; Undo or Restore brings it back." busy={page.busy === "delete"} onconfirm={() => void page.remove()} oncancel={() => page.cancelDelete()} />
	{/if}
</div>

{#if startSheet && start && phone}
	<StartWorkSheet
		title={`Start ${page.key}`}
		agent={start.choice?.agent ?? "claude"}
		account={start.choice?.account ?? ""}
		accounts={menuChoices(start.choices.filter((c) => !c.expired))}
		planFirst={start.planFirst}
		places={start.places}
		place={start.place.id}
		busy={start.starting}
		onstart={() => {
			startSheet = false;
			onstart?.();
		}}
		onpick={(c) => start.pick(c)}
		onplanfirst={(on) => (start.planFirst = on)}
		onplace={(id) => start.pickPlace(id)}
		onclose={() => (startSheet = false)}
	/>
{/if}

{#if menuAnchor && item}
	<Menu anchor={menuAnchor} label="Item actions" placement="bottom-end" onclose={() => (menuAnchor = null)}>
		<MenuItem icon="pencil" shortcut="F2" disabled={page.deleted} onselect={() => { menuAnchor = null; menuRename += 1; }}>Rename</MenuItem>
		<MenuItem icon="copy" onselect={() => { menuAnchor = null; oncopy?.(); }}>Copy ID</MenuItem>
		{#if onlink}<MenuItem icon="link" onselect={() => { menuAnchor = null; onlink(); }}>Copy link</MenuItem>{/if}
		{#if ondescription}<MenuItem icon="file-text" onselect={() => { menuAnchor = null; ondescription(); }}>{described ? "Edit description" : "Add description"}</MenuItem>{/if}
		{#if !split}
		{#if filesHref}<MenuItem icon="folder" hint={item.bundlePath ?? undefined} onselect={() => { menuAnchor = null; void goto(filesHref); }}>Show in Files</MenuItem>{/if}
		{#if editorHref}<MenuItem icon="code" hint={worktree ? `${worktree.repoSlug} @ ${worktree.branch}` : undefined} onselect={() => { menuAnchor = null; void goto(editorHref); }}>Open worktree in editor</MenuItem>{/if}
		{#if phone && start && !startNow && !page.closed && !page.deleted && !working}
			<MenuItem icon={start.planFirst ? "list-checks" : "play"} onselect={() => { menuAnchor = null; startSheet = true; }}>{start.planFirst ? "Plan" : "Start"} with {agentName(start.choice?.agent ?? "claude")}…</MenuItem>
		{/if}
		{#if start && onstart && !page.closed && !page.deleted && start.choices.some((c) => !c.expired)}
			<MenuItem icon="bot" submenuLabel="Agents">
				{box?.agent.provider ? "Hand to another agent" : "Start with…"}
				{#snippet submenu()}
					{#each start.choices.filter((c) => !c.expired) as c (`${c.agent}:${c.account}`)}
						<MenuItem hint={c.account} disabled={start.starting} onselect={() => { menuAnchor = null; start.pick(c); onstart(); }}>{agentName(c.agent)}</MenuItem>
					{/each}
				{/snippet}
			</MenuItem>
		{/if}
		{#if onmoveproject && otherProjects.length && !page.deleted && !page.legacy}
			<MenuItem icon="arrow-right-left" submenuLabel="Projects">
				Move to project
				{#snippet submenu()}
					{#each otherProjects as p (p.id)}
						<MenuItem onselect={() => { menuAnchor = null; onmoveproject(p.id); }}>{p.name}</MenuItem>
					{/each}
				{/snippet}
			</MenuItem>
		{/if}
		{/if}
		{#if onstopagent && working}<MenuItem icon="square" onselect={() => { menuAnchor = null; onstopagent(); }}>Stop the agent</MenuItem>{/if}
		<MenuDivider />
		{#if page.closed}
			<MenuItem icon="rotate-ccw" onselect={() => { menuAnchor = null; void page.reopen(); }}>Reopen</MenuItem>
		{:else}
			<MenuItem icon="circle-check" onselect={() => { menuAnchor = null; void page.close(); }}>Mark done</MenuItem>
		{/if}
		{#if page.deleted}
			<MenuItem icon="archive-restore" onselect={() => { menuAnchor = null; void page.restore(); }}>Restore</MenuItem>
		{:else}
			<MenuItem icon="trash-2" tone="danger" disabled={page.legacy} hint={page.legacy ? "close it instead" : undefined} onselect={() => { menuAnchor = null; page.askDelete(); }}>Delete</MenuItem>
		{/if}
	</Menu>
{/if}

<style>
	.item {
		/* What is inside folds by the item's width, not the window's: the side view is narrow on any screen. */
		container: item / inline-size;
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
	}
	.loading {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		padding: var(--s4);
	}
	.head {
		display: flex;
		flex-direction: column;
		padding: var(--s2) var(--s4) var(--s1);
	}
	.split .head {
		padding: var(--s1) var(--s2) 0 var(--s3);
	}
	.top {
		display: flex;
		align-items: center;
		gap: var(--s2);
		min-width: 0;
		min-height: 32px;
	}
	.key {
		flex: none;
		font-size: var(--text-sm);
	}
	.title {
		flex: 1;
		min-width: 0;
		font-size: var(--text-lg);
		font-weight: 600;
	}
	/* One line: a long title is cut, and read whole in its tooltip or while it is edited. */
	.title :global(.p-inline-edit) {
		max-width: 100%;
	}
	.title :global(.p-inline-edit:not(.is-editing)) {
		display: block;
		overflow: hidden;
		width: fit-content;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.title :global(.p-inline-edit.is-editing) {
		display: flex;
		margin: 0;
	}
	.actions {
		display: flex;
		flex: none;
		align-items: center;
		gap: var(--s1);
	}
	/* The account is in the button's menu and its tooltip. */
	.actions :global(.p-startwork .p-acct) {
		display: none;
	}
	/* One line that scrolls sideways when there is more to say than room. */
	.meta {
		display: flex;
		align-items: center;
		gap: var(--s2);
		height: 28px;
		overflow: auto hidden;
		scrollbar-width: none;
		color: var(--text-2);
		font-size: var(--text-sm);
	}
	.meta > :global(*) {
		flex: none;
		white-space: nowrap;
	}
	.state {
		font-weight: 500;
	}
	.state.warning {
		color: var(--warning-text);
	}
	.state.accent {
		color: var(--accent-text);
	}
	.state.success {
		color: var(--success-text);
	}
	.fact {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.fact.danger {
		color: var(--danger-text);
	}
	.strip {
		position: relative;
		flex: none;
		min-width: 0;
	}
	.item :global(.tabs) {
		padding: 0 var(--s3);
		overflow: hidden;
	}
	.overflow {
		position: absolute;
		right: var(--s2);
		bottom: 1px;
		width: 32px;
		justify-content: center;
		padding: 0;
	}
	.tab {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
		overflow: auto;
	}
	@media (max-width: 640px) {
		.head {
			padding: var(--s2);
		}
		/* The title's row does not wrap: ⋯ stays beside the title, never on a row of its own (the title gives way). */
		.top {
			flex-wrap: nowrap;
		}

		/* W20: a thumb's targets. */
		.head :global(.p-btn),
		.head :global(.p-ib),
		.item :global(.tabs [role="tab"]) {
			min-height: 44px;
		}
		.head :global(.p-ib) {
			min-width: 44px;
		}
		.overflow {
			width: 44px;
			min-height: 44px;
		}
	}
	.ptitle {
		display: -webkit-box;
		overflow: hidden;
		width: 100%;
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		text-align: left;
		overflow-wrap: anywhere;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}
	.ptitle.open {
		display: block;
	}
</style>
