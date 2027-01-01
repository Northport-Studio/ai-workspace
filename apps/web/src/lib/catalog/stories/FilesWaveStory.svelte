<script lang="ts">
	import { untrack } from "svelte";
	import type { CommentAnchor as Anchor, CommentThread, FolderEntry } from "@yard/shared/contract";
	import { CommentAnchor, CommentComposer, DropTarget } from "@yard/shared/ui";
	import ObjectCommentsView from "#lib/comments/ObjectCommentsView.svelte";
	import { ObjectComments, type ObjectCommentsClient } from "#lib/comments/object-comments.svelte.ts";
	import BulkBar from "#lib/files/BulkBar.svelte";
	import FilePicker from "#lib/files/FilePicker.svelte";
	import QuickOpen from "#lib/files/QuickOpen.svelte";
	import SearchPanel from "#lib/files/SearchPanel.svelte";
	import UploadProgress from "#lib/files/UploadProgress.svelte";
	import { FilesBulk } from "#lib/files/bulk.svelte.ts";
	import type { FilesClient } from "#lib/files/client.ts";
	import { FilePickerState } from "#lib/files/file-picker.svelte.ts";
	import { FileFind, FileSearch, type FindClient, type FindPlace } from "#lib/files/find.svelte.ts";
	import { groupMatches } from "#lib/files/find.ts";
	import RepoInspector from "#lib/repos/RepoInspector.svelte";
	import { branchesOf, type WorkspaceRepo } from "#lib/repos/files-repos.svelte.ts";
	import type { UploadEntry } from "#lib/uploads-queue.svelte.ts";

	/*
	 * Fixtures for wave 8's Files pieces (F50, A10, A11, A13): comments on an object, the comment places, the composer,
	 * Add from Files, the upload card and the selection bar, the drop target, a repository's inspector, ⌘O and ⌘⇧F.
	 * The systems run on fakes: nothing leaves the page.
	 */
	let { kind = "ObjectCommentsView", state: look = "open" }: { kind?: string; state?: string } = $props();

	let seq = 0;
	const thread = (anchor: Anchor, bodies: [string, string][], resolved = false): CommentThread => ({
		id: `cth_${++seq}`,
		workspaceId: "prj_shed",
		containerId: null,
		objectId: "obj_hero",
		anchor,
		resolved,
		resolvedBy: resolved ? { id: "u2", name: "Lin" } : null,
		createdAt: "2026-12-29T10:00:00Z",
		comments: bodies.map(([who, body], i) => ({ id: `cmt_${seq}_${i}`, author: { id: who === "Ada" ? "u1" : "u2", name: who }, body, createdAt: `2026-12-29T1${i}:00:00Z`, editedAt: null, deleted: false, attachments: [] })),
		sent: null,
	});
	const THREADS: CommentThread[] = [
		thread({ kind: "object" }, [["Ada", "Can we get a darker variant of this for the dark theme?"], ["Lin", "Yes, exporting one now."]]),
		thread({ kind: "text", doc: "doc", quote: "Ships to the first ten studios in March" }, [["Lin", "Is March still right after the slip?"]]),
		thread({ kind: "cell", row: 3, col: 1 }, [["Ada", "This total double-counts the refunds."]], true),
	];
	const commentsClient: ObjectCommentsClient = {
		list: async () => ({ threads: THREADS, objectId: "obj_hero", projectId: "prj_shed" }),
		start: async (_id, body) => thread(body.anchor, [["Ada", body.body]]),
		reply: async (id, body) => ({ ...THREADS.find((t) => t.id === id)!, comments: [...THREADS.find((t) => t.id === id)!.comments, { ...THREADS[0]!.comments[0]!, id: `cmt_r${++seq}`, body: body.body }] }),
		resolve: async (id, resolved) => ({ ...THREADS.find((t) => t.id === id)!, resolved }),
		remove: async () => {},
	};
	const comments = new ObjectComments(commentsClient);
	void comments.load("obj_hero").then(() => {
		if (look === "resolved") comments.showResolved = true;
	});
	const MEMBERS = [
		{ id: "u1", name: "Ada" },
		{ id: "u2", name: "Lin" },
	];

	const e = (path: string, dir: boolean, size = 0): FolderEntry => ({ path, name: path.split("/").pop()!, dir, size, mtimeMs: Date.parse("2026-12-28T09:00:00Z") });
	const FOLDERS: Record<string, FolderEntry[]> = {
		"": [e("assets", true), e("drafts", true), e("README.md", false, 4210), e("launch-plan.md", false, 9800)],
		assets: [e("assets/hero.png", false, 248_320), e("assets/hero-dark.png", false, 251_004), e("assets/moodboard.jpg", false, 1_204_000), e("assets/logo.svg", false, 3_200)],
		drafts: [e("drafts/press.md", false, 2_100)],
	};
	const filesClient = {
		folder: async (_p: string, path: string) => ({ path, entries: FOLDERS[path] ?? [], truncated: false, hidden: false, hiddenCount: 0 }),
		items: async () => [
			{ id: "itm_1", key: "SHED-12", title: "Launch page hero" },
			{ id: "itm_2", key: "SHED-14", title: "Press kit" },
		],
	} as unknown as FilesClient;
	const picker = new FilePickerState(filesClient);
	$effect(() => {
		if (kind !== "FilePicker") return;
		untrack(() => void picker.show("prj_shed", { at: "assets", verb: "Attach", onpick: () => {} }).then(() => {
			const rows = picker.shown;
			if (rows[0]) picker.toggle(rows[0]);
			if (rows[1]) picker.toggle(rows[1]);
		}));
		return () => untrack(() => picker.close());
	});

	const bulk = new FilesBulk(() => "prj_shed", { client: filesClient, urlOf: () => "" });
	$effect(() => {
		if (kind === "FilesBulkBar" && look === "attach") bulk.chooseItem(["assets/hero.png", "assets/hero-dark.png"]);
		return () => bulk.cancelChoose();
	});

	const UPLOADS: UploadEntry[] = [
		{ id: "u1", name: "hero@2x.png", size: 2_400_000, progress: 1, status: "done", error: null, path: "uploads/hero@2x.png" },
		{ id: "u2", name: "walkthrough.mov", size: 48_000_000, progress: 0.42, status: "uploading", error: null, path: null },
		{ id: "u3", name: "brand-guide.pdf", size: 6_100_000, progress: 0.08, status: "uploading", error: null, path: null },
		{ id: "u4", name: "fonts.zip", size: 12_000_000, progress: 0, status: "queued", error: null, path: null },
		{ id: "u5", name: "old-export.psd", size: 210_000_000, progress: 0, status: "failed", error: "Larger than the 200 MB a file may be", path: null },
	];
	const uploadProgress = (list: UploadEntry[]) => list.reduce((n, x) => n + x.size * (x.status === "done" ? 1 : x.progress), 0) / list.reduce((n, x) => n + x.size, 0);

	const REPO: WorkspaceRepo = $derived({
		repo: { id: "rep_1", slug: "shed-site", fullName: "shedworks/shed-site", description: "The studio's website", private: true, defaultBranch: "main", parent: null, pullsTo: "self", createdAt: "2026-10-01T00:00:00Z" },
		status: "ready",
		state: look === "fetching" ? "fetching" : "ready",
		error: null,
		errorAt: null,
		checkedAt: "2026-12-30T09:12:00Z",
		head: "4f2a9c1e7b0d",
		branch: "feat/hero-dark",
		readOnly: look === "readonly",
		...(look === "fetching" ? { progress: { phase: "receiving" as const, percent: 64 } } : {}),
	});
	const BRANCHES = branchesOf(
		{
			branches: ["main", "feat/hero-dark", "feat/press-kit", "fix/footer-links"],
			current: "feat/hero-dark",
			details: [
				{ name: "main", commit: "a1", date: "2026-12-29T10:00:00Z", subject: "Release 4.2" },
				{ name: "feat/hero-dark", commit: "4f", date: "2026-12-30T08:00:00Z", subject: "Dark hero" },
			],
		},
		"feat/hero-dark",
	);

	const PATHS = ["README.md", "launch-plan.md", "assets/hero.png", "assets/hero-dark.png", "assets/logo.svg", "drafts/press.md", "src/lib/files/FilePicker.svelte", "src/lib/files/file-picker.svelte.ts", "src/routes/files/+page.svelte"];
	const findClient: FindClient = {
		files: async (_p, place) => ({ files: place.scope === "repo" ? ["src/components/Hero.svelte", "src/components/Footer.svelte", "src/pages/index.astro", "package.json"] : PATHS, truncated: false }),
		grep: async () => ({ matches: [], truncated: false }),
	};
	const PLACES: FindPlace[] = [{ scope: "workspace" }, { scope: "repo", repo: "shed-site", name: "shed-site" }];
	const find = new FileFind(
		() => "prj_shed",
		() => PLACES,
		findClient,
	);
	$effect(() => {
		if (kind !== "QuickOpen") return;
		find.query = look === "empty" ? "" : "hero";
		void find.show();
		return () => find.close();
	});
	const search = new FileSearch(() => "prj_shed", findClient);
	$effect(() => {
		if (kind !== "SearchPanel") return;
		search.query = "hero";
		search.searched = look === "empty" ? "" : "hero";
		if (look !== "empty") {
			search.results = groupMatches(
				[
					{ path: "launch-plan.md", line: 12, text: "The hero image leads the page; the dark hero follows the theme." },
					{ path: "launch-plan.md", line: 40, text: "Swap the hero before the press day." },
					{ path: "drafts/press.md", line: 3, text: "A new hero for the studio's site, drawn by Lin." },
					{ path: "src/routes/files/+page.svelte", line: 88, text: '<img class="hero" src={hero} alt="" />' },
				],
				"hero",
				false,
			);
		}
		search.show();
		return () => search.close();
	});

	const noop = () => {};
	let draft = $state("Looks right to me. @Lin can you check the dark one?"); // ui-state: the composer's demo text
