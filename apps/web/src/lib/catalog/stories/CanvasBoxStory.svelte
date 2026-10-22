<script lang="ts">
	import { AttachmentChips, BlockActionBar, BlockFrame, BlockTile, CommentBadge, CommentComposer, CommentList, CommentThread, ZoomImage, type CommentAttachmentChip, type CommentItem, ContainerBox, ContextBox, LinkBlock, RepoBlock, type BlockTileItem } from "@yard/shared/ui";
	import { atlasProjects, blockActions, contextItems, contextKinds, linkActions, linked, projectActions } from "./CanvasData.ts";

	let { kind = "RepoBlock", ...a }: { kind?: string; [key: string]: any } = $props();
	const none = () => {};
	let draft = $state("");
	let groupName = $state("");
	let renaming = $state(false);
	$effect(() => {
		groupName = a.title;
		renaming = !!a.renaming;
	});

	const tiles: Record<string, BlockTileItem> = Object.fromEntries(contextKinds.map((k) => [k.kind === "note" && k.id === "ci2" ? "note" : k.kind === "image" && k.id === "ci3" ? "image" : k.kind, k as BlockTileItem]));
	const tile = $derived<BlockTileItem>({ ...(tiles[a.tile] ?? tiles.note!), linked: a.linkedTile || undefined, lifted: a.lifted || undefined });
	const actionSets = $derived<Record<string, any>>({
		icons: blockActions,
		"with menu": linkActions(false),
		"menu open": linkActions(true),
		"project file": projectActions,
		"one text action": [{ id: "chat", label: "Open chat" }],
	});
	const fileRows = [
		{ path: "apps", name: "apps", dir: true, highlighted: true },
		{ path: "docs", name: "docs", dir: true },
		{ path: "packages", name: "packages", dir: true },
		{ path: ".gitignore", name: ".gitignore", dir: false },
		{ path: "README.md", name: "README.md", dir: false, highlighted: true },
		{ path: "package.json", name: "package.json", dir: false },
	];
	const statuses: Record<string, any> = {
		creating: { status: "creating", agentState: "running", agentText: "agent writing spec", specLine: "Writing spec.md…" },
		draft: { status: "draft", agentState: "idle", specLine: "spec.md, 0/3 criteria" },
		working: { status: "ready", agentState: "running", agentText: "Agent: selection state and shift-range", additions: 52, deletions: 7, specLine: "spec.md, 1/3 criteria" },
		"needs input": { status: "ready", agentState: "awaiting_input", agentText: "Agent: waiting for an answer", additions: 18, deletions: 2, specLine: "spec.md, 1/4 criteria" },
		"background run failing": { status: "ready", agentState: "background", agentText: "e2e: 42 of 118, 2 failed, 6 min", agentFailing: true, additions: 96, deletions: 7, specLine: "spec.md, 5/5 criteria" },
		error: { status: "ready", agentState: "error", additions: 31, deletions: 4, specLine: "spec.md, 1/5 criteria" },
		stopped: { status: "ready", agentState: "idle", additions: 12, deletions: 3, specLine: "spec.md, 2/6 criteria" },
		"setup failed": { status: "creating", direct: true, agentState: "error", specLine: "no spec" },
		done: { status: "done", agentState: "idle", additions: 24, deletions: 9, specLine: "spec.md, 3/3 criteria" },
	};
	const PICTURE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="900" viewBox="0 0 360 225"><rect width="360" height="225" fill="gray" fill-opacity="0.08"/><rect width="360" height="24" fill="gray" fill-opacity="0.2"/><rect x="12" y="40" width="60" height="150" rx="3" fill="gray" fill-opacity="0.2"/><rect x="90" y="40" width="250" height="70" rx="3" fill="gray" fill-opacity="0.3"/><rect x="90" y="120" width="120" height="70" rx="3" fill="gray" fill-opacity="0.2"/><rect x="220" y="120" width="120" height="70" rx="3" fill="gray" fill-opacity="0.2"/></svg>')}`;
	let composerText = $state("");
	$effect(() => {
		composerText = a.text ?? "";
	});
	const PEOPLE = [
		{ id: "u1", label: "Hannah Lee", handle: "Hannah" },
		{ id: "u2", label: "Sam Ortiz", handle: "Sam" },
	];
	function chipsFor(state: string): CommentAttachmentChip[] {
		if (state === "uploading") return [{ id: "a1", label: "header-sketch.png", icon: "paperclip", progress: 0.42 }];
		if (state === "failed") return [{ id: "a2", label: "export.csv", icon: "paperclip", error: "Upload stopped" }];
		if (state === "attached") return [{ id: "a3", label: "header-sketch.png", icon: "paperclip", href: "#" }, { id: "a4", label: "Launch plan", icon: "file-text", href: "#" }];
		return [];
	}
	const item = (c: Partial<CommentItem> & Pick<CommentItem, "id" | "author" | "when" | "text">): CommentItem => ({ state: "open", replies: [], attachments: [], ...c });
	const PINNED: CommentItem[] = [
		item({ id: "p1", pin: 1, author: "Henrik", when: "10 min ago", text: "Docs read better pinned at the top of the side nav.", replies: [item({ id: "p1r", author: "Agent", when: "9 min ago", text: "moving Docs to a pinned row when you refine.", agent: true })] }),
		item({ id: "p2", pin: 2, author: "Alex", when: "6 min ago", text: "The doc header still has too much in it.", state: "sent", attachments: chipsFor("attached") }),
	];
	const REVIEWED: CommentItem[] = [
		item({ id: "r1", author: "Alex", when: "today 10:12", text: "Say how many assets, not “these items”.", editable: true, removable: true }),
		item({ id: "r2", author: "Sam", when: "today 09:40", text: "Keep Cancel on the left.", state: "sent" }),
		item({ id: "r3", author: "Hannah", when: "yesterday 16:40", text: "The button should say Delete, not Remove.", state: "used" }),
	];
	const comments = [
		{ id: "c1", author: "Alex Kim", when: "12m ago", text: "@hannah can you check the numbers in this table?", state: "open" as const, replies: [], attachments: [], removable: true },
		{ id: "c2", author: "Hannah Lee", when: "3m ago", text: "Checked: the March row was double counted. Fixed in the note.", state: "open" as const, replies: [], attachments: [], edited: true },
	];
