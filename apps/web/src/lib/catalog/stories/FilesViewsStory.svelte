<script lang="ts">
	import type { FolderEntry, HistoryDiff, ProjectCommit, TrashEntry } from "@yard/shared/contract";
	import FilesPage from "#lib/files/FilesPage.svelte";
	import FilesTable from "#lib/files/FilesTable.svelte";
	import HistoryView from "#lib/files/HistoryView.svelte";
	import TrashView from "#lib/files/TrashView.svelte";
	import { visibleEntries } from "#lib/files/hidden.ts";
	import FilesPlaces from "#lib/files/FilesPlaces.svelte";
	import FilesSidebar, { type SidebarFolder, type SidebarPlace } from "#lib/files/FilesSidebar.svelte";
	import FileViewer from "#lib/files/FileViewer.svelte";
	import { filterRows, sortRows, toRow } from "#lib/files/listing.ts";
	import { placeCrumbs } from "#lib/files/organize.ts";
	import type { ItemFolder } from "@yard/shared/contract";
	import FilesToolbar from "#lib/files/FilesToolbar.svelte";
	import { folderSync, rowSync } from "#lib/files/sync.ts";
	import type { FileCopy, FilePin } from "@yard/shared/contract";

	let {
		kind = "FilesTable",
		hidden = false,
		state = "filled",
		typed = false,
		phone = false,
		sync = false,
		syncState = "any",
	}: { kind?: string; hidden?: boolean; state?: string; typed?: boolean; phone?: boolean; sync?: boolean; syncState?: string } = $props();

	const now = Date.parse("2026-12-30T12:00:00Z");
	const ago = (min: number) => now - min * 60_000;
	const iso = (min: number) => new Date(ago(min)).toISOString();
	const e = (path: string, dir: boolean, size: number, min: number): FolderEntry => ({ path, name: path.split("/").pop()!, dir, size, mtimeMs: ago(min) });

	const ENTRIES: FolderEntry[] = [
		e(".yard", true, 0, 30),
		e(".env", false, 220, 60 * 24 * 9),
		e(".gitignore", false, 88, 60 * 24 * 40),
		e("src", true, 0, 12),
		e("assets", true, 0, 60 * 5),
		e("launch-plan.ydoc", true, 0, 45),
		e("checkout.yproto", true, 0, 60 * 26),
		e("nightly-playtest.flow", true, 0, 60 * 24 * 3),
		e("README.md", false, 4210, 60 * 2),
		e("package.json", false, 1180, 60 * 24),
		e("logo.png", false, 48_320, 60 * 24 * 12),
	];
	const rows = $derived(sortRows(visibleEntries(ENTRIES.map(toRow), hidden), { key: "name", dir: "asc" }));
	const noop = () => {};
	const selection = { ids: [], anchor: null, cursor: null };

	const trashed = (id: string, from: string, min: number, dir = false): TrashEntry => ({
		id,
		name: from.split("/").pop()!,
		from,
		dir,
		size: dir ? null : 1200 + min,
		trashedAt: iso(min),
		by: "Henrik",
		keptUntil: new Date(ago(min) + 30 * 86_400_000).toISOString(),
		bundle: from.endsWith(".ydoc"),
	});
	const TRASH: TrashEntry[] = [trashed("t1", "notes/old-roadmap.md", 20), trashed("t2", "drafts/pitch.ydoc", 60 * 5, true), trashed("t3", "assets/hero-v1.png", 60 * 24 * 4), trashed("t4", "scripts/seed.ts", 60 * 24 * 12)];

	const COMMITS: ProjectCommit[] = [
		{ sha: "a1b2c3d4e5f60718", short: "a1b2c3d", message: "Write the launch plan's pricing section", author: "Claude", date: iso(14), run: "run_318" },
		{ sha: "b2c3d4e5f6071829", short: "b2c3d4e", message: "Move the hero image into assets", author: "Henrik", date: iso(60 * 3), run: null },
		{ sha: "c3d4e5f60718293a", short: "c3d4e5f", message: "Nightly playtest: add the remap check", author: "nightly-playtest.flow", date: iso(60 * 20), run: "run_301" },
	];
	const DIFF: HistoryDiff = {
		sha: "a1b2c3d4e5f60718",
		files: [
			{ path: "launch-plan.ydoc/index.md", status: "M", additions: 6, deletions: 1, binary: false },
			{ path: "README.md", status: "M", additions: 1, deletions: 0, binary: false },
		],
		path: "launch-plan.ydoc/index.md",
		diff: "diff --git a/launch-plan.ydoc/index.md b/launch-plan.ydoc/index.md\n--- a/launch-plan.ydoc/index.md\n+++ b/launch-plan.ydoc/index.md\n@@ -3,4 +3,9 @@\n ## Pricing\n-TBD\n+Free for one runner.\n+\n+Team: per seat, monthly.\n+\n+- hosting included\n+- 30 days of trash\n ## Timeline\n",
		truncated: false,
	};

	const crumbs = placeCrumbs("src", [], (p) => `#${p}`);
	const PLACES: SidebarPlace[] = [
		{ at: "folder", label: "All files", icon: "folder-open", href: "#" },
		{ at: "recent", label: "Recent", icon: "clock", href: "#~recent" },
		{ at: "starred", label: "Starred", icon: "star", href: "#~starred" },
		{ at: "items", label: "Items", icon: "circle-dot", href: "#~items", count: 2 },
		{ at: "repos", label: "Repositories", icon: "git-branch", href: "#~repos" },
		{ at: "history", label: "History", icon: "history", href: "#~history" },
		{ at: "trash", label: "Trash", icon: "trash-2", href: "#~trash" },
	];
	const branch = (path: string, depth: number, over: Partial<SidebarFolder> = {}): SidebarFolder => ({ path, name: path.split("/").pop()!, href: `#${path}`, depth, parent: false, open: false, active: false, ...over });
	const TREE = [branch("assets", 0, { parent: true }), branch("src", 0, { parent: true, open: true, active: true }), branch("src/lib", 1), branch("src/routes", 1, { parent: true }), branch("goals", 0, { muted: true })];
	const itemFolder = (n: number, title: string, open: boolean, min: number, repos: string[] = []): ItemFolder => ({ path: `folder-${n}`, open, item: { id: `i${n}`, key: `SHED-${n}`, title }, title, mtimeMs: ago(min), checkouts: repos.map((repo) => ({ repo, path: `worktrees/${n}-${repo}` })) });
	const ITEMS = [itemFolder(41, "Bulk select for assets", true, 12, ["atlas"]), itemFolder(38, "Remap keys on the numpad", true, 60 * 7), itemFolder(22, "Hero image loads twice", false, 60 * 24 * 9)];
	const CSV = "month,signups,paid\n2026-10,120,14\n2026-11,188,25\n2026-12,241,39\n";
	/** The Sync column and filter (`sync` on): this Mac keeps assets/ and the plan; the rest is synced or on demand. */
	const COPIES: FileCopy[] = [
		{ machineId: "m1", name: "Henrik's Mac Studio", role: "primary", home: true, online: true, state: "full", label: "Full copy" },
		{ machineId: "m3", name: "Henrik's MacBook Air", role: "on_demand", home: false, online: true, state: "on_demand", label: "On demand" },
	];
	const PINS: FilePin[] = [
		{ machineId: "m3", path: "assets" },
		{ machineId: "m3", path: "launch-plan.ydoc" },
	];
	const SYNCED = folderSync(COPIES);
	const syncFilter = $derived(syncState === "any" ? "" : `sync:${syncState}`);
	const syncOf = (path: string) => (path === "logo.png" ? { key: "ondemand" as const, where: "cloud" as const, icon: "cloud" as const, label: "On demand" } : rowSync(path, COPIES, PINS, "m3"));
	const syncRows = $derived(filterRows(rows, syncFilter, new Set(), now, (p) => syncOf(p)?.key ?? null));
	const loading = $derived(state === "loading");
	const isEmpty = $derived(state === "empty");
