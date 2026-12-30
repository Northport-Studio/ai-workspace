<script lang="ts">
	// F29: editor chrome, the canvas ground and the media viewers with demo data. State stands in for the host.
	import {
		BlockHandle,
		BubbleMenu,
		CanvasGround,
		EditorToolbar,
		ImageViewer,
		MediaPlayer,
		SlashMenu,
		TableControls,
		filterSlash,
		type CanvasGroundRect,
		type EditorMark,
		type SlashItem,
		type ViewerFit,
	} from "@yard/shared/ui";

	interface Props {
		kind: "EditorToolbar" | "BubbleMenu" | "SlashMenu" | "BlockHandle" | "TableControls" | "CanvasGround" | "ImageViewer" | "MediaPlayer";
		query?: string;
		lightbox?: boolean;
		compare?: boolean;
		src?: string;
		media?: "audio" | "video";
		zoom?: number;
	}

	let { kind, query = "", lightbox = false, compare = false, src = "", media = "video", zoom: startZoom = 1 }: Props = $props();

	let on = $state<Record<string, boolean>>({ bold: true }); // ui-state: catalog demo
	let block = $state("paragraph"); // ui-state: catalog demo
	let mode = $state<"rich" | "source">("rich"); // ui-state: catalog demo
	let last = $state(""); // ui-state: catalog demo
	let slashOpen = $state(true); // ui-state: catalog demo
	let size = $state({ rows: 3, cols: 3 }); // ui-state: catalog demo
	let header = $state(true); // ui-state: catalog demo
	let zoom = $state(1); // ui-state: catalog demo
	let offset = $state({ x: 0, y: 0 }); // ui-state: catalog demo
	let rect = $state<CanvasGroundRect | null>(null); // ui-state: catalog demo
	let index = $state(0); // ui-state: catalog demo
	let fit = $state<ViewerFit>("contain"); // ui-state: catalog demo
	$effect(() => {
		zoom = startZoom;
	});

	const marks = $derived<EditorMark[]>(
		[
			{ id: "undo", label: "Undo", icon: "undo-2" as const, shortcut: "⌘Z", group: "history" },
			{ id: "redo", label: "Redo", icon: "redo-2" as const, shortcut: "⇧⌘Z", group: "history" },
			{ id: "bold", label: "Bold", icon: "bold" as const, shortcut: "⌘B", group: "marks" },
			{ id: "italic", label: "Italic", icon: "italic" as const, shortcut: "⌘I", group: "marks" },
			{ id: "strike", label: "Strikethrough", icon: "strikethrough" as const, group: "marks" },
			{ id: "code", label: "Code", icon: "code" as const, shortcut: "⌘E", group: "marks" },
			{ id: "link", label: "Link", icon: "link" as const, shortcut: "⌘K", group: "marks" },
			{ id: "bullets", label: "Bulleted list", icon: "list" as const, group: "blocks" },
			{ id: "todo", label: "Checklist", icon: "list-checks" as const, group: "blocks" },
			{ id: "table", label: "Insert table", icon: "table" as const, group: "insert" },
		].map((m) => ({ ...m, active: on[m.id] })),
	);
	const bubbleMarks = $derived(marks.filter((m) => m.group === "marks"));

	const SLASH: SlashItem[] = [
		{ id: "text", label: "Text", icon: "type", group: "Basic" },
		{ id: "h1", label: "Heading 1", icon: "heading-1", group: "Basic", shortcut: "#" },
		{ id: "todo", label: "Checklist", icon: "list-checks", group: "Basic", shortcut: "[]" },
		{ id: "table", label: "Table", icon: "table", group: "Basic" },
		{ id: "image", label: "Image", icon: "image", group: "Media", hint: "Upload or embed" },
		{ id: "code", label: "Code block", icon: "code", group: "Media", shortcut: "```" },
		{ id: "issue", label: "Link an issue", icon: "circle-dot", group: "Yard" },
	];

	const CELLS = [
		["Name", "Owner", "Due"],
		["Bulk select", "Mira", "Jan 5"],
		["Release notes", "Tomas", "Jan 9"],
		["Billing v2", "Ada", "Jan 20"],
		["Onboarding", "Lin", "Feb 2"],
	];

	const IMAGES = [
		{ name: "bulk-select-sketch.png", src: "/icon-512.png" },
		{ name: "empty-state.png" },
		{ name: "settings-dark.png" },
	];

	function toggle(id: string) {
		last = id;
		if (["bold", "italic", "strike", "code"].includes(id)) on = { ...on, [id]: !on[id] };
	}
</script>

