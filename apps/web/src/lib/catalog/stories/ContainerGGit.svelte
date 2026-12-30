<script lang="ts">
	type PaperFileNode = { path: string; name: string; depth: number; dir: boolean; open?: boolean; badge?: "A" | "M" | "D" | "C" };
	import {
		Button,
		CommitBox,
		BranchesPanel,
		CommitPicker,
		ProofChecks,
		RepoCard,
		RepoCards,
		NextStepBar,
		ProjectHeader,
		ProjectContextBar,
		DiffLines,
		DiffThread,
		FilePathBar,
		GitActionBar,
		GitOperationDialog,
		Icon,
		ImageViewer,
		TerminalFrame,
		ZoomButtons,
	} from "@yard/shared/ui";
	import { code, codeHtml, commits, diff, numbered } from "./ContainerGData.ts";

	type A = Record<string, any>;
	let p: A = $props();
	const kind = $derived<string>(p.kind ?? "CommitPicker");

	let note = $state("None");
	let collapsed = $state(false);
	let fileOpen = $state(true);
	let fullLoading = $state(false);
	let truncated = $state(true);
	let commitSel = $state("uncommitted");
	let commitMsg = $state("");
	let committing = $state(false);
	let zoom = $state(1);
	let shown = $state(false);
	let treeOpen = $state(true);
	let file = $state("atlas/apps/web/src/assets/AssetGrid.tsx");
	$effect(() => {
		collapsed = !!p.collapsed;
	});
	$effect(() => {
		fileOpen = p.open ?? true;
		truncated = !!p.truncated;
	});
	$effect(() => {
		shown = !!p.open;
	});
	$effect(() => {
		zoom = Number(p.zoom ?? 1);
	});
	$effect(() => {
		commitMsg = p.message ?? "";
	});

	const tree = $derived<PaperFileNode[]>([
		{ path: "spec.md", name: "spec.md", depth: 0, dir: false },
		{ path: "atlas/", name: "atlas/", depth: 0, dir: true, open: treeOpen },
		...(treeOpen
			? ([
					{ path: "atlas/apps/web/src/assets/useAssetSelection.ts", name: "useAssetSelection.ts", depth: 1, dir: false, badge: "A" },
					{ path: "atlas/apps/web/src/assets/AssetGrid.tsx", name: "AssetGrid.tsx", depth: 1, dir: false, badge: "M" },
					{ path: "atlas/apps/web/src/assets/LegacyAssetToolbarWithAVeryLongName.tsx", name: "LegacyAssetToolbarWithAVeryLongName.tsx", depth: 1, dir: false, badge: "D" },
					{ path: "atlas/apps/web/src/users/BulkActionBar.tsx", name: "BulkActionBar.tsx", depth: 1, dir: false },
				] satisfies PaperFileNode[])
			: []),
		{ path: "design-system/", name: "design-system/", depth: 0, dir: true },
		{ path: "design-system/components/Checkbox.tsx", name: "Checkbox.tsx", depth: 1, dir: false },
	]);
	const PR = { number: 823, url: "https://github.com/northport/atlas/pull/823", state: "open" as const };
	const noop = () => {};
	const noteAct = (s: string) => () => (note = s);
</script>

