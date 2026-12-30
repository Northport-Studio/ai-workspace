<script lang="ts">
	/* Items on a phone (W20): Start work and the views, each in a bottom sheet drawn inside a phone-sized frame. */
	import { StartWorkSheet, ViewsSheet } from "@yard/shared/ui";

	let p: { kind?: "start" | "views"; planFirst?: boolean; places?: boolean; busy?: boolean } = $props();

	// ui-state: the story's sheet was closed by a tap on its scrim.
	let closed = $state(false);
	// ui-state: what the story's sheet has picked, until an arg changes.
	let agent = $state("claude");
	let account = $state("Personal");
	let place = $state<string | null>(null);
	let planOn = $state(false);
	let view = $state("list");

	const accounts = [
		{ agent: "claude", account: "Personal", owner: "Yours" },
		{ agent: "codex", account: "Personal", owner: "Yours" },
		{ agent: "claude", account: "Team", owner: "Team" },
	];
	const views = [
		{ value: "list", label: "List", icon: "list" as const },
		{ value: "board", label: "Board", icon: "layout-dashboard" as const },
		{ value: "cycles", label: "Cycles", icon: "refresh-cw" as const },
		{ value: "backlog", label: "Backlog", icon: "circle-dashed" as const },
		{ value: "projects", label: "Projects table", icon: "table" as const, hint: "Items with work: agent, branch, PR, checks" },
		{ value: "ready", label: "Ready to ship", icon: "upload" as const },
	];
</script>

<div class="phone">
	<p class="under">Items · the page under the sheet.</p>
	{#if closed}
		<button type="button" class="p-btn sm" onclick={() => (closed = false)}>Open again</button>
	{:else if p.kind === "views"}
		<ViewsSheet {views} value={view} inline onchange={(v) => (view = v)} onclose={() => (closed = true)} />
	{:else}
		<StartWorkSheet
			{agent}
			{account}
			{accounts}
			planFirst={p.planFirst ? !planOn : planOn}
			places={p.places ? [{ id: null, label: "The project's box" }, { id: "mac", label: "My Mac" }] : []}
			{place}
			busy={p.busy}
			inline
			onstart={() => (closed = true)}
			onpick={(c) => ((agent = c.agent), (account = c.account))}
			onplanfirst={() => (planOn = !planOn)}
			onplace={(id) => (place = id)}
			onclose={() => (closed = true)}
		/>
	{/if}
</div>

<style>
	.phone {
		position: relative;
		width: 390px;
		height: 640px;
		overflow: hidden;
		border-radius: var(--r-3);
		background: var(--bg);
		padding: var(--s3);
	}
	.under {
		color: var(--text-3);
	}
</style>
