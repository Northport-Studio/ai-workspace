<script lang="ts">
	/* The shell's split panes (F42) and the bottom panel (F43), on state of their own (nothing saved, no commands). */
	import { untrack } from "svelte";
	import BottomHost from "#lib/shell/bottom/BottomHost.svelte";
	import { BottomView, LocalBottomFrame, OutputLog, ProblemList } from "#lib/shell/bottom/bottom.svelte.ts";
	import PaneArea from "#lib/shell/panes/PaneArea.svelte";
	import { PaneState, type TabInfo } from "#lib/shell/panes/panes.svelte.ts";

	let p: { kind?: string; layout?: string; pinned?: boolean; zoom?: boolean; panel?: string } = $props();

	const TABS: [string, TabInfo][] = [
		["doc:spec", { title: "Launch spec", icon: "file-text", dirty: false }],
		["item:SHED-41", { title: "SHED-41 Fix the door hinge", icon: "circle-dot", dirty: true }],
		["chat:design", { title: "#design", icon: "message-square", dirty: false }],
		["file:README.md", { title: "README.md", icon: "file", dirty: false }],
	];

	const panes = new PaneState({ storage: null });
	$effect(() => {
		const layout = p.layout ?? "two";
		const pinned = !!p.pinned;
		const zoom = !!p.zoom;
		untrack(() => {
			panes.reset();
			for (const [key, info] of TABS.slice(0, 3)) panes.open(key, info);
			if (layout !== "one") panes.split("right");
			if (layout === "three") panes.open(TABS[3]![0], TABS[3]![1], { split: "down" });
			// Opened tabs stay; the last one is its pane's current tab unless every tab is pinned.
			if (!pinned) panes.togglePin();
			if (zoom) {
				panes.zoomStep(1);
				panes.zoomStep(1);
			}
		});
	});

	const frame = new LocalBottomFrame(true);
	const view = new BottomView();
	const output = new OutputLog();
	const problems = new ProblemList();
	const t0 = Date.parse("2026-12-30T09:14:00Z");
	output.append("build", "vite v7 building for production…", "info", "Build", t0);
	output.append("build", "✓ 412 modules transformed.", "info", "Build", t0 + 2100);
	output.append("build", "chunk index.js is larger than 500 kB after minification", "warn", "Build", t0 + 2600);
	output.append("build", "built in 4.21s", "info", "Build", t0 + 4210);
	output.append("runner", "runner connected (mac-mini)", "info", "Runner", t0);
	problems.set("tsc", [
		{ severity: "error", message: "Type 'string' is not assignable to type 'number'.", file: "src/lib/budget.ts", line: 42 },
		{ severity: "warning", message: "'door' is declared but its value is never read.", file: "src/routes/+page.svelte", line: 7 },
	]);
	problems.set("lint", [{ severity: "info", message: "Prefer const for 'hinge'.", file: "src/lib/hinge.ts", line: 3 }]);

	$effect(() => {
		const tab = p.panel ?? "output";
		untrack(() => (view.active = tab as typeof view.active));
	});
</script>

{#if p.kind === "BottomHost"}
	<div class="flex h-[420px] w-full flex-col justify-end border border-(--line)">
		<BottomHost {frame} {view} {output} {problems} mainHeight={420} />
	</div>
{:else}
	<div class="h-[480px] w-full border border-(--line)">
		<PaneArea {panes} class="h-full">
			{#snippet content(key)}
				<div class="p-4 text-(length:--text-sm)/(--lh) text-(--text-2)">
					{#if key}
						<h3 class="p-h3 m-0 mb-2 text-(--text)">{TABS.find(([k]) => k === key)?.[1].title}</h3>
						<p class="m-0">What the tab shows is the page's own; the pane area draws the tabs, the splits and the zoom.</p>
					{:else}
						Nothing open in this pane.
					{/if}
				</div>
			{/snippet}
		</PaneArea>
	</div>
{/if}
