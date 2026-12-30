<script lang="ts">
	/*
	 * Runs › Overview (W41): `/[org]/[scope]/runs`, every project's runs in `all`, one project's in a project scope.
	 * `?range=7d|30d|90d`, `?kind=agent,test` and `?show=table` are the filters and the chart's Chart / Table switch.
	 * The page makes `RunsOverview` (`#lib/runs/runs.svelte.ts` on `runs-api.ts`), follows the org's runs, and keeps
	 * the head: Updated, and ⋯ (Pin to sidebar, Export as CSV, Copy link to this view, Save as view).
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import type { RunKind, SavedView } from "@yard/shared/contract";
	import { Icon, IconButton, Menu, MenuDivider, MenuItem, PageShell, type PinnedRow } from "@yard/shared/ui";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import { copyText } from "#lib/format/nav.ts";
	import { KIND_LABEL, KINDS, parseViewQuery, rangeOf, type RangeDays } from "#lib/runs/kpis.ts";
	import RunsOverviewView from "#lib/runs/RunsOverviewView.svelte";
	import RunsTabs from "#lib/runs/RunsTabs.svelte";
	import { httpRuns } from "#lib/runs/runs-api.ts";
	import { RunsOverview } from "#lib/runs/runs.svelte.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";
	import { orgPinRow } from "#lib/shell/places.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";

	const org = getOrgState();
	const shell = getShellState();
	const slug = $derived(page.params.org ?? "");
	const scope = $derived(page.params.scope ?? "all");
	const scopes = new ScopeProjects(() => org.org?.id);
	const project = $derived(scopes.of(scope));
	const ready = $derived(!!org.org?.id && scopes.loaded && project !== undefined);

	const params = $derived(page.url.searchParams);
	const days = $derived(rangeOf(params.get("range")));
	const kinds = $derived((params.get("kind") ?? "").split(",").filter((k): k is RunKind => (KINDS as string[]).includes(k)));
	const mode = $derived<"chart" | "table">(params.get("show") === "table" ? "table" : "chart");

	const overview = new RunsOverview(httpRuns(), () => ({ org: org.org?.id ?? null, project: project?.id ?? null, days, kinds }));
	const projectKeys = $derived(new Map(scopes.projects.map((p) => [p.id, p.key ?? p.name])));

	let now = $state(new Date()); // ui-state: the clock "Updated … ago" reads, ticking
	let moreAnchor = $state<HTMLElement | null>(null); // ui-state: the ⋯ menu's anchor, open while set

	$effect(() => {
		if (org.org?.id) void scopes.load();
	});
	$effect(() => {
		if (!ready) return;
		void days;
		void kinds.join(",");
		void project;
		untrack(() => void overview.load());
	});
	$effect(() => {
		const id = org.org?.id;
		if (id) return untrack(() => overview.watch(id));
	});
	$effect(() => {
		const t = setInterval(() => (now = new Date()), 5000);
		return () => clearInterval(t);
	});

	function setParams(patch: Record<string, string | null>) {
		const url = new URL(page.url.href);
		for (const [k, v] of Object.entries(patch)) {
			if (v === null || v === "") url.searchParams.delete(k);
			else url.searchParams.set(k, v);
		}
		void goto(`${url.pathname}${url.search}`, { replace: true, reset: false });
	}

	const onrange = (d: RangeDays) => setParams({ range: d === 30 ? null : `${d}d` });
	const onkinds = (next: RunKind[]) => setParams({ kind: next.length ? next.join(",") : null });
	const onmode = (m: "chart" | "table") => setParams({ show: m === "table" ? "table" : null });
	const onview = (view: SavedView) => {
		const q = parseViewQuery(view.query.q);
		setParams({ range: q.days === 30 ? null : `${q.days}d`, kind: q.kinds.length ? q.kinds.join(",") : null });
	};

	const pinSource = $derived(shell?.pins.pins ?? overview.pins);
	const pins = $derived<PinnedRow[]>(
		pinSource.map((p) => {
			const row = orgPinRow(p, slug, scope);
			return { id: row.id, label: row.label, href: row.href, icon: row.kind === "item" ? "circle-dot" : row.kind === "run" ? "play" : "file-text" };
		}),
	);

	const updated = $derived.by(() => {
		if (!overview.updatedAt) return "";
		const s = Math.max(0, Math.round((now.getTime() - overview.updatedAt) / 1000));
		return s < 60 ? `Updated ${s} s ago` : `Updated ${Math.round(s / 60)} min ago`;
	});
	const viewName = $derived(`${kinds.length ? kinds.map((k) => KIND_LABEL[k]).join(", ") : "Runs"} · ${days} days`);

	async function save(sidebar: boolean) {
		try {
			await overview.save(viewName, sidebar);
			toasts.show(sidebar ? `Pinned ${viewName} to the sidebar` : `Saved ${viewName}`);
		} catch {
			toasts.show("Could not save the view", "error");
		}
	}
	function exportCsv() {
		const href = overview.exportUrl();
		if (href) window.open(href, "_blank", "noopener");
	}
	async function copyLink() {
		toasts.show((await copyText(page.url.href)) ? "Link copied" : "Could not copy the link", "default");
	}
</script>

<svelte:head><title>Runs · {project ? project.name : "All projects"}</title></svelte:head>

<PageShell title="Runs">
	{#snippet actions()}
		{#if updated}<span class="p-c3 whitespace-nowrap" aria-live="off">{updated}</span>{/if}
		<IconButton label="More" haspopup="menu" expanded={!!moreAnchor} onclick={(e) => (moreAnchor = moreAnchor ? null : (e.currentTarget as HTMLElement))}>
			<Icon name="ellipsis" size={14} />
		</IconButton>
		{#if moreAnchor}
			<Menu anchor={moreAnchor} label="Dashboard" onclose={() => (moreAnchor = null)} data={{ "data-runs-menu": "m-dash" }}>
				<MenuItem icon="pin" onselect={() => void save(true)}>Pin to sidebar</MenuItem>
				<MenuItem icon="download" onselect={exportCsv}>Export as CSV</MenuItem>
				<MenuItem icon="link" onselect={() => void copyLink()}>Copy link to this view</MenuItem>
				<MenuDivider />
				<MenuItem icon="star" onselect={() => void save(false)}>Save as view</MenuItem>
			</Menu>
		{/if}
	{/snippet}
	{#snippet bar()}
		<RunsTabs org={slug} {scope} current="overview" range={params.get("range")} />
	{/snippet}
	<RunsOverviewView
		{overview}
		{days}
		{kinds}
		{mode}
		projects={projectKeys}
		{pins}
		machinesHref="/{slug}/settings/machines"
		phone={viewport.phone}
		{now}
		{onrange}
		{onkinds}
		{onmode}
		{onview}
		onunpin={shell ? (row) => void shell.pins.unpin(row.id) : undefined}
		onmovepin={shell ? (id, to) => void shell.pins.move(id, to) : undefined}
	/>
</PageShell>
