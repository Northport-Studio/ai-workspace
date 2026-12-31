<script lang="ts">
	// Pane's AppShell, HoverPreview and Backlinks (F36, F48) with demo data: each story picks one with `kind`. State
	// here is the catalog's stand-in for the app that owns it.
	import { AppShell, Backlinks, HoverPreview, Icon, StatusBar, StatusItem, type BacklinkGroup, type HoverPreviewModel } from "@yard/shared/ui";

	interface Props {
		kind: "AppShell" | "HoverPreview" | "Backlinks";
		/** AppShell */
		side?: boolean;
		agent?: boolean;
		titlebar?: boolean;
		status?: boolean;
		/** HoverPreview */
		preview?: "ok" | "picture" | "missing" | "no-access" | "loading" | "archived";
		actions?: boolean;
		/** Backlinks */
		list?: "grouped" | "loading" | "failed" | "empty";
		folded?: boolean;
	}

	let { kind, side = true, agent = false, titlebar = false, status = true, preview = "ok", actions = true, list = "grouped", folded = false }: Props = $props();

	// ui-state: catalog demo (the app keeps whether the list is folded)
	let collapsed = $state(false);
	$effect(() => {
		collapsed = folded;
	});

	const MODELS: Record<NonNullable<Props["preview"]>, HoverPreviewModel> = {
		ok: { state: "ok", icon: "circle-dot", head: "Item · SHED", title: "Fix the shed door hinge", body: "Work in SHED. Open it for its status, people and runs.", meta: ["SHED-41", "Doing", "Mira", "2h ago"], href: "#item", kind: "item" },
		picture: { state: "ok", icon: "app-window", head: "Prototype · SHED", title: "Bulk select, v3", body: "4 screens, 1 not kept.", meta: ["Updated 1d ago"], href: "#proto", kind: "prototype", thumb: "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='320' height='120'><rect width='320' height='120' fill='%23dfe6f3'/><rect x='16' y='16' width='120' height='88' rx='6' fill='%23ffffff'/><rect x='148' y='16' width='156' height='18' rx='4' fill='%23ffffff'/><rect x='148' y='42' width='110' height='12' rx='4' fill='%23ffffff'/></svg>" }, // tokens-allow: an SVG data URL stands in for a prototype's screen, which cannot read the theme
		missing: { state: "missing", icon: "circle-slash", head: "Doc", title: "Shed build plan", body: "This was deleted, or moved where the link does not reach.", meta: [] },
		"no-access": { state: "no-access", icon: "lock", head: "Item · MOON", title: "MOON-3", body: "You are not a member of MOON. Ask an admin for access.", meta: [] },
		loading: { state: "loading", icon: "loader-circle", head: "Looking it up", title: "SHED-44", body: "", meta: [] },
		archived: { state: "archived", icon: "archive", head: "Doc · SHED · Archived", title: "Old shed budget", body: "A doc in SHED, archived. It opens read-only.", meta: ["Archived 3w ago"], href: "#doc", kind: "doc" },
	};
	const model = $derived(MODELS[preview]);

	const GROUPS: BacklinkGroup[] = [
		{
			type: "item",
			label: "Items",
			icon: "circle-dot",
			items: [
				{ id: "l1", title: "Paint the shed", href: "#a", meta: "mentions", snippet: "Blocked until the door hinge is fixed." },
				{ id: "l3", title: "Gate latch", href: "#c", meta: "mentions", snippet: "Same hinge as the shed's — order two, one for the gate and one spare." },
			],
		},
		{ type: "doc", label: "Docs", icon: "file-text", items: [{ id: "l2", title: "Shed build plan", href: "#b", meta: "links" }] },
	];
	const groups = $derived(list === "grouped" ? GROUPS : []);
	const listState = $derived(list === "loading" ? "loading" : list === "failed" ? "failed" : "ok");
</script>

{#if kind === "AppShell"}
	<div class="h-[420px] w-[900px] max-w-full overflow-hidden rounded-(--r-3) border border-(--line)">
		{#snippet title()}
			<div class="p-titlebar"><span class="p-appmark"><Icon name="layout-dashboard" class="p-i" /></span>Yard</div>
		{/snippet}
		{#snippet rail()}
			<nav class="p-rail" aria-label="Apps">
				<span class="p-appmark"><Icon name="layout-dashboard" class="p-i" /></span>
				<a class="p-rail-btn" href="#home" aria-label="Home"><Icon name="house" class="p-i" /></a>
				<a class="p-rail-btn" href="#items" aria-label="Items" aria-current="page"><Icon name="circle-dot" class="p-i" /></a>
				<a class="p-rail-btn" href="#docs" aria-label="Docs"><Icon name="file-text" class="p-i" /></a>
			</nav>
		{/snippet}
		{#snippet sidebar()}
			<aside class="p-sidebar" aria-label="Sidebar">
				<div class="p-side-label">Views</div>
				<nav class="p-nav">
					<a class="p-nav-item" href="#all" aria-current="page"><Icon name="list" class="p-i" />All items</a>
					<a class="p-nav-item" href="#mine"><Icon name="user" class="p-i" />Mine</a>
				</nav>
			</aside>
		{/snippet}
		{#snippet main()}
			<main class="p-main">
				<header class="p-main-head"><span class="font-medium">Items</span></header>
				<div class="p-main-body p-4 text-(--text-2)">The page draws here.</div>
			</main>
		{/snippet}
		{#snippet agentPanel()}
			<aside class="p-agentpanel" aria-label="Ask">
				<div class="p-4 text-(--text-2)">Ask about what is on this page.</div>
			</aside>
		{/snippet}
		{#snippet statusbar()}
			<StatusBar>
				<StatusItem icon="layout-dashboard" label="Shed" />
				<StatusItem icon="loader-circle" label="2 running" />
			</StatusBar>
		{/snippet}
		<AppShell contained {rail} sidebar={side ? sidebar : undefined} {main} agentPanel={agent ? agentPanel : undefined} statusbar={status ? statusbar : undefined} titlebar={titlebar ? title : undefined} />
	</div>
{:else if kind === "HoverPreview"}
	{#snippet acts()}
		<a class="p-btn sm ghost" href={model.href}><Icon name="external-link" class="p-i sm" />Open</a>
		<button type="button" class="p-btn sm ghost"><Icon name="link" class="p-i sm" />Copy link</button>
	{/snippet}
	<div class="w-[320px]">
		<HoverPreview static {model} actions={actions && model.href ? acts : undefined} />
	</div>
{:else}
	<div class="w-[420px]">
		<Backlinks {groups} state={listState} {collapsed} oncollapse={(v) => (collapsed = v)} />
	</div>
{/if}
