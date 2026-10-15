<script lang="ts">
	import {
		ChatLogBlock,
		FileAttachmentBlock,
		FileBlock,
		FilePreview,
		FilePreviewBlock,
		ImageBlock,
		JsonTree,
		LinkBlock,
		NoteAttachment,
		NoteBlock,
		ReferenceCard,
		SetupBlock,
		TreeBlock,
		ViewSwitch,
		WebFrame,
		type FilePreviewText,
		type FileView,
		type NotePreviewLine,
		type TreeBlockNode,
	} from "@yard/shared/ui";
	import { SHEET, bulkBar, bulkBarHtml, brokenImage, codePreview, htmlPreview, longPreview, mdPreview, notePreview, packageJson, packageJsonHtml, previewImage, readmeRaw, richPreview, sketch, textPreview } from "./CanvasData.ts";

	let { kind = "NoteBlock", ...a }: { kind?: string; [key: string]: any } = $props();

	const none = () => {};
	let view = $state<FileView>("preview");
	$effect(() => {
		view = a.view === "raw" ? "raw" : "preview";
	});
	let newRepo = $state("");
	let tree = $state<TreeBlockNode[]>([
		{ id: "t1", title: "Design", children: [{ id: "t11", title: "Tokens", linked: true, linkLabel: "canvas/tokens.md", children: [] }, { id: "t12", title: "Components", children: [{ id: "t121", title: "Buttons", children: [] }] }] },
		{ id: "t2", title: "Build", collapsed: true, children: [{ id: "t21", title: "API", children: [] }, { id: "t22", title: "Web", children: [] }] },
		{ id: "t3", title: "Ship", linked: true, linkLabel: "Launch checklist", children: [{ id: "t31", title: "Docs", children: [] }] },
	]);
	const fold = (nodes: TreeBlockNode[], id: string): TreeBlockNode[] => nodes.map((n) => (n.id === id ? { ...n, collapsed: !n.collapsed } : { ...n, children: fold(n.children, id) }));

	const previews: Record<string, NotePreviewLine[]> = { short: notePreview, long: longPreview, rich: richPreview, empty: [] };
	const textStates = $derived<Record<string, FilePreviewText>>({
		ready: a.fileKind === "markdown" ? mdPreview : a.fileKind === "code" ? (a.name?.endsWith(".html") ? htmlPreview : codePreview) : textPreview,
		loading: { status: "loading", text: "", truncated: false },
		error: { status: "error", text: "", truncated: false, error: "runner_offline" },
	});
	const lines: Record<string, { text: string; tone: "user" | "muted" | "accent" | "green" }[]> = {
		several: [
			{ text: "› Use the floating bar from the sketch", tone: "user" },
			{ text: "Working in this container. Local edits stay here unless you sync them.", tone: "muted" },
			{ text: "09:14 Bulk select: plan tasks across worktrees", tone: "accent" },
		],
		done: [{ text: "09:12 ✓ Billing banner copy done", tone: "green" }],
		none: [],
	};
	const option = { id: "northport/api", label: "northport/api", description: "Mount read-only from GitHub" };
	const setupOptions = [{ id: "northport/mobile-app", label: "northport/mobile-app", description: "Mount read-only from GitHub" }, option];
	const jsonValue = $derived(a.source === "long array" ? { assets: Array.from({ length: 240 }, (_, i) => ({ id: i + 1, name: `asset-${i + 1}.png`, archived: i % 7 === 0, folder: null })) } : packageJson);
</script>

