<script lang="ts">
	import { onMount } from "svelte";
	import { BlockFrame, Composer, ContextBox, ImageBlock, LinkBlock, Menu, MenuItem, Segmented, CANVAS_MODE_ITEMS, type CanvasMode, NoteBlock, RepoBlock, SelectionBar, type NotePreviewLine } from "@yard/shared/ui";
	import { CanvasSelectDemo } from "./canvas-select.svelte.ts";
	import DemoFrame from "./DemoFrame.svelte";

	const demo = new CanvasSelectDemo();

	const NOTE: NotePreviewLine[] = [
		{ kind: "h", text: "Bulk select in the asset library" },
		{ kind: "p", text: "Let people pick many assets and act once." },
		{ kind: "todo", text: "Shift-click selects a range", done: true },
	];

	// A wireframe drawn as an image: picture content, so its colours are not design tokens.
	const SKETCH = `data:image/svg+xml,${encodeURIComponent(
		// tokens-allow: the pixels of a sample image, not interface colour
		`<svg xmlns='http://www.w3.org/2000/svg' width='190' height='96'><rect width='190' height='96' fill='#ffffff'/><g fill='#e9ece6'><rect x='12' y='14' width='38' height='30' rx='5'/><rect x='58' y='14' width='38' height='30' rx='5'/><rect x='104' y='14' width='38' height='30' rx='5'/></g><g fill='none' stroke='#4f630c' stroke-width='2'><rect x='12' y='14' width='38' height='30' rx='5'/><rect x='58' y='14' width='38' height='30' rx='5'/></g><rect x='40' y='60' width='110' height='22' rx='7' fill='#1b1a20'/></svg>`,
	)}`;
	// Read in the browser only: the prerendered page says "Ctrl G".
	let isMac = $state(false); // ui-state: the platform, read in the browser for the shortcut shown
	onMount(() => (isMac = /Mac|iPhone|iPad/.test(navigator.platform)));
	/** The "More" menu over the work composer: what the selection can also do. */
	let more = $state<HTMLElement | null>(null); // ui-state: the menu is open, hanging from this element
</script>

<DemoFrame title="Selecting and grouping blocks" said={demo.said} onreset={() => demo.reset()}>
	<!-- The sample canvas takes the canvas keys while focused, as the real one does. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
	<div
		class="stage canvas-dots relative overflow-hidden rounded-(--r-3) bg-bg outline-none focus-visible:ring-2 focus-visible:ring-accent-text {demo.mode === 'hand' ? 'cursor-grab' : ''}"
		tabindex="0"
		role="application"
		aria-label="Sample canvas. V selects, H pans, Ctrl or Cmd G groups, Escape clears the selection."
		onkeydown={(e) => demo.key(e)}
		onpointerdown={(e) => {
			if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains("plane")) demo.clear();
			demo.grab(e);
		}}
		onpointermove={(e) => demo.move(e)}
		onpointerup={() => demo.release()}
		onpointercancel={() => demo.release()}
	>
		<div class="scaler absolute left-0 top-0 origin-top-left">
			<div class="plane absolute left-0 top-0 h-[300px] w-[720px]" style="transform: translate({demo.pan.x}px, {demo.pan.y}px)">
				{#if demo.group}
					<BlockFrame id="demo-group" kind="group" x={demo.group.x} y={demo.group.y} width={300} z={1} selected={demo.selected.includes("group")} onpointerdown={(e) => demo.press("group", e.shiftKey)}>
						<ContextBox title="Asset library" items={demo.groupItems} />
					</BlockFrame>
				{/if}
				{#each demo.loose as block (block.id)}
					<BlockFrame id="demo-{block.id}" kind={block.kind} x={block.x} y={block.y} width={block.width} selected={demo.selected.includes(block.id)} onpointerdown={(e) => demo.press(block.id, e.shiftKey)}>
						{#if block.kind === "note"}
							<NoteBlock author="Alex" preview={NOTE} />
						{:else if block.kind === "image"}
							<ImageBlock name={block.title} src={SKETCH} height={96} />
						{:else if block.kind === "link"}
							<LinkBlock title={block.title} url="https://docs.example.com/asset-library" site="Docs" description="Interviews with five teams." />
						{:else}
							<RepoBlock name={block.title} branch="main" defaultBranch="main" onexplore={() => {}} />
						{/if}
					</BlockFrame>
				{/each}
			</div>
		</div>
		<Segmented role="radio" variant="raised" label="Cursor mode" items={CANVAS_MODE_ITEMS} value={demo.mode} onchange={(m) => demo.setMode(m as CanvasMode)} class="absolute right-[10px] top-[10px]" />
		{#if demo.selected.length > 0}
			<!-- As on a board: the work composer comes up with the selection as its chips, and "More" has what else it can do. -->
			<div class="absolute bottom-[10px] left-1/2 flex w-[min(520px,calc(100%-20px))] -translate-x-1/2 flex-col gap-1" data-demo-request>
				<SelectionBar variant="float" label="Selected blocks" count={demo.selected.length} actions={[{ id: "more", label: "More", menu: true, expanded: more !== null }]} onaction={(_, anchor) => (more = more ? null : anchor)} />
				<Composer
					variant="start"
					value={demo.draft}
					placeholder="What should happen with these?"
					rows={1}
					attachments={[]}
					chips={demo.chips}
					onremovechip={(id) => demo.press(id, true)}
					oninput={(text) => (demo.draft = text)}
					onsend={() => demo.startWork()}
					onattach={() => {}}
					onremoveattachment={() => {}}
				/>
			</div>
		{/if}
	</div>
</DemoFrame>

{#if more}
	<Menu anchor={more} placement="top-end" width={200} label="More for the selection" onclose={() => (more = null)}>
		{#if demo.selected.includes("group")}
			<MenuItem onselect={() => ((more = null), demo.ungroup())}>Ungroup</MenuItem>
		{:else}
			<MenuItem disabled={!!demo.group || demo.selected.length < 2} onselect={() => ((more = null), demo.groupSelection())}>Frame ({isMac ? "⌘G" : "Ctrl G"})</MenuItem>
		{/if}
	</Menu>
{/if}

<style>
	.stage {
		container-type: inline-size;
		aspect-ratio: 720 / 340;
	}
	/* Narrow screens see the whole sample canvas, scaled down as one picture. */
	.scaler {
		width: 720px;
		height: 340px;
		transform: scale(min(1, tan(atan2(100cqw, 720px))));
	}
</style>