</script>

{#if kind === "RepoBlock"}
	{@const s = a.state}
	<div class="self-start" style="width:{a.width}px;height:{a.tall ? 360 : 'auto'}{a.tall ? 'px' : ''}">
		{#if s === "clone failed"}
			<RepoBlock name={a.name} branch={a.branch} error="Clone failed: the GitHub app has no access to this repository" errorDetail="12m ago, checked just now" onmenu={none} onexplore={none} />
		{:else if s === "runner offline"}
			<RepoBlock name={a.name} branch={a.branch} error="The runner is offline." errorDetail="since 2m ago" onmenu={none} onexplore={none} />
		{:else if s === "cloning"}
			<RepoBlock name={a.name} branch={a.branch} syncing rows={[]} rowsNote="The files show once the clone is done." onnewproject={none} onmenu={none} onexplore={none} />
		{:else if s === "fetching"}
			<RepoBlock name={a.name} branch={a.branch} syncing syncLabel="fetching…" onmenu={none} onexplore={none} />
		{:else if s === "checking out"}
			<RepoBlock name={a.name} branch={a.branch} defaultBranch="main" switching="release/2.5" onnewproject={none} onmenu={none} onexplore={none} />
		{:else if s === "read-only"}
			<RepoBlock name={a.name} branch={a.branch} defaultBranch="main" locked onnewproject={none} onmenu={none} onexplore={none} />
		{:else if s === "project canvas"}
			<RepoBlock name={a.name} branch={a.branch} head="5d1e2aa" note="worktree in this project" onexplore={none} />
		{:else if s === "counts unknown"}
			<RepoBlock name={a.name} branch={a.branch} defaultBranch="main" head="a1b2c3d" onpulls={none} onbranches={none} onnewproject={none} onmenu={none} onexplore={none} />
		{:else}
			<RepoBlock
				name={a.name}
				branch={a.branch}
				defaultBranch="main"
				head="f0c8ba4"
				synced="fetched 2m ago"
				pulls={2}
				onpulls={none}
				branchCount={14}
				onbranches={none}
				onnewproject={none}
				onmenu={none}
				menuOpen={a.menuOpen}
				projects={a.projects ? atlasProjects : []}
				onproject={none}
				rows={a.tall ? fileRows : undefined}
				onexplore={none}
			/>
		{/if}
	</div>
{:else if kind === "BlockTile"}
	<div class="w-[160px] self-start">
		<BlockTile item={tile} grab={a.grab} onclick={a.button ? none : undefined} />
	</div>
{:else if kind === "ContextBox"}
	<div class="self-start" style="width:{a.width}px;height:{a.height}px">
		<ContextBox
			title={groupName}
			items={a.content === "empty" ? [] : a.content === "every kind" ? contextKinds : contextItems}
			draggable={a.content === "every kind"}
			dropActive={a.dropActive}
			renaming={renaming}
			onitemclick={none}
			onrenamestart={() => (renaming = true)}
			onrename={(title) => {
				renaming = false;
				if (title?.trim()) groupName = title.trim();
			}}
		/>
	</div>
{:else if kind === "ContainerBox"}
	<div class="h-[230px] w-[440px] self-start">
		<ContainerBox
			title={a.title}
			status={statuses[a.state]?.status ?? "ready"}
			agentState={statuses[a.state]?.agentState ?? "idle"}
			agentText={statuses[a.state]?.agentText}
			agentFailing={statuses[a.state]?.agentFailing}
			direct={statuses[a.state]?.direct}
			additions={statuses[a.state]?.additions ?? 0}
			deletions={statuses[a.state]?.deletions ?? 0}
			worktrees={a.worktrees}
			linked={a.linkedBlocks ? linked : []}
			specLine={statuses[a.state]?.specLine}
			selected={a.selected}
		/>
	</div>
{:else if kind === "BlockFrame"}
	<div class="relative h-[300px] w-[560px] self-start">
		<BlockFrame
			id="fr"
			x={40}
			y={a.selected || a.pinned ? 56 : 24}
			width={a.width}
			height={a.fixedHeight ? 130 : undefined}
			selected={a.selected}
			dragging={a.dragging}
			dimmed={a.dimmed}
			dropTarget={a.dropTarget}
			pinned={a.pinned}
			resizable={a.resizable}
			badge={a.badge || undefined}
			badgeTone={a.badge ? a.badgeTone : undefined}
			badgeLabel={a.badge || undefined}
			onbadge={a.badge ? none : undefined}
			owner={a.owner ? { name: a.owner, color: "var(--text)" } : undefined}
			onresizestart={none}
		>
			{#snippet toolbar()}
				{#if a.selected}<BlockActionBar actions={blockActions} onaction={none} />{/if}
			{/snippet}
			<LinkBlock title={a.title} url="figma.com/file/AL3" />
		</BlockFrame>
	</div>
{:else if kind === "BlockActionBar"}
	<div class="min-h-[200px] self-start">
		<BlockActionBar actions={actionSets[a.set] ?? blockActions} moreOpen={a.set === "menu open"} onaction={none} />
	</div>
{:else if kind === "CommentBadge"}
	<CommentBadge count={a.count} onclick={none} />
{:else if kind === "CommentThread"}
	<div class="flex max-w-[360px] flex-col gap-[16px] rounded-panel border border-line bg-surface p-[12px]">
		{#if a.state === "resolved"}
			<CommentThread quote="Ship the bulk select on Friday" resolved resolvedBy="Alex Kim" comments={[{ id: "c3", author: "Sam Ortiz", when: "2d ago", text: "Is Friday still right after the review?", state: "open" as const, replies: [], attachments: [] }]} canWrite draft="" ondraft={none} onreply={none} onresolve={none} />
		{:else if a.state === "viewer"}
			<CommentThread comments={[{ id: "c4", author: "Hannah Lee", when: "1h ago", text: "Viewers read threads but do not answer.", state: "open" as const, replies: [], attachments: [] }]} draft="" ondraft={none} onreply={none} />
		{:else}
			<CommentThread {comments} canWrite draft={draft} ondraft={(v) => (draft = v)} onreply={() => (draft = "")} onresolve={none} ondelete={none} />
		{/if}
	</div>
{:else if kind === "CommentComposer"}
	<div class="flex w-[340px] flex-col gap-[16px] rounded-panel border border-line bg-surface p-[12px]">
		<CommentComposer
			variant={a.variant}
			value={composerText}
			placeholder={a.variant === "inline" ? "Reply, or comment on A · Page" : "Comment… (@name to tell someone)"}
			enterSends={a.variant === "inline"}
			attachments={chipsFor(a.attachments)}
			mentions={PEOPLE}
			oninput={(v) => (composerText = v)}
			onsend={() => (composerText = "")}
			oncancel={() => (composerText = "")}
			onfiles={none}
			onremoveattachment={none}
			onretryattachment={none}
		/>
	</div>
{:else if kind === "CommentList"}
	<div class="flex w-[340px] flex-col gap-[16px] rounded-panel border border-line bg-surface p-[12px]">
		<CommentList variant={a.variant} comments={a.variant === "pins" ? PINNED : a.variant === "review" ? REVIEWED : comments} onreply={a.variant === "pins" ? none : undefined} ondelete={none} onedit={none} />
	</div>
{:else if kind === "AttachmentChips"}
	<div class="w-[340px] rounded-panel border border-line bg-surface p-[12px]">
		<AttachmentChips items={a.state === "draft" ? [...chipsFor("uploading"), ...chipsFor("failed")] : chipsFor("attached")} onremove={a.state === "draft" ? none : undefined} onretry={none} />
	</div>
{:else if kind === "ZoomImage"}
	<div class="w-[560px] max-w-full">
		<ZoomImage src={PICTURE} alt="A mocked page" canvas={a.canvas} frame="w-full" controls="start" />
	</div>
{/if}
