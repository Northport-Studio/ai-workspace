<script lang="ts">
	import {
		ArchivedList,
		CanvasOfflinePill,
		CanvasSettings,
		CanvasToolbar,
		CodeLines,
		DropGhost,
		EdgeLayer,
		HighlightCard,
		HighlightComposer,
		LinkedCard,
		LocalEditsBar,
		LostViewPill,
		Marquee,
		ModeSwitch,
		OrganizeDialog,
		PresenceCursor,
		RepoTree,
		SelectionBar,
		ShortcutSheet,
		UploadDropzone,
		ZoomControl,
		linkEdgePath,
		sourceEdgePath,
		type CanvasMode,
		type CanvasSettingsValue,
		type CodeLinesRange,
		type RepoTreeNode,
	} from "@yard/shared/ui";
	import { organize, organizeSummary } from "@yard/shared/canvas";
	import { DIRS, FILES, bulkBarHtml, organizeItems, shortcutGroups, tools, verticalTools } from "./CanvasData.ts";

	let { kind = "CanvasToolbar", open = false, ...a }: { kind?: string; open?: boolean; [key: string]: any } = $props();
	const none = () => {};
	let shown = $state(false);
	$effect(() => {
		shown = open;
	});

	// CanvasSettings
	let settings = $state<CanvasSettingsValue>({ grid: true, snap: true, gridSnap: false, mergeReach: 4 });
	// OrganizeDialog
	let distance = $state(120);
	let organizeMode = $state<"type" | "proximity">("type");
	$effect(() => {
		organizeMode = a.mode === "proximity" ? "proximity" : "type";
	});
	const organized = $derived(organize(organizeItems, { mode: organizeMode, distance }));
	// ModeSwitch / ZoomControl
	let mode = $state<CanvasMode>("select");
	$effect(() => {
		mode = a.mode === "hand" ? "hand" : "select";
	});
	let zoom = $state(1);
	// LinkedCard / LocalEditsBar
	let cards = $state([
		{ id: "n1", kind: "note" as const, x: 16, y: 16, title: "Bulk select in the asset library", sub: "Teams with big libraries delete assets one at a time.", edited: true },
		{ id: "l1", kind: "link" as const, x: 256, y: 16, title: "Support thread #4471", sub: "support.northport.dev/t/4471", edited: false },
		{ id: "f1", kind: "file" as const, x: 496, y: 16, title: "BulkActionBar.tsx", sub: "apps/web/src/users/BulkActionBar.tsx", edited: false },
	]);
	let cardSelected = $state("n1");
	let syncing = $state(false);
	// RepoTree / CodeLines / Highlights
	let openDirs = $state<string[]>([...DIRS]);
	let openFile = $state("apps/web/src/users/BulkActionBar.tsx");
	let starredPaths = $state<string[]>(["apps/web/src/hooks/useShiftRange.ts"]);
	let selection = $state<CodeLinesRange | null>({ from: 2, to: 4 });
	let wrapSelection = $state<CodeLinesRange | null>({ from: 100, to: 100 });
	let note = $state("");
	const nodes = $derived<RepoTreeNode[]>(
		DIRS.flatMap((dir) => {
			const isOpen = openDirs.includes(dir);
			const files = Object.keys(FILES).filter((p) => p.startsWith(`${dir}/`));
			return [
				{ path: `${dir}/`, name: `${dir}/`, depth: 0, dir: true, open: isOpen, highlighted: starredPaths.includes(`${dir}/`) },
				...(isOpen ? files.map((p) => ({ path: p, name: p.split("/").pop()!, depth: 1, dir: false, highlighted: starredPaths.includes(p), selected: p === openFile })) : []),
			];
		}),
	);
	function pickLine(n: number, event: MouseEvent) {
		if (selection && (event.shiftKey || selection.from === selection.to)) selection = { from: Math.min(selection.from, n), to: Math.max(selection.from, n) };
		else selection = { from: n, to: n };
	}
	const rangeText = (r: CodeLinesRange) => (r.from === r.to ? `${r.from}` : `${r.from}–${r.to}`);
	let cardNote = $state("");
	$effect(() => {
		cardNote = a.note ?? "";
	});

	const toolSets = $derived.by(() => {
		const s = a.state;
		if (s === "menu closed") return tools.map((t) => (t.id === "repo" ? { ...t, expanded: false } : t));
		if (s === "menu open") return tools.map((t) => (t.id === "repo" ? { ...t, expanded: true } : t));
		if (s === "read-only") return tools.map((t) => ({ ...t, disabled: t.id !== "block" }));
		if (s === "upload primary") return tools.map((t) => ({ ...t, primary: t.id === "upload" }));
		return tools;
	});
	const vertTools = $derived(a.state === "settings open" ? verticalTools.map((t) => (t.id === "settings" ? { ...t, expanded: true } : { ...t, disabled: t.id !== "settings" })) : verticalTools);
	const archived = [
		{ id: "a1", title: "Bulk select: interview notes", kind: "Note", project: "Bulk select in the asset library", when: "2h ago" },
		{ id: "a2", title: "figma.com/file/AL3", kind: "Link", project: "Billing banner copy", when: "3 Oct" },
	];