</script>

{#if kind === "ObjectCommentsView"}
	<div class="h-[560px] w-[360px] overflow-auto">
		<ObjectCommentsView {comments} title="hero.png" members={MEMBERS} me="u1" canWrite={look !== "viewer"} onfromfiles={noop} />
	</div>
{:else if kind === "CommentAnchor"}
	<div class="relative flex h-[260px] w-[560px] gap-6">
		<div class="relative w-10 border-r border-(--line)">
			<CommentAnchor placement="gutter" count={2} label="Lines 12–14" top={24} onclick={noop} />
			<CommentAnchor placement="gutter" count={1} resolved label="Line 40" top={120} onclick={noop} />
		</div>
		<div class="relative flex-1 rounded-(--r-2) bg-(--sunken)">
			<CommentAnchor placement="pin" count={1} pin={1} label="Point on the canvas" x={0.3} y={0.4} active onclick={noop} />
			<CommentAnchor placement="pin" count={3} pin={2} label="Point on the canvas" x={0.7} y={0.65} onclick={noop} />
		</div>
		<div class="relative h-8 w-24 self-start border border-(--line) px-2 text-(length:--text-sm)/8">
			1 240<CommentAnchor placement="cell" count={1} label="B4" onclick={noop} />
		</div>
	</div>
{:else if kind === "CommentComposer"}
	<div class="w-[360px]">
		<CommentComposer
			{draft}
			busy={look === "busy"}
			placeholder="Comment, @ to mention"
			ondraft={(text) => (draft = text)}
			onsend={noop}
			oncancel={look === "reply" ? noop : undefined}
			onfromfiles={noop}
			onfiles={noop}
			attachments={look === "attachments" ? [{ id: "a1", label: "hero-dark.png", icon: "image" }, { id: "a2", label: "walkthrough.mov", icon: "film", progress: 0.4 }] : []}
		/>
	</div>
{:else if kind === "FilePicker"}
	<div class="h-[560px] w-[600px]"><FilePicker {picker} /></div>
{:else if kind === "FilesBulkBar"}
	<div class="relative h-[360px] w-[720px] rounded-(--r-2) border border-(--line)">
		<BulkBar {bulk} count={3} onaction={(id) => id === "attach" && bulk.chooseItem(["assets/hero.png"])} onclear={noop} />
	</div>
{:else if kind === "UploadProgress"}
	<div class="relative h-[420px] w-[720px]">
		<UploadProgress entries={UPLOADS} progress={uploadProgress(UPLOADS)} active={3} oncancel={noop} onretry={noop} ondismiss={noop} onclear={noop} />
	</div>
{:else if kind === "FilesDrop"}
	<div class="flex h-[320px] w-[640px]">
		<DropTarget label="assets" state={look === "reject" ? "reject" : look === "armed" ? "armed" : "over"} hint={look === "reject" ? "Uploads go into a folder" : "Upload into assets"} hintIcon="upload" hintAt="mid" class="flex-1" />
	</div>
{:else if kind === "RepoInspector"}
	<div class="w-[340px]">
		<RepoInspector entry={REPO} branches={BRANCHES} busy={look === "fetching"} onbranch={noop} onfetch={noop} onreadonly={noop} onfind={noop} onsearch={noop} />
	</div>
{:else if kind === "QuickOpen"}
	<div class="h-[480px] w-[640px]"><QuickOpen {find} inline onopen={noop} /></div>
{:else if kind === "SearchPanel"}
	<div class="h-[620px] w-[760px]"><SearchPanel {search} places={PLACES} onopen={noop} /></div>
{/if}
