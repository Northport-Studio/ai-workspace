<script lang="ts">
	/*
	 * The shell's main area as split panes with document tabs (F42), on Pane's SplitView and DocTabs. A split of more
	 * than two is drawn as nested pairs. A tab is dragged by the pointer: onto another strip (before the tab under the
	 * pointer), onto a pane's body (its middle: into that pane; an edge: a new pane there). What a tab shows is the
	 * caller's (`content`). While on the page it provides the `pane.*` commands of the registry it is given.
	 */
	import type { Snippet } from "svelte";
	import { ContextMenu, DocTabs, Icon, SplitView, type ContextMenuItem } from "@yard/shared/ui";
	import type { CommandRegistry } from "#lib/commands/registry.svelte.ts";
	import { PANE_ZOOM, panesOf, zoneAt, type PaneLeaf, type PaneNode, type PaneSide, type PaneSplit } from "#lib/workspace/layout.ts";
	import type { PaneState } from "./panes.svelte.ts";

	interface Props {
		panes: PaneState;
		/** What a pane shows: its active tab's key (null: nothing open in it). */
		content: Snippet<[string | null, PaneLeaf]>;
		/** Where to provide the `pane.*` commands; without one they are not provided. */
		registry?: CommandRegistry;
		/** The open or close of a tab was asked for by the strip's own buttons. */
		onclosed?: (key: string) => void;
		/** The shell's own actions, at the end of the strip that touches the top right corner. */
		corner?: Snippet;
		class?: string;
	}

	let { panes, content, registry, onclosed, corner, class: klass = "" }: Props = $props();

	const many = $derived(panes.panes.length > 1);
	/** The pane in the top right corner. */
	const cornerPane = $derived.by(() => {
		let n: PaneNode = panes.tree;
		while (n.kind !== "pane") n = n.axis === "x" ? n.children.at(-1)! : n.children[0]!;
		return n.id;
	});

	$effect(() => {
		if (!registry) return;
		const offs = [
			registry.provide("pane.splitRight", () => void panes.split("right")),
			registry.provide("pane.splitDown", () => void panes.split("down")),
			registry.provide("pane.close", () => void panes.closePane()),
			registry.provide("pane.closeTab", () => void panes.closeTab()),
			registry.provide("pane.reopen", () => void panes.reopen()),
			registry.provide("pane.pin", () => panes.togglePin()),
			registry.provide("pane.zoomIn", () => panes.zoomStep(1)),
			registry.provide("pane.zoomOut", () => panes.zoomStep(-1)),
			registry.provide("pane.zoomReset", () => panes.zoomStep(0)),
			registry.provide("pane.reset", () => panes.reset()),
		];
		return () => offs.forEach((off) => off());
	});

	// ── A tab's menu ────────────────────────────────────────────────
	let aimed = $state<string | null>(null); // ui-state: the tab right-clicked
	const tabMenu = $derived.by((): ContextMenuItem[] => {
		if (!aimed) return [];
		const pinned = panes.pinned.includes(aimed);
		return [
			{ id: "close", label: "Close", icon: "x" },
			{ id: "others", label: "Close others" },
			{ id: "after", label: "Close to the right" },
			{ id: "sep", separator: true },
			{ id: "pin", label: pinned ? "Unpin" : "Keep open (pin)", icon: "pin", shortcut: registry?.keysOf("pane.pin") },
			{ id: "right", label: "Move to a split", icon: "columns-2", disabled: !panes.canSplit },
			...(panes.closed.length ? [{ id: "sep2", separator: true }, { id: "reopen", label: "Reopen closed tab", icon: "undo-2" as const, shortcut: registry?.keysOf("pane.reopen") }] : []),
		];
	});
	function tabAction(id: string, pane: string) {
		const key = aimed;
		if (!key) return;
		if (id === "close" && panes.closeTab(key)) onclosed?.(key);
		else if (id === "others" || id === "after") panes.closeOthers(key, id);
		else if (id === "pin") panes.togglePin(key);
		else if (id === "right") panes.drop(key, pane, { side: "right" });
		else if (id === "reopen") void panes.reopen();
	}

	// ── Dragging a tab ──────────────────────────────────────────────
	let drag = $state<{ key: string; from: string; x: number; y: number; moved: boolean } | null>(null); // ui-state: the tab being dragged
	let over = $state<{ pane: string; side: PaneSide | "middle" | "strip" } | null>(null); // ui-state: where it would land

	function target(x: number, y: number): { pane: string; side: PaneSide | "middle" | "strip"; before: string | null } | null {
		const el = document.elementFromPoint(x, y);
		const pane = el?.closest<HTMLElement>("[data-pane-id]");
		if (!pane) return null;
		const id = pane.dataset.paneId!;
		const strip = el?.closest("[data-pane-strip]");
		if (strip) {
			// Over a tab's first half: before it. Its second half: before the next one.
			const tab = el?.closest<HTMLElement>("[data-doc-tab]");
			const box = tab?.getBoundingClientRect();
			const at = box && x > box.left + box.width / 2 ? (tab?.nextElementSibling as HTMLElement | null) : tab;
			return { pane: id, side: "strip", before: at?.dataset.docTab ?? null };
		}
		const body = pane.querySelector<HTMLElement>("[data-pane-body]");
		if (!body) return null;
		const zone = zoneAt(body.getBoundingClientRect(), x, y);
		return zone ? { pane: id, side: zone, before: null } : null;
	}

	function down(event: PointerEvent, pane: string) {
		if (event.button !== 0) return;
		const tab = (event.target as Element).closest<HTMLElement>("[data-doc-tab]");
		if (!tab || (event.target as Element).closest("button")) return;
		drag = { key: tab.dataset.docTab!, from: pane, x: event.clientX, y: event.clientY, moved: false };
	}

	function move(event: PointerEvent) {
		if (!drag) return;
		if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
		drag.moved = true;
		const at = target(event.clientX, event.clientY);
		over = at && !(at.side === "middle" && at.pane === drag.from) ? { pane: at.pane, side: at.side } : null;
	}

	function up(event: PointerEvent) {
		const was = drag;
		drag = null;
		over = null;
		if (!was?.moved) return;
		const at = target(event.clientX, event.clientY);
		if (!at) return;
		// Let go where it was: it stays there, and it stays open like any dragged tab.
		if (at.before === was.key) panes.pin(was.key);
		else if (at.side === "strip") panes.drop(was.key, at.pane, { before: at.before });
		else if (at.side === "middle") {
			if (at.pane !== was.from) panes.drop(was.key, at.pane);
		} else panes.drop(was.key, at.pane, { side: at.side });
	}
