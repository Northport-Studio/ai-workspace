<script lang="ts">
	import {
		Button,
		CodeView,
		CommitBox,
		CommitList,
		DiffFileCard,
		DiffLines,
		FilePathBar,
		GitActionBar,
		GitCard,
		GitOperationDialog,
		ImageViewer,
		PaperFileTree,
		TerminalFrame,
		ZoomButtons,
		type PaperFileNode,
	} from "@yard/shared/ui";
	import { code, codeHtml, commits, diff, gitCommits, numbered } from "./ContainerGData.ts";

	type A = Record<string, any>;
	let p: A = $props();
	const kind = $derived<string>(p.kind ?? "GitCard");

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

{#if kind === "GitCard"}
	<div class="w-full max-w-[720px]">
		{#if p.card === "pr"}
			<GitCard repo="northport/atlas" branch="ctr/bulk-select" additions={212} deletions={38} actionLabel="Open PR" actionDisabled commits={gitCommits} pr={PR} onaction={noop} />
		{:else if p.card === "readonly"}
			<GitCard repo="northport/design-system" branch="main, read-only" additions={0} deletions={0} readonly actionLabel="Read-only" commits={[]} onaction={noop} />
		{:else if p.card === "plain"}
			<GitCard repo="northport/atlas" branch="ctr/bulk-select" additions={84} deletions={12} actionLabel="Commit" onaction={noteAct("commit")}>
				<DiffLines lines={diff} />
			</GitCard>
		{:else if p.card === "collapsible"}
			<GitCard repo="northport/atlas" branch="ctr/bulk-select" additions={84} deletions={12} actionLabel="Commit" onaction={noteAct("commit")} {collapsed} oncollapse={() => (collapsed = !collapsed)} summary="3 changed files, 2 commits">
				<DiffLines lines={diff} />
			</GitCard>
		{:else}
			<GitCard repo="northport/atlas" branch="ctr/bulk-select" additions={84} deletions={12} actionLabel="Push branch" secondaryLabel="Pull" commits={gitCommits} onaction={noteAct("push branch")} onsecondary={noteAct("pull")} oncommit={(sha) => (note = `commit ${sha}`)}>
				<DiffLines lines={diff} />
			</GitCard>
		{/if}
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
			onabort={() => {
				note = `abort the ${p.operation}`;
				shown = false;
			}}
			onclose={() => (shown = false)}
		/>
	{/if}
{:else if kind === "DiffLines"}
	<div class="w-full max-w-[720px]">
		<DiffLines lines={p.numbers ? numbered : diff} numbers={!!p.numbers} maxHeight={p.maxHeight ? Number(p.maxHeight) : undefined} />
	</div>
{:else if kind === "DiffFileCard"}
	<div class="w-full max-w-[720px]">
		<DiffFileCard
			path={p.path}
			status={p.status}
			additions={Number(p.additions)}
			deletions={Number(p.deletions)}
			open={fileOpen}
			truncated={p.status === "M" && truncated}
			loading={!!p.loading || fullLoading}
			ontoggle={() => (fileOpen = !fileOpen)}
			ondiscard={noteAct("discard file")}
			onloadfull={() => {
				fullLoading = true;
				setTimeout(() => {
					fullLoading = false;
					truncated = false;
				}, 900);
			}}
		>
			<DiffLines lines={numbered} numbers />
		</DiffFileCard>
	</div>
{:else if kind === "CommitList"}
	<div class="w-[280px] rounded-panel bg-surface p-[6px]">
		{#if p.empty}
			<CommitList commits={[]} selected="all" dirtyCount={0} onselect={noop} />
		{:else}
			<CommitList {commits} selected={commitSel} dirtyCount={Number(p.dirtyCount)} onselect={(v) => (commitSel = v)} />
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
{:else if kind === "CodeView"}
	<div class="flex max-h-[220px] w-full max-w-[640px] rounded-panel border border-line bg-surface">
		{#if p.highlighted}<CodeView html={codeHtml} numbers={!!p.numbers} />{:else}<CodeView text={code} numbers={!!p.numbers} />{/if}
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
{:else if kind === "PaperFileTree"}
	<div class="flex h-[240px] w-full overflow-hidden rounded-panel border border-line bg-surface">
		<PaperFileTree nodes={tree} selected={file} onselect={(path) => (file = path)} ontoggle={(path) => path === "atlas/" && (treeOpen = !treeOpen)} />
		<div class="flex min-w-0 flex-1 flex-col">
			<FilePathBar path="~/bulk-select/{file}" note={file === "spec.md" ? "Edits sync to the spec view" : "Worktree file, saved on edit"} />
		</div>
	</div>
{:else if kind === "TerminalFrame"}
	<div class="flex h-[160px] w-full max-w-[520px] overflow-hidden rounded-panel border border-line">
		<TerminalFrame message={p.message || undefined} notice={p.notice || undefined} direct={!!p.direct} onreconnect={p.message === "Runner offline" ? noteAct("reconnect") : undefined}>
			{#if !p.message}
				<div class="whitespace-pre-wrap text-fg-muted">~/bulk-select $ git status</div>
				<div class="whitespace-pre-wrap">On branch ctr/bulk-select</div>
				<div class="whitespace-pre-wrap">nothing to commit, working tree clean</div>
				<div><span class="text-accent-text">~/bulk-select $</span></div>
			{/if}
		</TerminalFrame>
	</div>
{/if}