</script>

<div class="frame">
	{#if kind === "FilesPage"}
		<FilesPage title="Shed" {crumbs} at="folder" {phone} {side}>
			<FilesTable rows={isEmpty ? [] : rows.map((r) => ({ ...r, depth: 0 }))} {selection} sort={{ key: "name", dir: "asc" }} filter="" {loading} busy={false} error={null} empty={isEmpty} href={(r) => `#${r.path}`} onselectionchange={noop} onsort={noop} ontrash={noop} onclear={noop} />
		</FilesPage>
	{:else if kind === "FilesSidebar"}
		{@render side()}
	{:else if kind === "FilesPlaces"}
		<FilesPlaces kind={state === "repos" ? "repos" : "items"} items={isEmpty ? [] : ITEMS} repos={[{ name: "atlas", href: "#atlas", branch: "main", ready: true }, { name: "site", href: "#site", branch: null, ready: false }]} {loading} href={(p) => `#${p}`} itemHref={(key) => `#${key}`} settingsHref="#settings" />
	{:else if kind === "FileViewer"}
		<div class="tall">
			{#if state === "table"}
				<FileViewer name="signups.csv" kind="table" text={{ status: "ready", text: CSV, truncated: false }} limit="400 KB" folderHref="#" ondownload={noop} onretry={noop} />
			{:else if state === "no preview"}
				<FileViewer name="brand-kit.zip" kind="other" blank about="Archive · 12 MB" limit="400 KB" folderHref="#" ondownload={noop} onretry={noop} />
			{:else if state === "gone"}
				<FileViewer name="old-plan.md" kind="markdown" missing limit="400 KB" folderHref="#" ondownload={noop} onretry={noop} />
			{:else}
				<FileViewer name="README.md" kind="markdown" text={{ status: "ready", text: "", truncated: false, html: "<h1>Shed</h1><p>Where the build lives.</p><ul><li>Plans in <code>docs/</code></li><li>Art in <code>assets/</code></li></ul>" }} limit="400 KB" folderHref="#" ondownload={noop} onretry={noop} />
			{/if}
		</div>
	{:else if kind === "TrashView"}
		<TrashView
			rows={isEmpty ? [] : TRASH}
			selection={{ ids: ["t2"], anchor: "t2", cursor: "t2" }}
			keptDays={30}
			{now}
			{loading}
			loaded={!loading}
			busy={false}
			error={null}
			confirm={typed ? { ids: TRASH.map((t) => t.id), typed: true, text: "" } : null}
			confirmReady={false}
			onselectionchange={noop}
			onrestore={noop}
			onpurge={noop}
			onempty={noop}
			ontype={noop}
			onconfirm={noop}
			oncancel={noop}
			onclear={noop}
		/>
	{:else if kind === "HistoryView"}
		<HistoryView
			commits={isEmpty ? [] : COMMITS}
			open={state === "open" ? COMMITS[0]!.sha : null}
			diff={state === "open" ? DIFF : null}
			diffLoading={false}
			diffError={null}
			{loading}
			loaded={!loading}
			error={null}
			busy={false}
			confirm={null}
			{now}
			runHref={(run) => `#${run}`}
			onopen={noop}
			onfile={noop}
			onrevert={noop}
			onconfirm={noop}
			oncancel={noop}
		/>
	{:else if sync}
		<FilesToolbar filter={syncFilter} sort={{ key: "name", dir: "asc" }} showHidden={false} hidden={3} selected={0} total={syncRows.length} sync={SYNCED} syncText="Synced · 2 machines" here onfilter={noop} onsort={noop} ontogglehidden={noop} />
		<FilesTable rows={syncRows.map((r) => ({ ...r, depth: 0 }))} {selection} sort={{ key: "name", dir: "asc" }} filter={syncFilter} loading={false} busy={false} error={null} empty={false} href={(r) => `#${r.path}`} {syncOf} onselectionchange={noop} onsort={noop} ontrash={noop} onclear={noop} />
	{:else}
		<FilesTable rows={isEmpty ? [] : rows.map((r) => ({ ...r, depth: 0 }))} {selection} sort={{ key: "name", dir: "asc" }} filter="" {loading} busy={false} error={null} empty={isEmpty} href={(r) => `#${r.path}`} onselectionchange={noop} onsort={noop} ontrash={noop} onclear={noop} />
	{/if}
</div>

{#snippet side()}<FilesSidebar title="Shed" places={PLACES} folders={TREE} at="folder" />{/snippet}

<style>
	.frame {
		width: 100%;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}
	.tall {
		display: flex;
		height: 460px;
	}
</style>
