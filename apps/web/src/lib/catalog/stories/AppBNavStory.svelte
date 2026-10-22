<script lang="ts">
	import {
		Avatar,
		Button,
		ContextSwitcher,
		Icon,
		IconButton,
		MarketingNav,
		ModeSwitch,
		NavMenu,
		type NavMenuAction,
		type NavMenuGroup,
		type NavMenuItem,
		PresenceStack,
		type PresencePerson,
		RunnerChip,
		type RunnerChipKind,
		type RunnerChipOther,
		SettingsMenu,
		type SettingsScope,
		TopNav,
		UserBadge,
		ViewTabs,
		type ViewTab,
	} from "@yard/shared/ui";

	let {
		kind = "NavMenu",
		open = false,
		menu = "workspace",
		variant = "full",
		runnerKind = "offline",
		phone = false,
		signedIn = false,
		scrolled = false,
		views = "project",
		compact = "none",
		activeView = "spec",
		name = "Hannah Lee",
		role = "Member",
		clickable = false,
		count = 5,
	}: {
		kind?: string;
		open?: boolean;
		menu?: string;
		variant?: string;
		runnerKind?: string;
		phone?: boolean;
		signedIn?: boolean;
		scrolled?: boolean;
		views?: string;
		compact?: string;
		activeView?: string;
		name?: string;
		role?: string;
		clickable?: boolean;
		count?: number;
	} = $props();

	let shown = $state(false);
	let query = $state("");
	let preview = $state<string | null>(null);
	let event = $state("None");
	let tab = $state("spec");
	$effect(() => {
		shown = open;
	});
	$effect(() => {
		tab = activeView;
	});
	const filter = (groups: NavMenuGroup[]): NavMenuGroup[] =>
		groups.map((group) => ({ ...group, items: group.items.filter((item) => item.name.toLowerCase().includes(query.trim().toLowerCase())) }));

	const WORKSPACE_GROUPS: NavMenuGroup[] = [
		{ heading: "Needs you", items: [{ id: "w1", name: "Asset library", detail: "3 projects, northport/atlas", status: { label: "Needs input", tone: "warn" }, current: true }] },
		{
			heading: "Running",
			items: [
				{ id: "w2", name: "Billing revamp", detail: "2 projects, northport/billing", status: { label: "Working", tone: "info" } },
				{ id: "w3", name: "Marketing site", detail: "1 project, northport/site", status: { label: "Runner offline", tone: "danger" }, icon: "lock" },
			],
		},
	];
	const WORKSPACE_ACTIONS: NavMenuAction[] = [
		{ id: "new", label: "New workspace", icon: "plus" },
		{ id: "all", label: "All workspaces", icon: "grid" },
	];
	const PROJECT_GROUPS: NavMenuGroup[] = [
		{ heading: "Needs you", items: [{ id: "p1", name: "Upload retry with backoff", detail: "Answer 1 question", meta: "ctr/upload-retry", mono: true, status: { label: "Needs input", tone: "warn" } }] },
		{
			heading: "Running",
			items: [
				{ id: "p2", name: "Bulk select in the asset grid", detail: "Step 3 of 5: arrow keys move the focus ring", meta: "ctr/bulk-select, PR #12", mono: true, status: { label: "Working", tone: "info" } },
				{ id: "p3", name: "Undo for bulk delete", detail: "5 of 5 criteria met", meta: "ctr/undo-delete", mono: true, status: { label: "Done", tone: "ok" } },
			],
		},
	];
	const RUNNER_GROUPS: NavMenuGroup[] = [
		{
			items: [
				{ id: "r1", name: "northport-gpu-01", detail: "2 workspaces, 41% CPU", status: { label: "Online", tone: "ok" } },
				{ id: "r2", name: "yard-server-01", detail: "Last seen 3h ago", status: { label: "Offline", tone: "danger" } },
			],
		},
	];
	const CONTEXT_ORGS = [
		{ id: "o1", name: "Northport Studio", href: "#ContextSwitcher", detail: "Admin · 6 workspaces", current: true },
		{ id: "o2", name: "Harbor Labs", href: "#ContextSwitcher", detail: "Member" },
		{ id: "o3", name: "Henrik's sandbox", href: "#ContextSwitcher", detail: "Owner" },
	];
	const CONTEXT_ACTIONS: NavMenuAction[] = [
		{ id: "new", label: "New workspace", icon: "plus" },
		{ id: "workspace-settings", label: "Workspace settings", short: "Settings", icon: "gear" },
		{ id: "repositories", label: "Repositories", icon: "repo" },
	];
	const PREVIEW_WORKSPACES: Record<string, NavMenuItem[]> = {
		o2: [
			{ id: "h1", name: "Sensor dashboard", href: "#ContextSwitcher", detail: "2 projects, 1 repository", meta: "Runner harbor-1", status: { label: "Ready", tone: "ok" } },
			{ id: "h2", name: "Field app", href: "#ContextSwitcher", detail: "0 projects, 2 repositories", meta: "No runner" },
		],
		o3: [],
	};
	const contextWorkspaces = $derived(
		(preview ? (PREVIEW_WORKSPACES[preview] ?? []) : WORKSPACE_GROUPS.flatMap((group) => group.items)).filter((item) => !query.trim() || item.name.toLowerCase().includes(query.trim().toLowerCase())),
	);
	const PRESENCE: PresencePerson[] = [
		{ id: "u2", name: "Maja Lindqvist", role: "Editor", where: "On the board", href: "#PresenceStack" },
		{ id: "u3", name: "Tomás Ortega", role: "Editor", where: "In project rethinking-the-board", href: "#PresenceStack" },
		{ id: "u4", name: "Aiko Mori", role: "Viewer", where: "On Home", href: "#PresenceStack" },
		{ id: "u5", name: "Sam Okafor", role: "Editor", where: "In Files", href: "#PresenceStack" },
		{ id: "u1", name: "Hannah Lee", you: true },
	];
	const TOP_LINKS = [
		{ label: "Board", href: "#TopNav", current: true },
		{ label: "Projects", href: "#TopNav", count: 3 },
		{ label: "Files", href: "#TopNav" },
	];
	const WORKSPACE_VIEWS: ViewTab[] = [
		{ id: "board", label: "Board", icon: "board", key: "1" },
		{ id: "files", label: "Files", icon: "folder", key: "2" },
	];
	const PROJECT_VIEWS: ViewTab[] = [
		{ id: "spec", label: "Spec", icon: "file-text", key: "1" },
		{ id: "context", label: "Context", icon: "layers", key: "2" },
		{ id: "progress", label: "Progress", icon: "list", count: "4 of 9", key: "3" },
		{ id: "files", label: "Files", icon: "folder", key: "4" },
		{ id: "git", label: "Git", icon: "branch", count: "#214" },
		{ id: "apps", label: "Apps", icon: "server" },
	];
	const chip: Record<string, { name: string; detail: string; since: string; explanation: string; facts: { label: string; value: string }[] }> = {
		offline: {
			name: "debian-runner-hel-1",
			detail: "4 min",
			since: "Offline since 10:42, 4m ago",
			explanation: "This workspace is read-only until it is back: agents, apps and saving wait for it. Your changes are kept.",
			facts: [
				{ label: "Last seen", value: "10:42" },
				{ label: "Storage", value: "Synced 6m ago" },
			],
		},
		lagging: {
			name: "debian-runner-hel-1",
			detail: "no reply for 18 s",
			since: "No reply from the server",
			explanation: "The server has not answered for a while, so what you see may be out of date. The workspace is read-only until it recovers, so nothing typed is lost on the way. It usually clears by itself within seconds.",
			facts: [{ label: "Last reply", value: "18 s ago" }],
		},
		busy: { name: "debian-runner-hel-1", detail: "CPU", since: "Under load", explanation: "CPU is over 90%. Everything keeps working, but agents and apps may be slow.", facts: [] },
		elsewhere: { name: "gpu-box-2", detail: "not the default", since: "", explanation: "", facts: [] },
		ok: { name: "hel-1", detail: "", since: "Connected · replies in 12 ms", explanation: "", facts: [{ label: "Hosting", value: "On · 2 apps running" }, { label: "Workspaces on it", value: "4" }] },
	};
	const RUNNER_METERS = [
		{ label: "CPU", value: "34%", percent: 34 },
		{ label: "Memory", value: "41 of 251 GB", percent: 16 },
		{ label: "Disk", value: "320 of 1,000 GB", percent: 32 },
	];
	const OTHER_RUNNERS: RunnerChipOther[] = [
		{ id: "r2", name: "hel-2", online: true, detail: "Idle", href: "#RunnerChip" },
		{ id: "r3", name: "fra-gpu", online: true, detail: "GPU · 1 workspace", href: "#RunnerChip" },
	];
	const entry = (id: string, label: string, detail: string, icon: SettingsScope["entries"][number]["icon"]) => ({ id, label, detail, icon, href: "#SettingsMenu" });
	const SETTINGS_SCOPES: SettingsScope[] = [
		{ id: "workspace", label: "This workspace", detail: "useyard.app", mono: true, icon: "grid", entries: [entry("general", "General", "Name, description, archive", "gear"), entry("repositories", "Repositories", "Connected repositories", "repo"), entry("runner", "Runner", "hel-1, move to another", "server"), entry("resources", "Resources", "CPU, memory, /dev/shm", "sliders")] },
		{ id: "runner", label: "Runner", detail: "hel-1", mono: true, icon: "server", entries: [entry("general", "General", "Name, kind, version", "gear"), entry("hosting", "Hosting", "Apps, domain, ports", "globe")] },
		{ id: "org", label: "Organisation", detail: "Northport Studio", avatar: { name: "Northport Studio", seed: "o1" }, entries: [entry("general", "General", "Name, address, logo", "gear"), entry("members", "Members", "People and invitations", "users"), entry("billing", "Billing", "Plan and invoices", "key")] },
		{ id: "account", label: "Your account", detail: "Hannah Lee", avatar: { name: "Hannah Lee", seed: "u1", round: true }, entries: [entry("profile", "Profile", "Name, email, password", "user"), entry("appearance", "Appearance", "Theme and text size", "sun")] },
		{ id: "admin", label: "Instance admin", detail: "Only for instance admins", icon: "lock", divider: true, entries: [entry("overview", "Overview", "Counts across the instance", "grid")] },
	];
	const c = $derived(chip[runnerKind] ?? chip.offline!);
	const tabs = $derived(views === "workspace" ? WORKSPACE_VIEWS : PROJECT_VIEWS);
	const tabValue = $derived(tabs.some((t) => t.id === tab) ? tab : tabs[0]!.id);