{#if kind === "RepoCards"}
	<div class="w-full max-w-[720px]">
		<RepoCards items={[{ id: "1", name: "atlas-api", additions: 212, deletions: 18, status: { label: "Tests pass", tone: "ok" } }, { id: "2", name: "atlas-sdk", additions: 146, deletions: 9, status: { label: "Tests pass", tone: "ok" } }, { id: "3", name: "atlas", additions: 88, deletions: 31 }]} selected="1" onselect={(id) => (note = `picked ${id}`)} onreorder={(ids) => (note = ids.join())} />
	</div>
{:else if kind === "RepoCard"}
	<div class="w-[220px]"><RepoCard number={1} name="atlas-api" additions={212} deletions={18} order="Deploys first" status={{ label: "Tests pass", tone: "ok" }} /></div>
{:else if kind === "BranchesPanel"}
	<div class="w-full max-w-[720px]">
		<BranchesPanel repo="atlas-api" rows={[{ id: "1", part: 1, branch: "project/resumable-uploads", base: "main", title: "[1/2] Resumable uploads", status: { label: "Ready", tone: "ok" } }, { id: "2", part: 2, branch: "project/resumable-uploads-2", base: "project/resumable-uploads", title: "[2/2] Resumable uploads", status: { label: "Working", tone: "info" } }]} autoRebase={!!p.autoRebase} lastMove={p.lastMove || undefined} ontoggle={(on) => (note = String(on))} onsee={noteAct("see")} />
	</div>
{:else if kind === "ProjectContextBar"}
	<div class="w-full max-w-[1000px]">
		<ProjectContextBar
			chips={[
				{ id: "doc:1", ref: { kind: "doc", id: "1", label: "Main spec" }, label: "Main spec", kind: "doc", removable: true },
				{ id: "prototype:2", ref: { kind: "prototype", id: "2", label: "Bulk bar" }, label: "Bulk bar", kind: "prototype", removable: true },
				{ id: "repo:3", label: "atlas", kind: "main", icon: "book-marked" },
				{ id: "attachment:4", label: "upload-flow.png", kind: "upload", icon: "image", removable: true },
			]}
			dropping={!!p.dropping}
			open={!!p.open}
			onremove={(id) => (note = `remove ${id}`)}
			onadd={() => (note = "add")}
			ontoggle={noteAct("toggle")}
		/>
	</div>
	<span class="text-small text-fg-muted">Last action: {note}</span>
{:else if kind === "ProofChecks"}
	<div class="w-full max-w-[720px]"><ProofChecks checks={[{ id: "a", label: "signin-dialog.spec.ts", state: "passed", note: "Failed before, passes now" }, { id: "b", label: "bun test", state: "failed" }, { id: "c", label: "bun run e2e", state: "running" }]} /></div>
{:else if kind === "ProjectHeader"}
	<div class="w-full max-w-[1000px]">
		<ProjectHeader title="Bulk select for assets" status={p.working ? { label: "Working", tone: "info" } : { label: "Asks a question", tone: "warn" }} people={[{ id: "h", name: "Hannah Berg" }]} chat={p.big ? { open: false, waiting: !p.working, ontoggle: noteAct("chat") } : undefined}>
			{#snippet actions()}<Button variant="secondary" onclick={noteAct("open app")}><Icon name="play" size={16} />Open app</Button>{#if p.working}<NextStepBar header head="Agent working" text="3/6 tasks done, 1 in progress: selection state and shift-range" working actions={[{ id: "stop", label: "Stop", danger: true }]} onaction={(id) => (note = id)} />{/if}{/snippet}
		</ProjectHeader>
	</div>
	<span class="text-small text-fg-muted">Last action: {note}</span>
{:else if kind === "GitActionBar"}
	<div class="w-full max-w-[860px] overflow-hidden rounded-panel border border-line">
		{#if p.bar === "merge"}
			<GitActionBar base={p.base} ahead={Number(p.ahead)} behind={Number(p.behind)} changed={Number(p.changed)} pr={{ ...PR, mergeable: "mergeable" }} primary={{ label: "Merge" }} onprimary={noteAct("merge")} onfetch={noteAct("fetch")} onpull={noteAct("pull")} onupdate={noteAct("update")} />
		{:else if p.bar === "commit"}
			<GitActionBar base={p.base} ahead={Number(p.ahead)} behind={Number(p.behind)} changed={Number(p.changed)} upstreamBehind={1} primary={{ label: "Commit" }} onprimary={noteAct("commit")} onfetch={noteAct("fetch")} onpull={noteAct("pull")} onupdate={noteAct("update")} onpush={noteAct("push")} />
		{:else if p.bar === "conflicting"}
			<GitActionBar base={p.base} ahead={Number(p.ahead)} behind={Number(p.behind)} changed={Number(p.changed)} pr={{ ...PR, mergeable: "conflicting" }} primary={{ label: "Resolve conflicts" }} onprimary={noteAct("resolve")} onfetch={noteAct("fetch")} onupdate={noteAct("update")} />
		{:else if p.bar === "checking"}
			<GitActionBar base={p.base} ahead={Number(p.ahead)} behind={Number(p.behind)} changed={Number(p.changed)} pr={{ ...PR, mergeable: "unknown" }} primary={{ label: "Checking…", disabled: true }} onfetch={noteAct("fetch")} />
		{:else if p.bar === "resolving"}
			<GitActionBar base={p.base} ahead={Number(p.ahead)} behind={Number(p.behind)} changed={Number(p.changed)} status="Resolving conflicts…" busy="primary" primary={{ label: "Resolve conflicts" }} onfetch={noteAct("fetch")} onupdate={noteAct("update")} />
		{:else if p.bar === "operation"}
			<GitActionBar base={p.base} ahead={Number(p.ahead)} behind={Number(p.behind)} changed={Number(p.changed)} status="A merge is half done, 2 in conflict" statusTone="amber" primary={{ label: "Finish or abort the merge…" }} onprimary={noteAct("finish")} onfetch={noteAct("fetch")} />
		{:else if p.bar === "fetching"}
			<GitActionBar base={p.base} ahead={Number(p.ahead)} behind={Number(p.behind)} changed={Number(p.changed)} busy="fetch" onfetch={noop} />
		{:else if p.bar === "push"}
			<GitActionBar base={p.base} ahead={Number(p.ahead)} behind={Number(p.behind)} changed={Number(p.changed)} unpushed={Number(p.ahead)} onfetch={noteAct("fetch")} onupdate={noteAct("update")} onpush={noteAct("push")} />
		{:else}
			<GitActionBar base={p.base} ahead={Number(p.ahead)} behind={Number(p.behind)} changed={Number(p.changed)} readonly />
		{/if}
	</div>
	<span class="text-small text-fg-muted">Last action: {note}</span>
{:else if kind === "GitOperationDialog"}
	<Button variant="secondary" size="sm" onclick={() => (shown = true)}>Open the dialog</Button>
	<span class="text-small text-fg-muted">Last action: {note}</span>
	{#if shown}
		<GitOperationDialog
			repo={p.repo}
			operation={p.operation}
			files={["apps/web/src/assets/AssetGrid.tsx", "bun.lock"]}
			onresolve={() => {
				note = "resolve with the agent";
				shown = false;
			}}
			onmanual={p.operation === "merge"
				? () => {
						note = "resolve manually";
						shown = false;
					}
				: undefined}
			onabort={() => {
				note = `abort the ${p.operation}`;
				shown = false;
			}}
			onclose={() => (shown = false)}
		/>
	{/if}
{:else if kind === "DiffThread"}
	{@const said = [
		{ id: "c1", author: "Alex Kim", when: "9:52", text: "Shift-click should select a range from the last one, like Finder.", replies: [], attachments: [], state: "open" as const },
		...(p.state === "open" || p.state === "answering" ? [] : [{ id: "c2", author: "Sam Lee", when: "9:58", text: "Agreed, with Cmd-click to add one.", replies: [], attachments: [], state: "open" as const }]),
	]}
	<div class="w-full max-w-[720px] overflow-hidden rounded-panel border border-line">
		<DiffLines lines={numbered} numbers oncomment={(i) => (note = `comment on row ${i}`)} onrevert={(i) => (note = `revert the hunk at row ${i}`)}>
			{#snippet below(i)}
				{#if i === 2 && p.state !== "outdated"}
					<DiffThread
						title={p.state === "new" ? "Comment on line 13" : "Alex Kim on line 13"}
						comments={p.state === "new" ? [] : said}
						resolved={p.state === "resolved"}
						canWrite={!!p.canWrite}
						agent="Claude Code"
						onsend={() => (note = "sent to Claude Code")}
						onresolve={(r) => (note = r ? "resolved" : "reopened")}
						replying={p.state === "answering"}
						onreplying={(open) => (note = open ? "answer" : "cancel")}
						draft={commitMsg}
						ondraft={(text) => (commitMsg = text)}
						onreply={() => (note = "sent the comment")}
					/>
				{/if}
			{/snippet}
		</DiffLines>
		{#if p.state === "outdated"}
			<div class="flex flex-col border-t border-line pt-2">
				<span class="px-3 text-small text-fg-muted">1 comment on lines no longer in this diff</span>
				<DiffThread title="Alex Kim on line 13" comments={said} outdated quote="  const selection = useAssetSelection(sorted)" canWrite={!!p.canWrite} agent="Claude Code" onsend={() => (note = "sent")} onresolve={() => (note = "resolved")} draft="" ondraft={() => {}} onreply={() => {}} />
			</div>
		{/if}
	</div>
	<p class="m-0 mt-2 text-small text-fg-muted">Last: {note}</p>
{:else if kind === "DiffLines"}
	<div class="w-full max-w-[720px]">
		<DiffLines lines={p.numbers ? numbered : diff} numbers={!!p.numbers} maxHeight={p.maxHeight ? Number(p.maxHeight) : undefined} />
	</div>
{:else if kind === "CommitPicker"}
	<div class="w-[280px] rounded-panel bg-surface p-[6px]">
		{#if p.empty}
			<CommitPicker commits={[]} selected="all" dirtyCount={0} onselect={noop} />
		{:else}
			<CommitPicker {commits} selected={commitSel} dirtyCount={Number(p.dirtyCount)} onselect={(v) => (commitSel = v)} />
		{/if}
	</div>
{:else if kind === "CommitBox"}
	<div class="w-[280px]">
		<CommitBox
			message={commitMsg}
			busy={!!p.busy || committing}
			disabled={!!p.disabled}
			placeholder={p.disabled ? "No changes to commit" : undefined}
			oninput={(v) => (commitMsg = v)}
			oncommit={() => {
				committing = true;
				setTimeout(() => {
					committing = false;
					commitMsg = "";
				}, 900);
			}}
		/>
	</div>
{:else if kind === "ImageViewer"}
	<div class="flex h-[300px] w-full overflow-hidden rounded-panel border border-line">
		<ImageViewer name={p.name} src={p.src || undefined} {zoom} />
	</div>
{:else if kind === "ZoomButtons"}
	<div class="flex items-center gap-3">
		<ZoomButtons {zoom} onzoomin={() => (zoom = Math.min(3, zoom + 0.25))} onzoomout={() => (zoom = Math.max(0.5, zoom - 0.25))} />
		<span class="text-small text-fg-muted">{Math.round(zoom * 100)}%</span>
	</div>
{:else if kind === "FilePathBar"}
	<div class="w-full max-w-[720px]">
		<FilePathBar path={p.path} note={p.note || undefined} dirty={!!p.dirty}>
			{#snippet actions()}
				{#if p.save}
					<button type="button" class="rounded-control border-none bg-accent-hover px-[10px] py-[3px] font-sans text-small font-semibold text-accent-contrast" onclick={noteAct("save")}>Save</button>
				{/if}
			{/snippet}
		</FilePathBar>
	</div>
{:else if kind === "TerminalFrame"}
	<div class="flex h-[160px] w-full max-w-[520px] overflow-hidden rounded-panel border border-line">
		<TerminalFrame message={p.message || undefined} notice={p.notice || undefined} direct={!!p.direct} onreconnect={p.message === "Computer offline" ? noteAct("reconnect") : undefined}>
			{#if !p.message}
				<div class="whitespace-pre-wrap text-fg-muted">~/bulk-select $ git status</div>
				<div class="whitespace-pre-wrap">On branch ctr/bulk-select</div>
				<div class="whitespace-pre-wrap">nothing to commit, working tree clean</div>
				<div><span class="text-accent-text">~/bulk-select $</span></div>
			{/if}
		</TerminalFrame>
	</div>
{/if}
