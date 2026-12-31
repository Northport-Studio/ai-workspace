<script lang="ts">
	// The F22 layout sheets with demo data: each story picks one with `kind`. State here is the catalog's
	// stand-in for the host that owns it.
	import { BottomPanel, Icon, Inspector, KeyValue, PageShell, PhoneShell, Resize, RightPanel, SplitView, type KeyValueRow } from "@yard/shared/ui";

	interface Props {
		kind: "Resize" | "SplitView" | "BottomPanel" | "RightPanel" | "Inspector" | "KeyValue" | "PhoneShell" | "PageShell";
		orientation?: "vertical" | "horizontal";
		direction?: "row" | "col";
		open?: boolean;
		maximized?: boolean;
		layout?: "grid" | "stack";
	}

	let { kind, orientation = "vertical", direction = "row", open = true, maximized = false, layout = "grid" }: Props = $props();

	let size = $state(240); // ui-state: catalog demo
	let sizes = $state([360, 360]); // ui-state: catalog demo
	let focused = $state(0); // ui-state: catalog demo
	let panelHeight = $state(180); // ui-state: catalog demo
	let panelTab = $state("terminal"); // ui-state: catalog demo
	let rightWidth = $state(300); // ui-state: catalog demo
	let rightTab = $state("details"); // ui-state: catalog demo
	let phoneTab = $state("home"); // ui-state: catalog demo
	let phoneItem = $state<string | null>(null); // ui-state: catalog demo
	let phoneLast = $state(""); // ui-state: catalog demo (the page stays drawn while it slides away)
	let rows = $state<KeyValueRow[]>([
		{ key: "Status", value: "In progress" },
		{ key: "Owner", value: "Mira" },
		{ key: "Branch", value: "feat/bulk-select", mono: true },
		{ key: "Estimate", value: "3 days", editable: true },
	]); // ui-state: catalog demo
	let shownOpen = $state(true); // ui-state: catalog demo
	$effect(() => {
		shownOpen = open;
	});
</script>