</script>

{#if kind === "NavMenu"}
	{#if menu === "workspace"}
		<NavMenu id="story-ws" kind="switcher" label="Asset library" open={shown} ontoggle={(v) => (shown = v)} groups={filter(WORKSPACE_GROUPS)} actions={WORKSPACE_ACTIONS} description="A workspace is one board, its repositories and the projects agents work on." searchLabel="Find a workspace" {query} onquery={(q) => (query = q)} onselect={(item) => (event = item.name)} onaction={(a) => (event = a.label)} />
	{:else if menu === "projects"}
		<NavMenu id="story-projects" label="Projects" count={3} countLabel="open projects" current open={shown} ontoggle={(v) => (shown = v)} groups={filter(PROJECT_GROUPS)} actions={[{ id: "new", label: "Write spec", icon: "plus" }]} description="Each project is one task: a spec, its branches and the agent working on it." searchLabel="Find a project" {query} onquery={(q) => (query = q)} onselect={(item) => (event = item.name)} onaction={(a) => (event = a.label)} />
	{:else if menu === "runners"}
		<NavMenu id="story-runners" label="Runners" count={2} countLabel="runners" open={shown} ontoggle={(v) => (shown = v)} groups={filter(RUNNER_GROUPS)} description="Runners are the machines that host workspaces." searchLabel="Find a runner" {query} onquery={(q) => (query = q)} />
	{:else if menu === "loading"}
		<NavMenu id="story-loading" label="Projects" open={shown} ontoggle={(v) => (shown = v)} groups={[]} loading query="" onquery={() => {}} />
	{:else}
		<NavMenu id="story-empty" label="Settings" open={shown} ontoggle={(v) => (shown = v)} groups={[]} empty="No settings match." query="" onquery={() => {}} />
	{/if}
	<span class="mt-2 block text-small text-fg-muted">Last pick: {event}</span>
{:else if kind === "TopNav"}
	<div class="rounded-panel border border-line">
		{#if variant === "full"}
			<TopNav homeHref="#TopNav" onsearch={() => (event = "Search")}>
				{#snippet switchers()}
					<ContextSwitcher part="org" org={{ id: "o1", name: "Northport Studio" }} workspace="Asset library" open={false} ontoggle={() => (event = "Organisations")} orgs={CONTEXT_ORGS} workspaces={[]} allHref="#TopNav" query="" onquery={() => {}} class="max-w-[220px]" />
					<span class="flex-none text-fg-muted" aria-hidden="true">/</span>
					<ContextSwitcher part="workspace" org={{ id: "o1", name: "Northport Studio" }} workspace="Asset library" open={shown} ontoggle={(v) => (shown = v)} orgs={CONTEXT_ORGS} workspaces={contextWorkspaces} allHref="#TopNav" actions={CONTEXT_ACTIONS} {query} onquery={(q) => (query = q)} onaction={(a) => (event = a.label)} class="max-w-[220px]" />
				{/snippet}
				{#snippet status()}
					<RunnerChip kind="ok" name="hel-1" open={false} ontoggle={() => (event = "Runner")} />
				{/snippet}
				{#snippet search()}
					<button type="button" class="inline-flex h-10 w-[300px] min-w-10 shrink items-center gap-2 rounded-control border border-line-strong bg-surface px-3 text-body text-fg-muted" onclick={() => (event = "Search")}><Icon name="search" size={16} /><span class="min-w-0 flex-1 truncate text-left">Search</span></button>
				{/snippet}
				{#snippet actions()}
					<PresenceStack people={PRESENCE} open={false} ontoggle={() => (event = "Here now")} />
					<Button variant="secondary" size="md"><Icon name="users" size={16} />Invite</Button>
					<span class="mx-1 h-6 w-px flex-none bg-line" aria-hidden="true"></span>
					<SettingsMenu scopes={SETTINGS_SCOPES} scope="workspace" open={false} ontoggle={() => (event = "Settings")} query="" onquery={() => {}} />
					<IconButton label="Notifications" size={40}><Icon name="bell" size={20} /></IconButton>
					<span class="grid size-10 place-items-center"><Avatar name="Hannah Lee" seed="u1" size={28} /></span>
				{/snippet}
			</TopNav>
		{:else}
			<TopNav homeHref="#TopNav" links={TOP_LINKS} menuOpen={shown} onmenu={(v) => (shown = v)} onsearch={() => (event = "Search")}>
				{#snippet switchers()}
					<ContextSwitcher org={{ id: "o1", name: "Northport Studio" }} workspace="All workspaces" current open={false} ontoggle={() => (event = "Switcher")} orgs={CONTEXT_ORGS} workspaces={[]} allHref="#TopNav" query="" onquery={() => {}} class="max-w-[440px]" />
				{/snippet}
				{#snippet menus()}
					<NavMenu id="story-top-runners" label="Runners" count={2} countLabel="runners" open={false} ontoggle={() => (event = "Runners")} groups={RUNNER_GROUPS} query="" onquery={() => {}} />
					<NavMenu id="story-top-settings" label="Settings" open={false} ontoggle={() => (event = "Settings")} groups={[]} query="" onquery={() => {}} />
				{/snippet}
				{#snippet actions()}
					<IconButton label="Search" shortcut="⌘K" variant="outline" size={40} onclick={() => (event = "Search")}><Icon name="search" size={16} /></IconButton>
					<IconButton label="Notifications" size={40}><Icon name="bell" size={20} /></IconButton>
					<span class="grid size-10 place-items-center"><Avatar name="Hannah Lee" seed="u1" size={28} /></span>
				{/snippet}
			</TopNav>
		{/if}
	</div>
	<span class="mt-2 block text-small text-fg-muted">Last event: {event}</span>
{:else if kind === "PresenceStack"}
	<PresenceStack people={PRESENCE.slice(0, Math.min(count, PRESENCE.length))} max={3} {phone} open={shown && !phone} ontoggle={(v) => (shown = v)} oninvite={phone ? () => {} : undefined} />
{:else if kind === "SettingsMenu"}
	<div class="flex justify-end">
		<SettingsMenu scopes={SETTINGS_SCOPES} scope={menu === "organisation" ? "org" : "workspace"} open={shown} ontoggle={(v) => ((query = ""), (shown = v))} {query} onquery={(q) => (query = q)} />
	</div>
{:else if kind === "RunnerChip"}
	{#if phone}
		<div class="w-[390px] max-w-full overflow-hidden rounded-panel border border-line">
			<RunnerChip kind={runnerKind as RunnerChipKind} name={c.name} detail={c.detail} phone open={false} ontoggle={() => {}} />
		</div>
	{:else}
		<RunnerChip kind={runnerKind as RunnerChipKind} name={c.name} detail={c.detail} since={c.since} explanation={c.explanation} meters={runnerKind === "ok" ? RUNNER_METERS : []} facts={c.facts} onretry={runnerKind === "ok" ? undefined : () => {}} onmove={runnerKind === "offline" || runnerKind === "ok" ? () => {} : undefined} settingsHref="#RunnerChip" others={OTHER_RUNNERS} allHref="#RunnerChip" open={shown} ontoggle={(v) => (shown = v)} />
	{/if}
{:else if kind === "ViewTabs"}
	<div class="canvas-dots flex flex-wrap items-center gap-[8px] rounded-panel bg-bg p-[12px]">
		<ViewTabs {tabs} value={tabValue} label={views === "workspace" ? "Workspace views" : "Project views"} compact={compact === "none" ? false : compact === "all" ? true : "others"} onselect={(id) => (tab = id)} />
		<ModeSwitch mode="select" compact={compact === "all"} onchange={() => {}} />
	</div>
	<span class="mt-2 block text-small text-fg-muted">View: {tabValue}</span>
{:else if kind === "UserBadge"}
	<div class="w-[220px]"><UserBadge {name} {role} seed="u1" onclick={clickable ? () => {} : undefined} /></div>
{:else}
	<div class="w-full">
		<MarketingNav
			links={[
				{ label: "Product", href: "#product" },
				{ label: "How it works", href: "#how" },
				{ label: "Pricing", href: "#pricing" },
				{ label: "Docs", href: "#docs" },
			]}
			signInHref="#MarketingNav"
			startHref="#MarketingNav"
			homeHref="#MarketingNav"
			{signedIn}
			{scrolled}
		/>
	</div>
{/if}