{#if kind === "EditorToolbar"}
	<div class="w-[760px] overflow-hidden rounded-(--r-3) border border-(--line)">
		<EditorToolbar {marks} blockType={block} {mode} onCommand={toggle} onBlockType={(t) => (block = t)} onMode={(m) => (mode = m)} />
		<div class="p-4 text-(length:--text-md)/(--lh) text-(--text-2)">
			Arrows move between buttons, Home/End jump to the ends. {#if last}<span class="text-(--text-3)">Last: {last}</span>{/if}
		</div>
	</div>
{:else if kind === "BubbleMenu"}
	<div class="relative h-[160px] w-[560px] rounded-(--r-3) border border-(--line) bg-(--bg) p-4 pt-16 text-(length:--text-md)/(--lh)">
		Pane is the <mark class="rounded-(--r-1) bg-(--accent-soft) text-(--text)">source of every token</mark> the app uses.
		<BubbleMenu open marks={bubbleMarks} anchor={{ x: 150, y: 64, width: 160 }} onCommand={toggle} onLink={(href) => (last = href)} />
	</div>
{:else if kind === "SlashMenu"}
	<div class="relative h-[360px] w-[420px] rounded-(--r-3) border border-(--line) bg-(--bg) p-4 text-(length:--text-md)/(--lh)">
		<p class="m-0">/{query}<span class="text-(--text-3)">|</span></p>
		{#if slashOpen}
			<SlashMenu open {query} items={filterSlash(SLASH, query)} at={{ x: 16, y: 44 }} listen={false} onSelect={(id) => ((last = id), (slashOpen = false))} onClose={() => (slashOpen = false)} />
		{:else}
			<button type="button" class="p-btn" onclick={() => (slashOpen = true)}>Inserted {last}: open again</button>
		{/if}
	</div>
{:else if kind === "BlockHandle"}
	<div class="p-doc relative w-[420px] pl-14">
		{#each ["Pane is the source of every token.", "Hover a block for its handle.", "Ctrl+Alt+Up/Down on the grip moves a block."] as text, i (i)}
			<p class="relative" class:is-hover={i === 0}>
				<BlockHandle blockId="b{i}" onAdd={(id) => (last = `add after ${id}`)} onMenu={(id) => (last = `menu ${id}`)} onMoveBlock={(id, d) => (last = `move ${id} ${d}`)} />
				{text}
			</p>
		{/each}
		{#if last}<span class="text-(length:--text-sm)/(--lh) text-(--text-3)">{last}</span>{/if}
	</div>
{:else if kind === "TableControls"}
	<div class="relative h-[260px] w-[480px]">
		<TableControls
			rows={size.rows}
			cols={size.cols}
			active={{ row: 1, col: 1 }}
			cells={CELLS}
			{header}
			onInsert={(k) => (size = k.startsWith("row") ? { ...size, rows: Math.min(5, size.rows + 1) } : { ...size, cols: Math.min(3, size.cols + 1) })}
			onDelete={(k) => (size = k === "row" ? { ...size, rows: Math.max(1, size.rows - 1) } : k === "col" ? { ...size, cols: Math.max(1, size.cols - 1) } : size)}
			onHeader={(h) => (header = h)}
		/>
	</div>
{:else if kind === "CanvasGround"}
	<div class="h-[340px] w-[760px] overflow-hidden rounded-(--r-3) border border-(--line)">
		<CanvasGround {zoom} {offset} selection={rect} minimap controls onZoom={(z) => (zoom = z)} onPan={(o) => (offset = o)} onSelectRect={(r) => (rect = r)} onFit={() => ((zoom = 1), (offset = { x: 0, y: 0 }))} onClear={() => (rect = null)}>
			<div class="p-card absolute top-[60px] left-[80px] w-[200px] p-3 text-(length:--text-sm)/(--lh)">Spec: bulk select</div>
			<div class="p-card absolute top-[160px] left-[360px] w-[180px] p-3 text-(length:--text-sm)/(--lh)">Sketch</div>
		</CanvasGround>
	</div>
{:else if kind === "ImageViewer"}
	<div class="relative flex h-[420px] w-[860px] overflow-hidden rounded-(--r-3) border border-(--line)">
		<ImageViewer
			images={compare ? undefined : src ? [{ name: "picture.png", src }, ...IMAGES.slice(1)] : IMAGES}
			name="bulk-select-sketch.png"
			{index}
			{zoom}
			{fit}
			{lightbox}
			compare={compare ? { before: { name: "Before" }, after: { name: "After", src: "/icon-512.png" } } : undefined}
			onIndex={(i) => (index = i)}
			onZoom={(z) => (zoom = z)}
			onFit={(f) => (fit = f)}
			onClose={lightbox ? () => (last = "closed") : undefined}
		/>
	</div>
{:else}
	<div class="w-[640px]">
		<MediaPlayer
			kind={media}
			duration={754}
			time={203}
			chapters={[
				{ at: 0, label: "Intro" },
				{ at: 120, label: "Bulk select" },
				{ at: 410, label: "Keyboard" },
				{ at: 600, label: "Wrap up" },
			]}
			markers={[{ at: 260, label: "Mira: the bar jumps here" }]}
			wave={media === "audio" ? Array.from({ length: 64 }, (_, i) => 0.3 + 0.6 * Math.abs(Math.sin(i * 0.7))) : []}
		/>
	</div>
{/if}