{#if kind === "NoteBlock"}
	<div class="self-start" style="width:{a.width}px">
		{#if a.content === "rich text"}
			<NoteBlock author={a.author} time={a.time || undefined}>
				<h2>Undo rules</h2>
				<p>Destructive actions offer <strong>Undo</strong> for 8 seconds.</p>
				<ul>
					<li>Delete moves to Trash</li>
					<li>Move keeps the selection</li>
				</ul>
			</NoteBlock>
		{:else}
			<NoteBlock
				author={a.author}
				time={a.time || undefined}
				preview={previews[a.content] ?? notePreview}
				placeholders={a.content === "empty" && a.placeholders ? { title: "Title", body: "Write something…" } : null}
				maxLines={a.maxLines || undefined}
			/>
		{/if}
	</div>
{:else if kind === "NoteAttachment"}
	<div class="flex flex-col self-start {a.compact ? 'gap-[5px]' : 'gap-[8px]'}" style="width:{a.width}px">
		<NoteAttachment kind={a.attachment} title={a.title} meta={a.meta || undefined} compact={a.compact} src={a.attachment === "image" && a.loaded ? SHEET : undefined} />
	</div>
{:else if kind === "ReferenceCard"}
	<div class="flex flex-col self-start {a.compact ? 'gap-[5px]' : 'gap-[8px]'}" style="width:{a.width}px">
		{#if a.inline}
			<p class="m-0 text-small text-fg">Reuse the bar from <ReferenceCard inline kind={a.refKind} title={a.title} meta={a.meta || undefined} missing={a.missing} onopen={none} />, as drawn in the sketch.</p>
		{:else}
			<ReferenceCard kind={a.refKind} title={a.title} label={a.label || undefined} meta={a.meta || undefined} missing={a.missing} compact={a.compact} src={a.refKind === "image" && a.loaded ? SHEET : a.refKind === "image" && a.brokenImage ? "data:image/png;base64,AAAA" : undefined} onopen={a.missing ? undefined : none} />
		{/if}
	</div>
{:else if kind === "ImageBlock"}
	<div class="self-start" style="width:{a.width}px;{a.fill ? 'height:220px' : ''}">
		<ImageBlock name={a.name} src={a.state === "loaded" ? sketch : undefined} uploading={a.state === "uploading"} progress={a.state === "uploading" ? a.progress : undefined} height={a.height || undefined} fill={a.fill} />
	</div>
{:else if kind === "LinkBlock"}
	<div class="self-start" style="width:{a.width}px;height:{a.height}px">
		<LinkBlock
			view={a.view === "web" ? "web" : undefined}
			title={a.title}
			url={a.url}
			site={a.site || undefined}
			description={a.description || undefined}
			image={a.cover === "loads" ? previewImage : a.cover === "broken" ? brokenImage : undefined}
			favicon={a.favicon ? "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14'%3E%3Crect width='14' height='14' rx='3' fill='%239d7cff'/%3E%3C/svg%3E" : undefined}
			src={a.view === "web" && !a.notice ? "/favicon.svg" : undefined}
			notice={a.view === "web" && a.notice ? "This site does not allow being shown inside other pages." : undefined}
			loading={a.loading}
			onopen={a.view === "web" ? none : undefined}
		/>
	</div>
{:else if kind === "WebFrame"}
	<div class="h-[180px] self-start overflow-hidden rounded-panel border border-line" style="width:{a.width}px">
		<WebFrame src={a.refused ? undefined : "/favicon.svg"} title={a.title} interactive={a.interactive} notice={a.refused ? "This site does not allow being shown inside other pages." : undefined} onopen={a.refused ? none : undefined} />
	</div>
{:else if kind === "FilePreviewBlock"}
	<div class="w-[240px] self-start">
		<FilePreviewBlock
			name={a.name}
			size={a.size}
			type={a.type}
			kind={a.fileKind}
			offline={a.state === "error"}
			src={a.fileKind === "image" ? sketch : undefined}
			text={a.fileKind === "image" || a.fileKind === "audio" || a.fileKind === "other" ? undefined : textStates[a.state]}
		/>
	</div>
{:else if kind === "FilePreview"}
	<div class="flex h-[260px] flex-col self-start overflow-hidden rounded-panel border border-line" style="width:{a.width}px">
		<FilePreview kind={a.fileKind} name={a.name} mode="full" text={a.fileKind === "pdf" ? undefined : a.fileKind === "markdown" ? mdPreview : { ...codePreview, truncated: a.truncated }} />
	</div>
{:else if kind === "FileAttachmentBlock"}
	<div class="w-[230px] self-start">
		<FileAttachmentBlock name={a.name} size={a.size} type={a.type} path={a.path || undefined} uploading={a.uploading} progress={a.uploading ? a.progress : undefined} />
	</div>
{:else if kind === "FileBlock"}
	<div class="self-start" style="width:{a.width}px;{a.fill ? 'height:300px' : ''}">
		{#if a.content === "markdown"}
			<FileBlock path="docs/brief.md" repo={a.repo} lines={readmeRaw} preview={{ kind: "markdown", html: mdPreview.html ?? "" }} {view} onview={(v) => (view = v)} fill={a.fill} />
		{:else if a.content === "json"}
			<FileBlock path="package.json" repo={a.repo} html={packageJsonHtml} preview={{ kind: "json", value: packageJson }} {view} onview={(v) => (view = v)} fill={a.fill} />
		{:else if a.content === "highlighted"}
			<FileBlock path={a.path} repo={a.repo} html={bulkBarHtml.join("\n")} range={a.range || undefined} fill={a.fill} />
		{:else}
			<FileBlock path={a.path} repo={a.repo} lines={bulkBar} range={a.range || undefined} fill={a.fill} />
		{/if}
	</div>
{:else if kind === "ViewSwitch"}
	<ViewSwitch {view} onchange={(v) => (view = v)} />
{:else if kind === "JsonTree"}
	<div class="flex h-[260px] w-[300px] self-start overflow-hidden rounded-panel border border-line bg-surface">
		{#key `${a.source}-${a.depth}`}
			<JsonTree value={jsonValue} depth={a.depth || undefined} class="flex-1" />
		{/key}
	</div>
{:else if kind === "ChatLogBlock"}
	<div class="self-start" style="width:{a.width}px;height:{a.height}px">
		<ChatLogBlock title={a.title} count={a.count} wrap={a.wrap} lines={lines[a.log] ?? lines.several!} />
	</div>
{:else if kind === "TreeBlock"}
	<div class="self-start" style="width:320px;height:{a.depth ? 160 : 260}px">
		<TreeBlock title={a.title} nodes={a.empty ? [] : tree} depth={a.depth || undefined} ontoggle={(id) => (tree = fold(tree, id))} onopen={none} />
	</div>
{:else if kind === "SetupBlock"}
	<div class="w-[300px] self-start">
		<SetupBlock
			title={a.title}
			options={a.state === "loading" || a.state === "empty" ? [] : a.state === "options" ? setupOptions : [option]}
			loading={a.state === "loading"}
			emptyText={a.state === "empty" ? "Every repository the GitHub app can see is already on the canvas." : undefined}
			busy={a.state === "busy"}
			busyText={a.state === "busy" ? "Adding the repository…" : undefined}
			error={a.state === "error" ? "northport/api could not be added. GitHub refused the clone: the app has no access to this repository." : undefined}
			newValue={newRepo}
			newPlaceholder="new-repo-name"
			newLabel="Create repo"
			onpick={none}
			onnewinput={(v) => (newRepo = v)}
			oncreate={none}
			oncancel={none}
		/>
	</div>
{/if}
