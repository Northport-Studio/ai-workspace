<script lang="ts">
	// A49: the passive canvas ground with three blocks, two connectors and the minimap. The viewport and the selection
	// are kept here, as WorkspaceCanvas keeps them; the ground itself holds no state.
	import { Connector, Ground, Minimap, type GroundBox, type GroundViewport } from "@yard/shared/ui";

	interface Props {
		grid?: boolean;
		arrow?: boolean;
		minimap?: boolean;
		readOnly?: boolean;
	}

	let { grid = true, arrow = true, minimap = true, readOnly = false }: Props = $props();

	const blocks: (GroundBox & { id: string; title: string })[] = [
		{ id: "spec", title: "Spec: checkout", x: 80, y: 80, w: 220, h: 96 },
		{ id: "repo", title: "web (main)", x: 420, y: 40, w: 220, h: 120 },
		{ id: "run", title: "Container: fix checkout", x: 420, y: 260, w: 240, h: 110 },
	];
	const links = [
		{ from: "spec", to: "repo", label: "Spec of" },
		{ from: "spec", to: "run", label: "Shown from" },
	];
	const byId = (id: string) => blocks.find((b) => b.id === id)!;
	const size = { w: 900, h: 480 };

	let viewport = $state<GroundViewport>({ x: 40, y: 20, zoom: 1 }); // ui-state: the story stands in for the host's viewport
	let selected = $state("spec"); // ui-state: the story's selected block
</script>

<div class="relative h-[480px] w-[900px] overflow-hidden rounded-(--r-3) shadow-[0_0_0_1px_var(--line)]">
	<Ground data-ground-story {viewport} {grid} forceCursor={readOnly ? "not-allowed" : null} class="absolute! inset-0">
		<div class="absolute inset-0 origin-top-left" style:transform="translate({viewport.x}px, {viewport.y}px) scale({viewport.zoom})">
			<svg class="p-canvas-conn" aria-hidden="true">
				{#each links as link (link.from + link.to)}
					<Connector from={byId(link.from)} to={byId(link.to)} {arrow} label={link.label} selected={link.from === selected || link.to === selected} />
				{/each}
			</svg>
			{#each blocks as block (block.id)}
				<button
					type="button"
					class={["p-canvas-block text-left text-(length:--text-sm)/(--lh)", block.id === selected && "is-selected"]}
					style:--x="{block.x}px"
					style:--y="{block.y}px"
					style:--w="{block.w}px"
					style:--h="{block.h}px"
					onclick={() => (selected = block.id)}
				>
					<span class="font-medium">{block.title}</span>
				</button>
			{/each}
		</div>
		{#if minimap}
			<Minimap blocks={blocks.map((b) => ({ ...b, selected: b.id === selected }))} {viewport} {size} onPan={(next) => (viewport = next)} />
		{/if}
	</Ground>
</div>
