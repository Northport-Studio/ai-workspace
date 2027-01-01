<script lang="ts">
	import { MarketingNav, NavMenu, RunnersPill, type NavMenuAction, type NavMenuGroup } from "@yard/shared/ui";
	import { WORKSPACES } from "./fixtures.ts";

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
	let event = $state("None");
	$effect(() => {
		shown = open;
	});
	const filter = (groups: NavMenuGroup[]): NavMenuGroup[] =>
		groups.map((group) => ({ ...group, items: group.items.filter((item) => item.name.toLowerCase().includes(query.trim().toLowerCase())) }));

	const WORKSPACE_GROUPS: NavMenuGroup[] = [
		{ heading: "Needs you", items: WORKSPACES.slice(0, 1) },
		{ heading: "Running", items: WORKSPACES.slice(1) },
	];
	const WORKSPACE_ACTIONS: NavMenuAction[] = [
		{ id: "new", label: "New workspace", icon: "plus" },
		{ id: "all", label: "All workspaces", icon: "layout-grid" },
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
</script>

{#if kind === "NavMenu"}
	{#if menu === "workspace"}
		<NavMenu id="story-ws" kind="switcher" label="Asset library" open={shown} ontoggle={(v) => (shown = v)} groups={filter(WORKSPACE_GROUPS)} actions={WORKSPACE_ACTIONS} description="A workspace is one board, its repositories and the projects agents work on." searchLabel="Find a workspace" {query} onquery={(q) => (query = q)} onselect={(item) => (event = item.name)} onaction={(a) => (event = a.label)} />
	{:else if menu === "projects"}
		<NavMenu id="story-projects" label="Projects" count={3} countLabel="open projects" current open={shown} ontoggle={(v) => (shown = v)} groups={filter(PROJECT_GROUPS)} actions={[{ id: "new", label: "Write spec", icon: "plus" }]} description="Each project is one task: a spec, its branches and the agent working on it." searchLabel="Find a project" {query} onquery={(q) => (query = q)} onselect={(item) => (event = item.name)} onaction={(a) => (event = a.label)} />
	{:else if menu === "runners"}
		<NavMenu id="story-runners" label="Computers" count={2} countLabel="computers" open={shown} ontoggle={(v) => (shown = v)} groups={filter(RUNNER_GROUPS)} description="Computers are the machines that host workspaces." searchLabel="Find a computer" {query} onquery={(q) => (query = q)} />
	{:else if menu === "loading"}
		<NavMenu id="story-loading" label="Projects" open={shown} ontoggle={(v) => (shown = v)} groups={[]} loading query="" onquery={() => {}} />
	{:else}
		<NavMenu id="story-empty" label="Settings" open={shown} ontoggle={(v) => (shown = v)} groups={[]} empty="No settings match." query="" onquery={() => {}} />
	{/if}
	<span class="mt-2 block text-(length:--text-sm)/(--lh) text-(--text-2)">Last pick: {event}</span>
{:else if kind === "RunnersPill"}
	<RunnersPill online={4} offline={runnerKind === "offline" ? 1 : 0} open={shown} compact={phone} onclick={() => (shown = !shown)} />
{:else if kind === "MarketingNav"}
	<!-- On a narrow preview (phone) the links and both calls to action fold into "Menu". -->
	<MarketingNav links={[{ label: "Docs", href: "#MarketingNav" }, { label: "Security", href: "#MarketingNav" }]} signInHref="#MarketingNav" startHref="#MarketingNav" startLabel="Join early access" {signedIn} {scrolled} menuOpen={shown} onmenu={(v) => (shown = v)} />
{/if}