{#snippet pane(name: string)}
	<div class="flex h-full items-center justify-center text-(length:--text-sm)/(--lh) text-(--text-3)">{name}</div>
{/snippet}

{#if kind === "Resize"}
	<div class="flex h-[200px] w-[640px] overflow-hidden rounded-(--r-3) border border-(--line)" class:flex-col={orientation === "horizontal"}>
		<div class="flex-none bg-(--panel)" style:width={orientation === "vertical" ? `${size}px` : undefined} style:height={orientation === "horizontal" ? `${size / 2}px` : undefined}>
			{@render pane(`${orientation === "vertical" ? size : size / 2}px`)}
		</div>
		<Resize
			{orientation}
			value={orientation === "vertical" ? size : size / 2}
			min={orientation === "vertical" ? 160 : 40}
			max={orientation === "vertical" ? 420 : 140}
			label="Sidebar width"
			onChange={(px) => (size = orientation === "vertical" ? px : px * 2)}
			onReset={() => (size = 240)}
		/>
		<div class="min-w-0 flex-1 bg-(--bg)">{@render pane("Arrows nudge 8px, Shift 40, Enter resets")}</div>
	</div>
{:else if kind === "SplitView"}
	<div class="h-[240px] w-[720px] overflow-hidden rounded-(--r-3) border border-(--line)">
		<SplitView {direction} {sizes} min={[160, 160]} {focused} onResize={(s) => (sizes = s)} onFocusPane={(i) => (focused = i)} label="Editor split">
			{#snippet first()}{@render pane("spec.md: F6 moves focus")}{/snippet}
			{#snippet second()}{@render pane("preview")}{/snippet}
		</SplitView>
	</div>
{:else if kind === "BottomPanel"}
	<div class="relative flex h-[300px] w-[720px] flex-col justify-end overflow-hidden rounded-(--r-3) border border-(--line) bg-(--bg)">
		<BottomPanel
			open={shownOpen}
			{maximized}
			height={panelHeight}
			tabs={[
				{ id: "terminal", label: "Terminal" },
				{ id: "problems", label: "Problems", count: 3 },
				{ id: "output", label: "Output" },
			]}
			active={panelTab}
			onSelect={(id) => (panelTab = id)}
			onToggle={() => (shownOpen = !shownOpen)}
			onResize={(px) => (panelHeight = px)}
			onclose={() => (shownOpen = false)}
		>
			{#snippet panel(id)}<div class="p-3 font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">{id === "terminal" ? "$ bun test  ·  42 pass" : id}</div>{/snippet}
		</BottomPanel>
	</div>
{:else if kind === "RightPanel"}
	<div class="flex h-[320px] w-[720px] overflow-hidden rounded-(--r-3) border border-(--line) bg-(--bg)">
		<div class="min-w-0 flex-1">{@render pane("Canvas")}</div>
		<RightPanel
			open={shownOpen}
			width={rightWidth}
			tabs={[
				{ id: "details", label: "Details", icon: "info" },
				{ id: "comments", label: "Comments", icon: "message-square" },
			]}
			active={rightTab}
			onSelect={(id) => (rightTab = id)}
			onToggle={() => (shownOpen = !shownOpen)}
			onResize={(px) => (rightWidth = px)}
		>
			{#snippet panel(id)}
				{#if id === "details"}
					<div class="p-3"><KeyValue {rows} /></div>
				{:else}
					{@render pane("No comments yet")}
				{/if}
			{/snippet}
		</RightPanel>
	</div>
{:else if kind === "Inspector"}
	<div class="w-[300px] rounded-(--r-3) border border-(--line) bg-(--panel)">
		<Inspector
			sections={[
				{ id: "props", title: "Properties", open: true },
				{ id: "links", title: "Links", open: true },
				{ id: "history", title: "History" },
			]}
		>
			{#snippet section(id)}
				{#if id === "props"}
					<KeyValue {rows} />
				{:else}
					<span class="text-(length:--text-sm)/(--lh) text-(--text-3)">{id === "links" ? "2 linked issues" : "Edited 2h ago"}</span>
				{/if}
			{/snippet}
		</Inspector>
	</div>
{:else if kind === "KeyValue"}
	<div class="w-[360px]">
		<KeyValue {rows} {layout} onEdit={(key, value) => (rows = rows.map((r) => (r.key === key ? { ...r, value } : r)))} />
	</div>
{:else if kind === "PhoneShell"}
		<div class="h-[560px] w-[360px] overflow-hidden rounded-(--r-3) border border-(--line)">
		<PhoneShell
			title={phoneItem ?? "Inbox"}
			sub={phoneItem ? undefined : "3 new"}
			tab={phoneTab}
			ontab={(v) => (phoneTab = v)}
			tabs={[
				{ value: "home", label: "Home", icon: "house" },
				{ value: "inbox", label: "Inbox", icon: "inbox" },
				{ value: "search", label: "Search", icon: "search" },
			]}
			showDetail={phoneItem !== null}
		>
			{#snippet leading()}
				{#if phoneItem}<button type="button" class="p-back" onclick={() => (phoneItem = null)}><Icon name="chevron-left" class="p-i" />Inbox</button>{/if}
			{/snippet}
			<div class="flex flex-col gap-2 p-3">
				{#each ["Review bulk select", "Ship release notes", "Answer Mira"] as t (t)}
					<button type="button" class="p-card p-3 text-left text-(length:--text-sm)/(--lh)" onclick={() => (phoneItem = phoneLast = t)}>{t}</button>
				{/each}
			</div>
			{#snippet detail()}
				<div class="p-3 text-(length:--text-sm)/(--lh) text-(--text-2)">{phoneLast}: opened from the list, Back slides it away.</div>
			{/snippet}
		</PhoneShell>
		</div>
{:else}
	<div class="h-[280px] w-[720px] overflow-hidden rounded-(--r-3) border border-(--line)">
		<PageShell title="Projects">
			{#snippet actions()}<button type="button" class="p-btn primary">New project</button>{/snippet}
			<div class="grid grid-cols-2 gap-3">
				{#each ["Bulk select", "Release notes", "Billing v2", "Onboarding"] as t (t)}
					<div class="p-card p-3 text-(length:--text-sm)/(--lh)">{t}</div>
				{/each}
			</div>
		</PageShell>
	</div>
{/if}
