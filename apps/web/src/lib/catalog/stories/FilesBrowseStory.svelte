<script lang="ts">
	import type { FileCopy, FileVersion, FileVersionContent, FolderEntry } from "@yard/shared/contract";
	import FileInspector from "#lib/files/FileInspector.svelte";
	import FilesCanvasView from "#lib/files/FilesCanvasView.svelte";
	import FilesColumns from "#lib/files/FilesColumns.svelte";
	import FilesGrid from "#lib/files/FilesGrid.svelte";
	import NewMenu from "#lib/files/NewMenu.svelte";
	import type { FilesColumn } from "#lib/files/columns.svelte.ts";
	import { fileProps } from "#lib/files/inspector.svelte.ts";
	import { sortRows, toRow, type FolderRow } from "#lib/files/listing.ts";
	import DocHistory from "#lib/library/DocHistory.svelte";
	import { fileSlotContext } from "#lib/files/file-views.ts";
	import { ViewRenderer, type ViewHost } from "@yard/shared/ui";
	import { normalizeView } from "@yard/shared/view";
	import FEEDBACK_FILE_VIEW from "#lib/feedback/views/file.json";
	import { fileRef, insertIntoDoc } from "#lib/library/insert-into-doc.svelte.ts";
	import { untrack } from "svelte";

	/* Fixtures for the Files views (A7, A8, A9, A34): one folder of a project, its images' thumbnails, a doc's versions. */
	let { kind = "FilesGrid", renaming = false, state = "doc" }: { kind?: string; renaming?: boolean; state?: string } = $props();

	const now = Date.parse("2026-12-30T12:00:00Z");
	const ago = (min: number) => now - min * 60_000;
	const iso = (min: number) => new Date(ago(min)).toISOString();
	const e = (path: string, dir: boolean, size: number, min: number): FolderEntry => ({ path, name: path.split("/").pop()!, dir, size, mtimeMs: ago(min) });
	const rowsOf = (entries: FolderEntry[]) => sortRows(entries.map(toRow), { key: "name", dir: "asc" });

	const ENTRIES: FolderEntry[] = [
		e("shed/assets", true, 0, 60 * 5),
		e("shed/drafts", true, 0, 60 * 30),
		e("shed/launch-plan.ydoc", true, 0, 45),
		e("shed/checkout.yproto", true, 0, 60 * 26),
		e("shed/ENG-12.item", true, 0, 60 * 3),
		e("shed/nightly-playtest.flow", true, 0, 60 * 24 * 3),
		e("shed/hero.png", false, 248_320, 60 * 24 * 2),
		e("shed/moodboard.jpg", false, 1_204_000, 60 * 24 * 6),
		e("shed/sketch.webp", false, 86_000, 60 * 24 * 8),
		e("shed/README.md", false, 4210, 60 * 2),
		e("shed/package.json", false, 1180, 60 * 24),
		e("shed/notes.txt", false, 640, 60 * 24 * 20),
	];
	const rows = rowsOf(ENTRIES);

	const svg = (a: string, b: string, shape: string) =>
		`data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="320" height="200" fill="url(#g)"/>${shape}</svg>`)}`;
	const THUMBS: Record<string, string> = {
		"shed/hero.png": svg("#3b5bdb", "#9775fa", '<circle cx="230" cy="70" r="34" fill="#fff" opacity=".85"/><path d="M0 170 L90 100 L160 150 L230 110 L320 170 V200 H0Z" fill="#1c2a6b" opacity=".7"/>'), // tokens-allow: stand-in image thumbnail, not UI chrome
		"shed/moodboard.jpg": svg("#f08c00", "#e64980", '<rect x="24" y="24" width="120" height="70" rx="8" fill="#fff" opacity=".7"/><rect x="164" y="24" width="132" height="152" rx="8" fill="#fff" opacity=".45"/><rect x="24" y="110" width="120" height="66" rx="8" fill="#fff" opacity=".6"/>'), // tokens-allow: stand-in image thumbnail, not UI chrome
		"shed/sketch.webp": svg("#e9ecef", "#ced4da", '<path d="M40 150 C 90 40, 160 40, 200 120 S 280 160, 290 60" stroke="#495057" stroke-width="5" fill="none"/>'), // tokens-allow: stand-in image thumbnail, not UI chrome
	};
	const thumb = (row: FolderRow) => THUMBS[row.path] ?? null;
	const noop = () => {};
	const one = (id: string) => ({ ids: [id], anchor: id, cursor: id });

	// Columns: the project's top, then `shed`, open on `shed/drafts`.
	const COLUMNS: FilesColumn[] = [
		{ path: "", name: "Files", rows: rowsOf([e("assets", true, 0, 60), e("shed", true, 0, 20), e("src", true, 0, 12), e("README.md", false, 900, 60 * 9)]), picked: "shed", loading: false, error: null },
		{ path: "shed", name: "shed", rows: rowsOf(ENTRIES), picked: "shed/drafts", loading: false, error: null },
	];
	const DRAFTS = rowsOf([e("shed/drafts/pitch.ydoc", true, 0, 60 * 4), e("shed/drafts/cover.png", false, 120_000, 60 * 8), e("shed/drafts/outline.md", false, 2100, 90), e("shed/drafts/budget.csv", false, 980, 60 * 50)]);

	const COPIES: FileCopy[] = [
		{ machineId: "m1", name: "Henrik's Mac Studio", role: "primary", home: true, online: true, state: "full", label: "Full copy" },
		{ machineId: "m2", name: "build-runner-02", role: "runner_only", home: false, online: true, state: "catching_up", label: "Full copy · catching up" },
		{ machineId: "m3", name: "Henrik's MacBook Air", role: "on_demand", home: false, online: false, state: "pinned", label: "Kept on this machine" },
		{ machineId: "m4", name: "Ana's ThinkPad", role: "on_demand", home: false, online: true, state: "on_demand", label: "On demand" },
	];
	const sha = (c: string) => c.repeat(40).slice(0, 40);
	const v = (id: string, message: string, author: string, min: number, run: string | null = null, source: FileVersion["source"] = "git"): FileVersion => ({
		id: source === "git" ? sha(id) : `launch-plan.ydoc/.meta/history/${id}.md`,
		source,
		path: source === "git" ? "launch-plan.ydoc/index.md" : `launch-plan.ydoc/.meta/history/${id}.md`,
		message,
		author,
		date: iso(min),
		short: source === "git" ? sha(id).slice(0, 7) : null,
		run,
	});
	const VERSIONS: FileVersion[] = [
		v("a", "Write the launch plan's pricing section", "Claude", 14, "run_318"),
		v("2026-12-30T09-10", "Before the agent's pricing pass", "Snapshot", 60 * 3, null, "snapshot"),
		v("b", "Tighten the timeline", "Henrik", 60 * 22),
		v("c", "Add risks and owners", "Ana", 60 * 24 * 3),
		v("d", "First draft from the kickoff notes", "Claude", 60 * 24 * 6, "run_244"),
		v("e", "Start the launch plan", "Henrik", 60 * 24 * 9),
	];
	const CONTENT: FileVersionContent = {
		id: VERSIONS[2]!.id,
		file: "launch-plan.ydoc/index.md",
		exists: true,
		text: "# Launch plan\n\n## Goals\n- Ship the Pane rewrite to every org by February.\n- Keep the desktop app and the web app on one design system.\n\n## Pricing\nTBD\n\n## Timeline\n- Jan 12: beta to design partners\n- Jan 26: public beta\n- Feb 9: general availability\n",
		size: 280,
		truncated: false,
	};

	const doc = rows.find((r) => r.path === "shed/launch-plan.ydoc")!;
	const image = rows.find((r) => r.path === "shed/hero.png")!;
	const insRow = $derived(state === "none" ? null : state === "image" || state === "insert" ? image : doc);
	// Insert into a doc (F3): the picture as an `image` card, the project's docs to pick from (no doc opened last).
	const DOCS = [
		{ id: "doc_build", title: "Build log" },
		{ id: "doc_roof", title: "Roof plan" },
		{ id: "doc_shop", title: "Shopping list" },
	];
	const insert = insertIntoDoc({
		target: () => fileRef("p1", image, true),
		open: noop,
		toast: noop,
		io: { docs: async () => DOCS, lastDoc: () => null, place: async () => "placed" },
	});
	$effect(() => {
		if (state === "insert") untrack(() => void insert.start());
	});
	// The `files.view` slot (W10): the Feedback mod's file view, on stand-in feedback, as Files' SlotHost draws it.
	const fileView = normalizeView(FEEDBACK_FILE_VIEW);
	const feedback = (id: string, title: string, state: string, tags: string[]) => ({ id: `feedback:${id}`, kind: "feedback", components: { Title: { data: { text: title } }, Status: { data: { state } }, Tags: { data: { tags } } } });
	const host: ViewHost = { onaction: () => {} };
	const viewScope = $derived({ open: [feedback("a", "The launch plan's pricing table is cut off on a phone", "new", ["mobile"]), feedback("b", "Say when the shed kit ships", "seen", ["docs"]), feedback("c", "Dark mode for the plan page", "in_progress", ["idea"])], $entity: fileSlotContext(insRow, "p1")?.entity ?? null, $project: "p1", prefs: {}, $selection: [] });
</script>

<div class="frame" data-story-kind={kind}>
	{#if kind === "FilesGrid"}
		<FilesGrid
			{rows}
			selection={one(renaming ? "shed/README.md" : "shed/hero.png")}
			{thumb}
			renaming={renaming ? { path: "shed/README.md", error: null } : null}
			onselectionchange={noop}
			onopen={noop}
			onvisible={noop}
			onrename={noop}
			onrenamecommit={noop}
			onrenamecancel={noop}
			onmove={noop}
		/>
	{:else if kind === "FilesColumns"}
		<div class="tall">
			<FilesColumns columns={COLUMNS} name="drafts" rows={DRAFTS} selection={one("shed/drafts/outline.md")} onselectionchange={noop} onopen={noop} onup={noop} onrename={noop} onrenamecommit={noop} onrenamecancel={noop} onmove={noop}>
				{#snippet preview()}
					<FileInspector
						row={DRAFTS.find((r) => r.name === "outline.md")!}
						kind="markdown"
						url="#outline.md"
						text={{ status: "ready", text: "", truncated: false, html: "<h2>Outline</h2><ul><li>Why now</li><li>What ships</li><li>Pricing</li></ul>" }}
						props={fileProps(DRAFTS.find((r) => r.name === "outline.md")!)}
						copies={COPIES.slice(0, 2)}
						versions={VERSIONS.slice(2, 4)}
						onrename={noop}
						ontrash={noop}
						oncopypath={noop}
						onhistory={noop}
						onrestore={noop}
						onconfirm={noop}
						oncancel={noop}
					/>
				{/snippet}
			</FilesColumns>
		</div>
	{:else if kind === "FilesCanvasView"}
		<div class="tall"><FilesCanvasView {rows} selection={one("shed/launch-plan.ydoc")} {thumb} onselectionchange={noop} onopen={noop} onvisible={noop} /></div>
	{:else if kind === "NewMenu"}
		<NewMenu folder="shed" open inline onnew={noop} />
	{:else if kind === "FileInspector"}
		<div class="tall">
			<FileInspector
				row={insRow}
				kind={insRow === image ? "image" : null}
				url={insRow === image ? THUMBS["shed/hero.png"]! : null}
				props={insRow ? fileProps(insRow) : []}
				copies={COPIES}
				versions={state === "outdated" ? [] : VERSIONS.slice(0, 5)}
				versionsError={state === "outdated" ? "This project's runner keeps no versions yet: update it to see them." : null}
				confirm={state === "confirm" ? VERSIONS[2]!.id : null}
				openHref={insRow === doc ? "#docs/launch-plan" : null}
				onrename={noop}
				ontrash={noop}
				oncopypath={noop}
				onhistory={noop}
				onrestore={noop}
				onconfirm={noop}
				oncancel={noop}
				onclose={noop}
				views={state === "mod view" ? modViews : undefined}
				keep={state === "desktop" ? { label: "Keep on this Mac", on: true, busy: false } : null}
				onkeep={noop}
				keepOn={state === "web keep" ? { machines: [{ id: "m3", name: "ana-mbp", on: true }, { id: "m4", name: "Office iMac", on: false }], busy: false } : null}
				onkeepon={noop}
				keptOn={state === "desktop" || state === "web keep" ? ["m3"] : []}
				reveal={state === "desktop" ? "Show in Finder" : null}
				insert={state === "insert" ? insert : null}
				onreveal={noop}
			/>
		</div>
	{:else if kind === "DocHistory"}
		<div class="tall">
			<DocHistory
				title="launch-plan.ydoc"
				versions={state === "loading" || state === "outdated" ? [] : VERSIONS}
				loading={state === "loading"}
				error={state === "outdated" ? "This project's runner keeps no versions yet: update it to see them." : null}
				outdated={state === "outdated"}
				open={state === "open" || state === "confirm" ? VERSIONS[2]!.id : null}
				content={state === "open" || state === "confirm" ? CONTENT : null}
				confirm={state === "confirm" ? VERSIONS[2]!.id : null}
				runHref={(run) => `#${run}`}
				onpick={noop}
				onrestore={noop}
				onconfirm={noop}
				oncancel={noop}
				onclose={noop}
			/>
		</div>
	{/if}
</div>

{#snippet modViews()}
	<div data-slot="files.view"><ViewRenderer view={fileView} {host} scope={viewScope} /></div>
{/snippet}

<style>
	.frame {
		width: 100%;
		min-width: 0;
		height: 100%;
		display: flex;
		flex-direction: column;
	}
	.tall {
		flex: 1;
		min-height: 520px;
		display: flex;
		flex-direction: column;
	}
	.tall > :global(*) {
		flex: 1;
		min-height: 0;
	}
</style>
