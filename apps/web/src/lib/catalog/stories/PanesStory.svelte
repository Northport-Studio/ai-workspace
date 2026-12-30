<script lang="ts">
	import { PaneDropZone, PaneGrid, PaneTabs, Tabs, type PaneGridNode, type TabsItem } from "@yard/shared/ui";

	let p: { kind?: string; layout?: string; dragging?: boolean; focused?: boolean; canSplit?: boolean; canClose?: boolean; menuOpen?: boolean; zone?: string; refused?: boolean } = $props();

	const TWO: PaneGridNode = { kind: "split", id: "s1", axis: "x", sizes: [0.55, 0.45], children: [{ kind: "pane", id: "p1" }, { kind: "pane", id: "p2" }] };
	const THREE: PaneGridNode = { kind: "split", id: "s1", axis: "x", sizes: [0.5, 0.5], children: [{ kind: "pane", id: "p1" }, { kind: "split", id: "s2", axis: "y", sizes: [0.5, 0.5], children: [{ kind: "pane", id: "p2" }, { kind: "pane", id: "p3" }] }] };
	let tree = $state<PaneGridNode>(TWO);
	$effect(() => {
		tree = p.layout === "three" ? THREE : TWO;
	});

	/** The catalog moves its own lines: the same share-of-the-pair the app keeps. */
	function resize(node: PaneGridNode, split: string, index: number, share: number): PaneGridNode {
		if (node.kind === "pane") return node;
		if (node.id !== split) return { ...node, children: node.children.map((child) => resize(child, split, index, share)) };
		const sizes = [...node.sizes];
		const pair = sizes[index - 1]! + sizes[index]!;
		const first = Math.min(0.9, Math.max(0.1, share)) * pair;
		sizes[index - 1] = first;
		sizes[index] = pair - first;
		return { ...node, sizes };
	}

	const TABS: Record<string, TabsItem[]> = {
		p1: [{ value: "doc:spec", label: "Launch spec", icon: "file-text", closable: true }, { value: "page:plan", label: "Plan", icon: "sliders-horizontal", closable: true }],
		p2: [{ value: "project:checkout", label: "Checkout redesign", icon: "layers", closable: true }],
		p3: [{ value: "conversation:c1", label: "#design", icon: "message-square", closable: true }],
	};
	const NAMES: Record<string, string> = { p1: "A doc", p2: "A project and its chat", p3: "A conversation" };
</script>

{#if p.kind === "PaneDropZone"}
	<div class="relative flex h-[320px] w-full max-w-[640px] overflow-hidden rounded-(--r-3) border border-line bg-(--panel)">
		<div class="flex-1 p-4 text-(length:--text-sm)/(--lh) text-(--text-2)">The pane's page</div>
		{#if p.zone === "between"}
			<div class="absolute inset-y-0 left-1/2 w-12 -translate-x-1/2"><PaneDropZone kind="between" axis="x" label="Open Launch spec in a new pane here" refusal={p.refused ? "There are 8 panes already; close one first" : null} /></div>
		{:else}
			<div class={["absolute p-1", p.zone === "bottom" ? "inset-x-0 bottom-0 h-1/2" : "inset-y-0 right-0 w-1/2"]}><PaneDropZone kind="edge" axis={p.zone === "bottom" ? "y" : "x"} label={p.zone === "bottom" ? "Open Launch spec in a new row below" : "Open Launch spec in a new column on the right"} refusal={p.refused ? "There are 8 panes already; close one first" : null} /></div>
		{/if}
	</div>
{:else if p.kind === "PaneTabs"}
	<div class="h-[260px] w-full max-w-[560px] rounded-(--r-3) border border-line bg-(--panel)">
		<PaneTabs pane="p1" focused={p.focused} canSplit={p.canSplit} canClose={p.canClose} menuOpen={p.menuOpen}>
			<Tabs items={TABS.p1!} value="doc:spec" variant="strip" label="Pane tabs" class="min-w-0 flex-1 border-b-0" />
		</PaneTabs>
	</div>
{:else}
	<div class="flex h-[420px] w-full max-w-[900px] overflow-hidden rounded-(--r-3) border border-line bg-bg">
		<PaneGrid {tree} dragging={p.dragging} onresize={(split, index, share) => (tree = resize(tree, split, index, share))}>
			{#snippet pane(id)}
				<PaneTabs pane={id} focused={id === "p1"} canSplit={id === "p1"} canClose>
					<Tabs items={TABS[id] ?? []} value={TABS[id]?.[0]?.value ?? ""} variant="strip" label="Pane tabs" class="min-w-0 flex-1 border-b-0" />
				</PaneTabs>
				<div class="flex min-h-0 flex-1 items-center justify-center bg-(--panel) p-4 text-(length:--text-sm)/(--lh) text-(--text-2)" data-pane-body>{NAMES[id]}</div>
			{/snippet}
		</PaneGrid>
	</div>
{/if}