</script>

<svelte:window onpointermove={move} onpointerup={up} onpointercancel={() => ((drag = null), (over = null))} />

{#snippet leaf(pane: PaneLeaf)}
	{@const tabs = panes.tabsOf(pane)}
	{@const zoom = panes.zoomOf(pane.id)}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<section
		class="relative flex h-full min-h-0 min-w-0 flex-col bg-(--bg)"
		class:is-focused={many && panes.focused === pane.id}
		data-pane-id={pane.id}
		aria-label="Pane {panesOf(panes.tree).indexOf(pane) + 1}"
		onfocusin={() => panes.focus(pane.id)}
		onpointerdown={() => panes.focus(pane.id)}
	>
		<div data-pane-strip class="flex-none" class:pane-over={over?.pane === pane.id && over.side === "strip"} onpointerdown={(e) => down(e, pane.id)}>
			<ContextMenu items={tabMenu} label="Tab actions" onselect={(id) => tabAction(id, pane.id)} oncontextmenucapture={(e: MouseEvent) => (aimed = (e.target as Element).closest<HTMLElement>("[data-doc-tab]")?.dataset.docTab ?? pane.active)}>
			<DocTabs
				{tabs}
				active={pane.active ?? ""}
				onselect={(id) => panes.select(pane.id, id)}
				onclose={(id) => {
					if (panes.closeTab(id)) onclosed?.(id);
				}}
				onpin={(id) => panes.togglePin(id)}
			>
				{#snippet trailing()}
					{#if zoom !== PANE_ZOOM.normal}
						<button type="button" class="p-ib sm" title="Actual size" onclick={() => panes.zoomStep(0, pane.id)}><span class="p-num p-xs">{zoom}%</span></button>
					{/if}
					<button type="button" class="p-ib sm" title="Split right" aria-label="Split right" disabled={!panes.canSplit} onclick={() => panes.split("right", pane.id)}><Icon name="columns-2" size={14} class="p-i" /></button>
					{#if many}
						<button type="button" class="p-ib sm" title="Close pane" aria-label="Close pane" onclick={() => panes.closePane(pane.id)}><Icon name="x" size={14} class="p-i" /></button>
					{/if}
					{#if pane.id === cornerPane}{@render corner?.()}{/if}
				{/snippet}
			</DocTabs>
			</ContextMenu>
		</div>
		<div data-pane-body class="relative min-h-0 flex-1 overflow-auto" style:zoom={zoom === PANE_ZOOM.normal ? undefined : `${zoom}%`}>
			{@render content(pane.active, pane)}
			{#if over?.pane === pane.id && over.side !== "strip"}
				<div class="pane-drop" data-side={over.side} aria-hidden="true"></div>
			{/if}
		</div>
	</section>
{/snippet}

{#snippet node(n: PaneNode)}
	{#if n.kind === "pane"}
		{@render leaf(n)}
	{:else}
		{@render pair(n, 0)}
	{/if}
{/snippet}

{#snippet pair(split: PaneSplit, from: number)}
	{@const rest = split.sizes.slice(from).reduce((a, b) => a + b, 0) || 1}
	{@const a = (split.sizes[from] ?? 0) / rest}
	{@const focusAt = panesOf(split.children[from]!).some((p) => p.id === panes.focused) ? 0 : -1}
	<SplitView direction={split.axis === "x" ? "row" : "col"} sizes={[a, 1 - a]} min={[160, 160]} focused={many ? focusAt : -1} onResize={(sizes) => panes.resize(split.id, from, sizes[0] ?? 0.5)}>
		{#snippet first()}{@render node(split.children[from]!)}{/snippet}
		{#snippet second()}
			{#if from + 2 >= split.children.length}{@render node(split.children[from + 1]!)}{:else}{@render pair(split, from + 1)}{/if}
		{/snippet}
	</SplitView>
{/snippet}

<div class="pane-area h-full min-h-0 min-w-0 {klass}" class:is-dragging={drag?.moved}>
	{@render node(panes.tree)}
</div>

<style>
	/* While a tab is dragged, and only then: over what it passes too. */
	.pane-area.is-dragging,
	.pane-area.is-dragging :global(*) {
		cursor: grabbing;
		user-select: none;
	}
	/* The strip is the main area's only bar: as tall as the sidebar's head beside it. */
	.pane-area :global(.p-doctabs) {
		height: 44px;
	}
	.pane-over {
		box-shadow: inset 0 -2px 0 var(--accent);
	}
	.pane-drop {
		position: absolute;
		pointer-events: none;
		background: var(--accent-soft);
		border: 1px solid var(--accent);
		border-radius: var(--r-2);
		inset: 4px;
	}
	.pane-drop[data-side="left"] {
		right: 50%;
	}
	.pane-drop[data-side="right"] {
		left: 50%;
	}
	.pane-drop[data-side="top"] {
		bottom: 50%;
	}
	.pane-drop[data-side="bottom"] {
		top: 50%;
	}
</style>