</script>

{#if kind === "CanvasOfflinePill"}
	<div class="overflow-hidden" style="width:{a.width}px">
		<CanvasOfflinePill class="max-w-full" text={a.text || undefined} tone={a.tone === "warn" ? "warn" : undefined} detail={a.detail || undefined} />
	</div>
{:else if kind === "LostViewPill"}
	<div class="overflow-hidden" style="width:{a.width}px"><LostViewPill class="max-w-full" onnearest={none} onfit={none} /></div>
{:else if kind === "CanvasToolbar"}
	<div class="flex items-end pr-[180px]">
		{#if a.vertical}
			<CanvasToolbar vertical tools={vertTools} ontool={none} />
		{:else}
			<CanvasToolbar tools={toolSets} ontool={none} />
		{/if}
	</div>
{:else if kind === "CanvasSettings"}
	<div class="w-[280px] rounded-panel border border-line bg-surface p-[12px]">
		<CanvasSettings value={settings} onchange={(change) => (settings = { ...settings, ...change })} />
	</div>
{:else if kind === "ShortcutSheet"}
	<button type="button" class="h-8 rounded-control border border-line-strong bg-transparent px-2.5 text-small text-fg" onclick={() => (shown = true)}>Open the shortcut sheet</button>
	{#if shown}<ShortcutSheet groups={shortcutGroups} onclose={() => (shown = false)} />{/if}
{:else if kind === "OrganizeDialog"}
	<button type="button" class="h-8 rounded-control border border-line-strong bg-transparent px-2.5 text-small text-fg" onclick={() => (shown = true)}>Open the dialog</button>
	{#if shown}
		<OrganizeDialog
			mode={organizeMode}
			{distance}
			distances={[{ value: 60, label: "Close" }, { value: 120, label: "Near" }, { value: 240, label: "Far" }]}
			summary={organizeSummary(organized, organizeMode)}
			before={organized.before}
			after={organized.after}
			moves={organized.moves.length}
			onmode={(next) => (organizeMode = next)}
			ondistance={(next) => (distance = next)}
			onapply={() => (shown = false)}
			oncancel={() => (shown = false)}
		/>
	{/if}
{:else if kind === "ArchivedList"}
	<div class="w-[320px] self-start rounded-panel border border-line bg-surface p-[8px] shadow-overlay">
		<ArchivedList items={a.content === "empty" ? [] : a.content === "one" ? [archived[1]!] : archived} onrestore={a.viewer ? undefined : none} />
	</div>
{:else if kind === "SelectionBar"}
	<div class={a.variant === "stack" ? "w-[300px]" : a.variant === "strip" ? "w-[480px] max-w-full" : "w-[640px] max-w-full"}>
		<SelectionBar
			variant={a.variant}
			count={a.count}
			large={a.large}
			label="Selected"
			actions={a.variant === "float"
				? [{ id: "more", label: "More", menu: true }]
				: a.variant === "row"
					? [
							{ id: "prototype", label: "Prototype", group: "make" },
							{ id: "work", label: "Start work", group: "make" },
							{ id: "seen", label: "Mark seen", tone: "ghost", group: "mark" },
							{ id: "archive", label: "Archive", tone: "ghost", group: "mark" },
						]
					: a.variant === "strip"
						? [
								{ id: "move", label: "Move to…", icon: "folder" },
								{ id: "delete", label: "Delete", icon: "trash" },
							]
						: [
								{ id: "queue", label: `Queue ${a.count} for merge`, wide: true },
								{ id: "push", label: "Push" },
								{ id: "close", label: "Close", danger: true },
							]}
			running={a.running ? (a.variant === "stack" ? "queue" : "move") : null}
			onaction={none}
			onclear={a.variant === "float" ? undefined : none}
		/>
	</div>
{:else if kind === "ModeSwitch"}
	<ModeSwitch {mode} onchange={(m) => (mode = m)} />
{:else if kind === "ZoomControl"}
	<ZoomControl {zoom} onzoomin={() => (zoom = Math.min(3, zoom + 0.25))} onzoomout={() => (zoom = Math.max(0.25, zoom - 0.25))} onreset={() => (zoom = 1)} onfit={() => (zoom = 0.6)} />
{:else if kind === "PresenceCursor"}
	<div class="relative h-[80px] w-[260px] overflow-hidden">
		<PresenceCursor x={40} y={20} name={a.name} colorClass={a.color} textClass={a.darkText ? "text-fg" : undefined} />
	</div>
{:else if kind === "LinkedCard"}
	{@const card = cards.find((c) => c.id === a.cardKind) ?? cards[0]!}
	<div class="relative h-[110px] w-[300px]">
		<LinkedCard
			x={16}
			y={16}
			kind={card.kind}
			title={card.title}
			sub={card.sub}
			edited={a.edited}
			selected={a.selected}
			editable={a.editable}
			ontitle={none}
			onsub={none}
			onpointerdown={none}
		/>
	</div>
{:else if kind === "LocalEditsBar"}
	<LocalEditsBar count={a.count} busy={a.busy || syncing} ondiscard={none} onsync={none} />
{:else if kind === "RepoTree"}
	<div class="w-[260px] self-start rounded-panel border border-line px-[8px] py-[10px]">
		<RepoTree
			{nodes}
			ontoggle={(path) => {
				const dir = path.replace(/\/$/, "");
				openDirs = openDirs.includes(dir) ? openDirs.filter((d) => d !== dir) : [...openDirs, dir];
			}}
			onopen={(path) => {
				openFile = path;
				selection = null;
			}}
			onstar={(path) => (starredPaths = starredPaths.includes(path) ? starredPaths.filter((p) => p !== path) : [...starredPaths, path])}
			onextract={none}
		/>
	</div>
{:else if kind === "CodeLines"}
	<div class="w-[360px] self-start overflow-hidden rounded-panel border border-line" style={a.wrap ? "max-height:190px" : ""}>
		{#if a.wrap}
			<CodeLines
				lines={[
					...bulkBarHtml.map((html, i) => ({ n: i + 97, html })),
					{ n: 103, html: "" },
					{ n: 104, html: '<span class="hljs-comment">// A long line that wraps when `wrap` is on: the bar stays sticky at the bottom of the grid while the selection is not empty.</span>' },
				]}
				selection={wrapSelection}
				highlighted={[{ from: 100, to: 101 }]}
				onlineclick={(n) => (wrapSelection = { from: n, to: n })}
				wrap
			/>
		{:else}
			<CodeLines lines={(FILES[openFile] ?? []).map((text, i) => ({ n: i + 1, text }))} {selection} highlighted={a.highlighted ? [{ from: 1, to: 1 }] : []} onlineclick={pickLine} />
		{/if}
	</div>
{:else if kind === "HighlightComposer"}
	<div class="w-[300px] self-start">
		<HighlightComposer
			rangeLabel={a.lines ? "BulkActionBar.tsx:2–4" : "No lines selected"}
			{note}
			buttonLabel={a.lines ? "Highlight lines" : "Highlight file"}
			onnote={(v) => (note = v)}
			onadd={() => (note = "")}
		/>
	</div>
{:else if kind === "HighlightCard"}
	<div class="flex w-[256px] flex-col gap-[8px] self-start">
		<HighlightCard
			kind={a.cardKind}
			label={a.label}
			note={cardNote}
			readonly={a.readonly}
			onnote={(v) => (cardNote = v)}
			onremove={none}
			onopen={a.opens ? none : undefined}
		/>
	</div>
{:else if kind === "DropGhost"}
	<div class="relative h-[130px] w-[320px] overflow-hidden">
		<DropGhost x={10} y={10} width={280} height={110} title={a.title} hint={a.hint} tone={a.tone === "idle" ? "idle" : undefined} />
	</div>
{:else if kind === "EdgeLayer"}
	<div class="relative h-[300px] w-[600px] overflow-hidden">
		<EdgeLayer
			edges={[
				{ id: "s", kind: "source", d: sourceEdgePath({ x: 20, y: 20, w: 220, h: 60 }, { x: 360, y: 90, w: 220, h: 60 }) },
				...(a.link ? [{ id: "l", kind: "link" as const, label: a.label || undefined, ...linkEdgePath({ x: 360, y: 90, w: 220, h: 60 }, { x: 120, y: 210, w: 220, h: 60 }) }] : []),
			]}
		/>
		<div class="absolute left-[20px] top-[20px] h-[60px] w-[220px] rounded-panel border border-line bg-surface p-2.5 text-small text-fg-muted">Repository</div>
		<div class="absolute left-[360px] top-[90px] z-[3] h-[60px] w-[220px] rounded-panel border border-accent-text bg-surface p-2.5 text-small text-fg-muted">File</div>
		{#if a.link}<div class="absolute left-[120px] top-[210px] z-[3] h-[60px] w-[220px] rounded-panel border border-line bg-surface p-2.5 text-small text-fg-muted">Note</div>{/if}
	</div>
{:else if kind === "Marquee"}
	<div class="relative h-[120px] w-[320px]"><Marquee x={30} y={16} width={a.width} height={a.height} /></div>
{:else if kind === "UploadDropzone"}
	<div class="relative h-[200px] w-[420px]">
		<UploadDropzone visible={a.visible} hint={a.hint} />
	</div>
{/if}
