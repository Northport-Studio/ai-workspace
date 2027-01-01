<script lang="ts">
	import type { FolderEntry, HistoryDiff, ProjectCommit, TrashEntry } from "@yard/shared/contract";
	import FilesPage from "#lib/files/FilesPage.svelte";
	import FilesTable from "#lib/files/FilesTable.svelte";
	import HistoryView from "#lib/files/HistoryView.svelte";
	import TrashView from "#lib/files/TrashView.svelte";
	import { visibleEntries } from "#lib/files/hidden.ts";
	import { crumbsOf, filterRows, sortRows, toRow } from "#lib/files/listing.ts";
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

	const crumbs = crumbsOf("src", (p) => `#${p}`);
	const folders = [
		{ name: "assets", href: "#assets", active: false },
		{ name: "src", href: "#src", active: true },
		{ name: ".yard", href: "#.yard", active: false, hidden: true },
	];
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
		<FilesPage title="Shed" {crumbs} at="folder" rootHref="#" folders={folders.filter((f) => hidden || !f.hidden)} projects={[]} historyHref="#~history" trashHref="#~trash" trashCount={TRASH.length} {phone}>
			<FilesTable rows={isEmpty ? [] : rows.map((r) => ({ ...r, depth: 0 }))} {selection} sort={{ key: "name", dir: "asc" }} filter="" showHidden={hidden} {loading} busy={false} error={null} empty={isEmpty} href={(r) => `#${r.path}`} onselectionchange={noop} onsort={noop} ontogglehidden={noop} ontrash={noop} onclear={noop} />
		</FilesPage>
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
		<FilesTable rows={syncRows.map((r) => ({ ...r, depth: 0 }))} {selection} sort={{ key: "name", dir: "asc" }} filter={syncFilter} showHidden={false} loading={false} busy={false} error={null} empty={false} href={(r) => `#${r.path}`} {syncOf} onselectionchange={noop} onsort={noop} ontogglehidden={noop} ontrash={noop} onclear={noop} />
	{:else}
		<FilesTable rows={isEmpty ? [] : rows.map((r) => ({ ...r, depth: 0 }))} {selection} sort={{ key: "name", dir: "asc" }} filter="" showHidden={hidden} {loading} busy={false} error={null} empty={isEmpty} href={(r) => `#${r.path}`} onselectionchange={noop} onsort={noop} ontogglehidden={noop} ontrash={noop} onclear={noop} />
	{/if}
</div>

<style>
	.frame {
		width: 100%;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}
</style>
