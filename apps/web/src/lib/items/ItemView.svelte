<script lang="ts">
	/*
	 * An item, as its page and the list's split detail show it (step W9): the head (status, the title edited in place
	 * with F2, key and why it has its status, Start work, Close or Reopen, ⋯) over the tabs (Conversation, Plan,
	 * Changes, Outputs, Preview, Terminals, Runs, Canvas, More). The head is a link zone: drop a thing on it to link it.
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
	import { agentBadge, PRIORITY_MARKS, reasonLabel, runLabel, shortAgo, STATUS_MARKS } from "./format.ts";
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
		/** The Plan tab's system (W12, `ItemPlan`); without it the plan is read-only. */
		plan?: PlanView | null;
		/** The next step bar and pull request flow (W16, `ItemNextStep`), under the head. */
		nextStep?: Snippet;
		/** The Description block (wave 21, `ItemDescription`), over the tabs. */
		description?: Snippet;
		/** More › Screens (W19, `ItemScreens`). */
		screens?: Snippet;
		/** The Raw view (W19, ⌥R): shown instead of the tabs while `rawOpen`. */
		raw?: Snippet;
		rawOpen?: boolean;
		/** Jump to the Plan tab from a step that waits on a person. */
		onanswer?: () => void;
		/** The Canvas tab's body (A51, `#lib/canvas/ItemCanvas.svelte`), made by the item's page. */
		canvas?: Snippet;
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

	let { page, start = null, repos = null, labels = null, reposOpen = false, split = false, fullHref, renameRequest = 0, link = null, childHref, fileHref, filesHref = null, conversation, plan = null, nextStep, description, screens, raw, rawOpen = false, onanswer, canvas, mods, outputs = null, tests = null, onfollowup, onmakeitem, ontab, onstart, oncopy, onclose, onerror, onbacktolist, phone = false, onlink, editorHref = null, projects = [], onmoveproject, onstopagent }: Props = $props();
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
	const agent = $derived(agentBadge(item?.agentState ?? null));
	const priority = $derived(item ? PRIORITY_MARKS[item.priority] : null);
	// The project's mods: Preview off leaves its tab out (plan 05). No shell (the catalog): every tab.
	const shellState = getShellState();
	const shellFrame = shellState?.frame ?? null;
	// The start menu's "Connect another account…" and "Project default…".
	const agentHrefs = $derived(agentSettingsHrefs(shellState?.slug ?? "", shellState?.project?.key));
	const previewOn = $derived(shellFrame?.parts.preview ?? true);
	const tabs = $derived(
		shownTabs({ preview: previewOn }).map((id) => ({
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
	const working = $derived(item?.agentState === "running" || item?.agentState === "background");
	/** "Claude · shed-41-recorder · 18 min · asked by Henrik": who works on it, where, for how long, for whom. */
	const box = $derived(page.container);
	const worktree = $derived(box?.repos.find((r) => r.mode !== "readonly") ?? null);
	const who = $derived(box?.agent.provider ? agentName(box.agent.provider) : null);
	const runLine = $derived(
		box && !box.unstarted
			? [worktree?.branch, `${shortAgo(box.createdAt)}`, box.createdBy ? `asked by ${box.createdBy.name}` : null].filter((part): part is string => !!part)
			: [],
	);
	const otherProjects = $derived(projects.filter((p) => p.id !== item?.projectId));
	// One primary per view: with a box, the next step bar holds it, so Start work steps back.
	// The item names its container before the container loads, so Start is secondary from the first paint (no flip).
	const startPrimary = $derived(!(nextStep && (page.container || page.item?.containerId)));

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
			<header class="head" data-item-head>
				<div class="top">
					<ItemStatusIcon status={item.status} size={18} />
					<span class="key p-mono p-c3" data-item-key>{item.key}</span>
					<div class="title p-h2">
						{#if phone && !phoneRenaming}
							<!-- A phone: the title wraps to two lines at most; a tap shows all of it (Rename is in ⋯, or F2). -->
							<button type="button" class="ptitle" class:open={titleOpen} aria-expanded={titleOpen} title={page.title} onclick={() => (titleOpen = !titleOpen)} data-item-title>{page.title}</button>
						{/if}
						<!-- Kept mounted on a phone too, hidden until Rename asks for it, so the request opens its edit. -->
						<div class="edit" hidden={phone && !phoneRenaming} onfocusout={(e) => phone && !(e.currentTarget as HTMLElement).querySelector(".is-error") && (phoneRenaming = false)}>
							<InlineEdit value={page.title} label="Title" requested={renameRequest + menuRename} disabled={page.deleted} validate={(v) => (v.trim() ? (v.length > (page.legacy ? 80 : 300) ? `At most ${page.legacy ? 80 : 300} characters` : null) : "A title is needed")} oncommit={rename} oncancel={() => (phoneRenaming = false)} />
						</div>
					</div>
					<!-- The head's own actions, ⋯ among them: on a phone they stay on the title's row, never a row of their own. -->
					<div class="actions">
						{#if split && onlink}<IconButton label="Copy link" size={28} onclick={onlink} data-item-copy-link><Icon name="link" class="p-i" /></IconButton>{/if}
						<IconButton label="More actions" size={28} haspopup="menu" expanded={!!menuAnchor} onclick={(e) => (menuAnchor = menuAnchor ? null : (e.currentTarget as HTMLElement))} data-item-menu>
							<Icon name="ellipsis" class="p-i" />
						</IconButton>
						{#if split}
							{#if fullHref}<IconButton label="Open full page (⇧↵)" size={28} onclick={() => fullHref && (location.href = fullHref)} data-item-full><Icon name="maximize-2" class="p-i" /></IconButton>{/if}
							{#if onclose}<IconButton label="Close (Esc)" size={28} onclick={onclose}><Icon name="x" class="p-i" /></IconButton>{/if}
						{/if}
					</div>
				</div>
				<!-- A phone: the status and everything about it is one row of chips that scrolls sideways, never a stack. -->
				<div class="meta" class:chips={phone} data-item-meta>
					<span class="p-c2">{STATUS_MARKS[item.status].label}</span>
					<span class="p-c3">· {reasonLabel(item.statusReason)}{item.statusOverride ? " · set by hand" : ""}</span>
					{#if agent}<Badge tone={agent.tone} icon={agent.pulse ? "loader-circle" : "bot"}>{agent.label}</Badge>{/if}
					{#if priority?.icon}<Badge tone={priority.tone === "danger" ? "danger" : priority.tone === "warning" ? "warning" : "neutral"} icon={priority.icon}>{priority.label}</Badge>{/if}
					{#if item.blockedBy?.length}<span class="wk-blocked" title={`Merge waits on ${item.blockedBy.map((b) => b.key).join(", ")}`} data-item-blocked><Icon name="circle-slash" size={12} />Blocked by {item.blockedBy.map((b) => b.key).join(", ")}</span>{/if}
					{#if labels}<ItemLabelsPicker {labels} />{/if}
					<span class="grow"></span>
					{#if item.run}<span class="p-c3 p-sm p-num" data-item-run>{runLabel(item.run)}</span>{/if}
					{#if phone && (who || runLine.length)}
						<span class="chip p-c3" data-item-who>{#if box?.agent.provider}<AgentMark {...agentMarkFor(box.agent.provider)} size="sm" />{/if}{[who, ...runLine].filter(Boolean).join(" · ")}</span>
					{/if}
					{#if phone && worktree}
						<span class="chip p-c3" title={`Worktree: ${worktree.repoSlug} @ ${worktree.branch}`} data-item-worktree><Icon name="git-branch" size={12} /><span class="p-mono">{worktree.repoSlug} @ {worktree.branch}</span></span>
					{/if}
					{#if repos && !page.deleted}<ItemReposPicker {repos} org={shellState?.org?.id ?? ""} open={reposOpen} />{/if}
					{#if !page.deleted && !phone}
						{#if start && !page.closed && !working}
							<StartWork
								agent={start.choice?.agent ?? "claude"}
								account={start.choice?.account ?? ""}
								accounts={menuChoices(start.choices)}
								primary={startPrimary}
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
						{/if}
						{#if page.closed}
							<Button size="md" icon="rotate-ccw" loading={page.busy === "move"} onclick={() => void page.reopen()} data-item-reopen>Reopen</Button>
						{:else}
							<Button size="md" icon="circle-check" loading={page.busy === "move"} onclick={() => void page.close()} data-item-close>Close</Button>
						{/if}
					{/if}
				</div>
				<!-- A phone: Start work is the head's one button, and only while it is the view's primary; else it is in ⋯. -->
				{#if phone && start && startPrimary && !page.deleted && !page.closed && !working}
					<Button size="md" variant="primary" icon={start.planFirst ? "list-checks" : "play"} loading={start.starting} onclick={() => (startSheet = true)} data-item-start>
						{start.planFirst ? "Plan" : "Start"} with {agentName(start.choice?.agent ?? "claude")}
					</Button>
				{/if}
				{#if !phone && (who || runLine.length)}
					<div class="who p-c3" data-item-run>
						{#if box?.agent.provider}<AgentMark {...agentMarkFor(box.agent.provider)} size="sm" />{/if}
						{#if who}<b class="p-c2">{who}</b>{/if}
						{#each runLine as part, i (i)}<span>{who || i ? "· " : ""}{part}</span>{/each}
					</div>
				{/if}
				{#if !phone && (item.bundlePath || worktree)}
					<div class="storage" data-item-storage>
						{#if item.bundlePath}
							<span class="where"><span class="p-mono p-ell" title={item.bundlePath}>{item.bundlePath}</span>{#if filesHref}<Button size="sm" variant="ghost" icon="folder-open" href={filesHref} data-item-open-folder>Open folder</Button>{/if}</span>
						{/if}
						{#if worktree}
							<span class="where"><span class="p-ell">Worktree: <span class="p-mono">{worktree.repoSlug} @ {worktree.branch}</span></span>{#if editorHref}<Button size="sm" variant="ghost" icon="code" href={editorHref} data-item-open-editor>Open in editor</Button>{/if}</span>
						{/if}
					</div>
				{/if}
				{#if start?.error}<Alert tone="danger" title="Could not start the work">{start.error}</Alert>{/if}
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

		{#if nextStep && !page.deleted}{@render nextStep()}{/if}
		{#if description && !rawOpen}{@render description()}{/if}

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
			{:else if page.tab === "plan"}
				<PlanTab plan={planView} {onanswer} />
			{:else if page.tab === "changes"}
				{#if page.changes}<ChangesTab changes={page.changes} canEdit={!page.deleted} {phone} {onmakeitem} focusConflict={appPage.url.searchParams.get("conflict")} />{:else}<EmptyState title="No worktree" icon="git-compare">This item has no box with a repository, so there are no changes to show.</EmptyState>{/if}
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
			{:else if page.tab === "canvas"}
				{#if canvas}{@render canvas()}{:else}
					<EmptyState title="The canvas is on the item's page" icon="layout-dashboard">Open the full page to see and draw on this item's canvas.</EmptyState>
				{/if}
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
		{#if filesHref}<MenuItem icon="folder" hint={item.bundlePath ?? undefined} onselect={() => { menuAnchor = null; location.href = filesHref; }}>Show in Files</MenuItem>{/if}
		{#if editorHref}<MenuItem icon="code" onselect={() => { menuAnchor = null; location.href = editorHref; }}>Open worktree in editor</MenuItem>{/if}
		{#if phone && start && !startPrimary && !page.closed && !page.deleted && !working}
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
		{#if onstopagent && working}<MenuItem icon="square" onselect={() => { menuAnchor = null; onstopagent(); }}>Stop the agent</MenuItem>{/if}
		<MenuDivider />
		{#if page.closed}
			<MenuItem icon="rotate-ccw" onselect={() => { menuAnchor = null; void page.reopen(); }}>Reopen</MenuItem>
		{:else}
			<MenuItem icon="circle-check" onselect={() => { menuAnchor = null; void page.close(); }}>Close</MenuItem>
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
		gap: var(--s1);
		padding: var(--s3) var(--s4) var(--s2);
	}
	.split .head {
		padding: var(--s2) var(--s3);
	}
	.top {
		display: flex;
		align-items: center;
		gap: var(--s2);
		min-width: 0;
	}
	.key {
		flex: none;
	}
	.title {
		flex: 1;
		min-width: 0;
		margin: 0;
	}
	.actions {
		display: flex;
		flex: none;
		gap: var(--s-1);
	}
	.meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s1);
		font-size: var(--text-sm);
	}
	.grow {
		flex: 1;
	}
	.who {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px;
		font-size: var(--text-sm);
	}
	.who b {
		font-weight: 500;
	}
	.storage {
		display: flex;
		flex-direction: column;
		min-width: 0;
		border-radius: var(--r-2);
		box-shadow: inset 0 0 0 1px var(--line);
		font-size: var(--text-sm);
	}
	.storage .where {
		display: flex;
		align-items: center;
		gap: var(--s2);
		min-width: 0;
		padding: 2px 4px 2px var(--s2);
	}
	.storage .where + .where {
		border-top: 1px solid var(--line);
	}
	.storage .p-ell {
		flex: 1;
		overflow: hidden;
		min-width: 0;
		text-overflow: ellipsis;
		white-space: nowrap;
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
		/* One row of chips that scrolls sideways: the status, why, agent, labels, run, who and where. */
		.meta.chips {
			flex-wrap: nowrap;
			overflow-x: auto;
			scrollbar-width: none;
			margin: 0 calc(-1 * var(--s2));
			padding: 0 var(--s2);
		}
		.meta.chips > :global(*) {
			flex: none;
			white-space: nowrap;
		}
		.head > :global([data-item-start]) {
			width: 100%;
		}
	}
	.chip {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		height: 24px;
		padding: 0 var(--s2);
		border-radius: var(--r-2);
		box-shadow: inset 0 0 0 1px var(--line);
		font-size: var(--text-sm);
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
	.title :global(.p-inline-edit) {
		overflow-wrap: anywhere;
	}
</style>
